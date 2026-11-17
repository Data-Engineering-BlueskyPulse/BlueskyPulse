"""Verify BR3 buckets, ranking windows and retries against disposable ClickHouse."""

import json
import os
from collections import Counter
from datetime import datetime
from uuid import uuid4

import pytest

from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing.config import MODULE_ROOT, Settings

pytestmark = pytest.mark.skipif(
    os.environ.get("PROCESSING_STORAGE_TESTS") != "1",
    reason="Set PROCESSING_STORAGE_TESTS=1 with ClickHouse available",
)


def test_interaction_buckets_ranking_and_retry(monkeypatch):
    from bluesky_processing import __main__ as cli

    base = Settings()
    database = "acceptance_br3_" + uuid4().hex[:12]
    admin = ClickHouseClient(base)
    admin.execute(f"CREATE DATABASE {database}")
    client = ClickHouseClient(base.model_copy(update={"clickhouse_database": database}))
    monkeypatch.setattr(cli, "Settings", lambda: client.settings)

    def initialize():
        monkeypatch.setattr("sys.argv", ["bluesky-processing", "init-clickhouse"])
        cli.main()

    def select(query, **params):
        return [json.loads(line) for line in client.execute(query + " FORMAT JSONEachRow", **params).splitlines()]

    rows = []
    for number, (subject, kind, time, tags, topics) in enumerate([
        ("a", "like", "10:00:00.123456", ["spark", "kafka"], ["tech", "other"]),
        ("a", "repost", "10:00:59.999999", ["spark", "kafka"], ["tech", "other"]),
        ("a", "reply", "10:01:00.000000", ["spark", "kafka"], ["tech", "other"]),
        ("b", "quote", "10:00:30.000000", ["spark"], ["tech"]),
        ("b", "like", "11:00:00.000000", ["spark"], ["tech"]),
        ("c", "reply", "10:00:30.000000", [], []),
        ("a", "quote", "09:59:59.999999", ["kafka"], ["tech"]),
    ]):
        rows.append(dict(
            source_record_uri=f"at://did:plc:actor/app.bsky.feed.post/{number}",
            operation="create", interaction_type=kind, actor_did="did:plc:actor",
            subject_uri=f"at://did:plc:actor/app.bsky.feed.post/{subject}",
            event_time=f"2026-11-03T{time}Z", subject_author_did="did:plc:actor",
            subject_created_at="2020-01-01T00:00:00Z", subject_text=subject,
            subject_lang="vi", subject_hashtags=tags, subject_topic_ids=topics,
            ingest_time="2026-11-16T03:05:00.654321Z",
        ))
    try:
        initialize()
        initialize()
        client.insert_interaction_rows(rows[:-1], "br3:current")
        # Late arrival must contribute to the old event-time bucket.
        client.insert_interaction_rows(rows[-1:], "br3:late")
        initialize()
        client.insert_interaction_rows(rows[:-1], "br3:current")
        client.insert_interaction_rows(rows[-1:], "br3:late")
        assert int(client.execute("SELECT count() FROM interaction_changes")) == len(rows)
        for suffix, dimension, field in [
            ("", "", ""), ("_by_hashtag", "hashtag", "subject_hashtags"),
            ("_by_topic", "topic_id", "subject_topic_ids"),
        ]:
            prefix = dimension + ", " if dimension else ""
            for grain, time_format in [("minute", "%Y-%m-%d %H:%M:00"), ("hour", "%Y-%m-%d %H:00:00")]:
                table = f"post_interaction{suffix}_{grain}"
                expected = Counter()
                for row in rows:
                    bucket = datetime.fromisoformat(row["event_time"].replace("Z", "+00:00")).strftime(time_format)
                    for label in row[field] if field else [""]:
                        expected[(label, row["subject_uri"], row["interaction_type"], bucket)] += 1
                result = select(f"SELECT {prefix}subject_uri, interaction_type, bucket_time, "
                                f"sumMerge(interaction_count_state) AS n FROM {table} "
                                f"GROUP BY {prefix}subject_uri, interaction_type, bucket_time")
                assert {(r.get(dimension, ""), r["subject_uri"], r["interaction_type"], r["bucket_time"]):
                        int(r["n"]) for r in result} == expected
                # Verify the keys also survive background state merging.
                client.execute(f"OPTIMIZE TABLE {table} FINAL")

        for scope, label in [("posts", None), ("hashtag", "spark"), ("topic", "tech")]:
            template = (MODULE_ROOT.parent / "clickhouse" / "queries" / f"br3_top_{scope}.sql").read_text()
            for grain in ("minute", "hour"):
                query = template.replace("_minute", "_" + grain)
                params = dict(param_date_from="2026-11-03 10:00:00", param_date_to="2026-11-03 11:00:00",
                              param_top_n="10")
                if label:
                    params["param_hashtag" if scope == "hashtag" else "param_topic_id"] = label
                result = select(query, **params)
                expected = [dict(subject_uri="at://did:plc:actor/app.bsky.feed.post/a",
                                 likes=1, reposts=1, replies=1, quotes=0, score=3),
                            dict(subject_uri="at://did:plc:actor/app.bsky.feed.post/b",
                                 likes=0, reposts=0, replies=0, quotes=1, score=1)]
                if scope == "posts":
                    expected.append(dict(subject_uri="at://did:plc:actor/app.bsky.feed.post/c",
                                         likes=0, reposts=0, replies=1, quotes=0, score=1))
                assert [{key: value if key == "subject_uri" else int(value) for key, value in row.items()}
                        for row in result] == expected
                assert select(query, **{**params, "param_top_n": "1"}) == result[:1]
                assert select(query, **{**params, "param_date_to": params["param_date_from"]}) == []
                if label:
                    missing = "param_hashtag" if scope == "hashtag" else "param_topic_id"
                    assert select(query, **{**params, missing: "missing"}) == []
    finally:
        admin.execute(f"DROP DATABASE {database}")
