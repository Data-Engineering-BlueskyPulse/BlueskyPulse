"""Verify BR6 credits target authors, excludes self and merges unique engagers."""

import json
import os
from collections import defaultdict
from datetime import datetime
from uuid import uuid4

import pytest

from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing.config import MODULE_ROOT, Settings

pytestmark = pytest.mark.skipif(
    os.environ.get("PROCESSING_STORAGE_TESTS") != "1",
    reason="Set PROCESSING_STORAGE_TESTS=1 with ClickHouse available",
)


def test_author_topic_rollups_rankings_and_retry(monkeypatch):
    from bluesky_processing import __main__ as cli

    base = Settings()
    database = "acceptance_br6_" + uuid4().hex[:12]
    admin = ClickHouseClient(base)
    admin.execute(f"CREATE DATABASE {database}")
    client = ClickHouseClient(base.model_copy(update={"clickhouse_database": database}))
    monkeypatch.setattr(cli, "Settings", lambda: client.settings)
    posts = []
    for key, author, time, topics in [
        ("a1", "a", "10:00:00.123456", ["tech", "other"]),
        ("a2", "a", "10:01:00.000000", ["tech"]),
        ("c1", "c", "10:02:00.000000", ["tech"]),
        ("d1", "d", "10:03:00.000000", []),
        ("b1", "b", "09:00:00.000000", ["tech"]),
        ("a3", "a", "11:00:00.000000", ["tech"]),
    ]:
        posts.append(dict(record_uri=f"at://did:plc:{author}/app.bsky.feed.post/{key}", operation="create",
                          author_did=f"did:plc:{author}", event_time=f"2026-11-03T{time}Z",
                          post_created_at=f"2026-11-03T{time}Z", text_raw=key, text_match=key,
                          lang="vi", hashtags=[], topic_ids=topics))
    interactions = []
    for number, (target, actor, kind, time) in enumerate([
        (0, "a", "like", "10:00:00.000000"),  # Self remains in Silver and BR3, not BR6.
        (0, "x", "like", "10:00:59.999999"),
        (0, "x", "reply", "10:01:00.000000"),
        (1, "y", "quote", "10:02:00.000000"),
        (4, "x", "like", "10:01:00.000000"),
        (4, "y", "repost", "10:03:00.000000"),
        (4, "z", "quote", "10:04:00.000000"),
        (4, "b", "reply", "10:03:00.000000"),
        (0, "z", "like", "11:00:00.000000"),
        (0, "x", "like", "11:05:00.000000"),
        (3, "x", "reply", "10:05:00.000000"),  # No target topic.
        (0, "z", "quote", "09:59:59.999999"),  # Inserted late into the old bucket.
    ]):
        post = posts[target]
        interactions.append(dict(source_record_uri=f"at://did:plc:{actor}/app.bsky.feed.post/event-{number}",
            operation="create", interaction_type=kind, actor_did=f"did:plc:{actor}", subject_uri=post["record_uri"],
            event_time=f"2026-11-03T{time}Z", subject_author_did=post["author_did"],
            subject_created_at=post["post_created_at"], subject_text=post["text_raw"], subject_lang="vi",
            subject_hashtags=[], subject_topic_ids=post["topic_ids"], ingest_time="2026-11-16T03:05:00.654321Z"))

    def initialize():
        monkeypatch.setattr("sys.argv", ["bluesky-processing", "init-clickhouse"])
        cli.main()

    def select(query, **params):
        return [json.loads(line) for line in client.execute(query + " FORMAT JSONEachRow", **params).splitlines()]

    def expected(fmt=None, lower="", upper="z"):
        groups = defaultdict(lambda: [0, 0, set()])
        for post in posts:
            if lower <= post["event_time"] < upper:
                bucket = datetime.fromisoformat(post["event_time"].replace("Z", "+00:00")).strftime(fmt) if fmt else ""
                for topic in post["topic_ids"]:
                    groups[(topic, post["author_did"], bucket)][0] += 1
        for row in interactions:
            if row["actor_did"] == row["subject_author_did"] or not lower <= row["event_time"] < upper:
                continue
            bucket = datetime.fromisoformat(row["event_time"].replace("Z", "+00:00")).strftime(fmt) if fmt else ""
            for topic in row["subject_topic_ids"]:
                group = groups[(topic, row["subject_author_did"], bucket)]
                group[1] += 1
                group[2].add(row["actor_did"])
        return {key: (p, n, len(actors)) for key, (p, n, actors) in groups.items()}

    fields = ("sumMerge(new_post_count_state) AS new_post_count, "
              "sumMerge(interaction_count_state) AS interaction_count, "
              "uniqExactMerge(engager_count_state) AS distinct_engagers")
    try:
        initialize()
        initialize()
        data = ("\n".join(json.dumps(p) for p in posts) + "\n").encode()
        for _ in range(2):
            client.execute("INSERT INTO post_changes FORMAT JSONEachRow", data, date_time_input_format="best_effort",
                           insert_deduplication_token="br6:posts", deduplicate_insert="enable",
                           deduplicate_blocks_in_dependent_materialized_views="1")
            client.insert_interaction_rows(interactions[:-1], "br6:current")
            client.insert_interaction_rows(interactions[-1:], "br6:late")
        initialize()
        assert int(client.execute("SELECT count() FROM interaction_changes")) == len(interactions)
        assert int(client.execute("SELECT sumMerge(interaction_count_state) FROM post_interaction_minute")) == len(interactions)
        for grain, fmt in [("minute", "%Y-%m-%d %H:%M:00"), ("hour", "%Y-%m-%d %H:00:00")]:
            table = "author_topic_" + grain
            result = select(f"SELECT topic_id, author_did, bucket_time, {fields} FROM {table} "
                            "GROUP BY topic_id, author_did, bucket_time")
            assert {(r["topic_id"], r["author_did"], r["bucket_time"]):
                    tuple(int(r[key]) for key in ("new_post_count", "interaction_count", "distinct_engagers"))
                    for r in result} == expected(fmt)
            client.execute(f"OPTIMIZE TABLE {table} FINAL")

        directory = MODULE_ROOT.parent / "clickhouse" / "queries"
        for end in ("11:00:00", "12:00:00"):
            params = dict(param_topic_id="tech", param_date_from="2026-11-03 10:00:00",
                          param_date_to="2026-11-03 " + end, param_top_n="10")
            wanted = {author: counts for (topic, author, _), counts in expected(
                lower="2026-11-03T10:00:00", upper="2026-11-03T" + end).items() if topic == "tech"}
            for grain in ("minute", "hour"):
                for scope, index in [("interactions", 1), ("posts", 0), ("engagers", 2)]:
                    query = (directory / f"br6_top_authors_by_{scope}.sql").read_text().replace("_minute", "_" + grain)
                    result = select(query, **params)
                    assert [(r["author_did"], int(r["new_post_count"]), int(r["interaction_count"]), int(r["distinct_engagers"]))
                            for r in result] == [(author, *counts) for author, counts in sorted(
                                wanted.items(), key=lambda item: (-item[1][index], item[0]))]
                    assert select(query, **{**params, "param_top_n": "1"}) == result[:1]
                    assert select(query, **{**params, "param_topic_id": "missing"}) == []
                    assert select(query, **{**params, "param_date_to": params["param_date_from"]}) == []
            query = (directory / "br6_author_hourly.sql").read_text()
            for author in ("did:plc:a", "did:plc:b", "did:plc:c", "missing"):
                result = select(query, **params, param_author_did=author)
                assert {r["bucket_time"]: (int(r["new_post_count"]), int(r["interaction_count"])) for r in result} == {
                    bucket: counts[:2] for (topic, did, bucket), counts in expected(
                        "%Y-%m-%d %H:00:00", "2026-11-03T10:00:00", "2026-11-03T" + end).items()
                    if topic == "tech" and did == author}
    finally:
        admin.execute(f"DROP DATABASE {database}")
