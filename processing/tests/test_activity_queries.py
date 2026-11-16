"""Verify BR5 reads event-time counts from existing BR1/BR3/BR4 rollups."""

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


def test_activity_queries_all_language_hashtag_topic(monkeypatch):
    from bluesky_processing import __main__ as cli

    base = Settings()
    database = "acceptance_br5_" + uuid4().hex[:12]
    admin = ClickHouseClient(base)
    admin.execute(f"CREATE DATABASE {database}")
    client = ClickHouseClient(base.model_copy(update={"clickhouse_database": database}))
    monkeypatch.setattr(cli, "Settings", lambda: client.settings)
    posts = []
    for key, lang, time, tags, topics in [
        ("a", "vi", "2026-10-25T00:05:00Z", ["spark", "kafka"], ["tech", "other"]),
        ("b", "en", "2026-10-25T00:35:00Z", ["spark"], ["tech"]),
        ("c", None, "2026-10-25T01:05:00Z", [], []),
        ("d", "vi", "2026-11-01T00:00:00Z", ["kafka"], ["other"]),
        ("e", "vi", "2026-11-02T00:00:00Z", ["spark"], ["tech"]),
    ]:
        posts.append(dict(record_uri=f"at://did:plc:author/app.bsky.feed.post/{key}", operation="create",
                          author_did="did:plc:author", event_time=time, post_created_at=time,
                          text_raw=key, text_match=key, lang=lang, hashtags=tags, topic_ids=topics))
    remote = dict(record_uri="at://did:plc:remote/app.bsky.feed.post/p", author_did="did:plc:remote",
                  post_created_at="2020-01-01T00:00:00Z", text_raw="Old L4 target", lang="en",
                  hashtags=["spark"], topic_ids=["tech"])
    interactions = []
    for number, (target, kind, time) in enumerate([
        (posts[0], "like", "2026-10-25T00:05:30Z"),
        (posts[0], "reply", "2026-10-25T01:05:00Z"),
        (posts[1], "quote", "2026-10-25T01:35:00Z"),
        (remote, "repost", "2026-10-25T02:05:00Z"),
        (posts[0], "like", "2026-11-01T00:00:00Z"),
        (remote, "like", "2026-11-02T00:00:00Z"),
    ]):
        interactions.append(dict(source_record_uri=f"at://did:plc:actor/app.bsky.feed.post/{number}",
            operation="create", interaction_type=kind, actor_did="did:plc:actor", subject_uri=target["record_uri"],
            event_time=time, subject_author_did=target["author_did"], subject_created_at=target["post_created_at"],
            subject_text=target["text_raw"], subject_lang=target["lang"], subject_hashtags=target["hashtags"],
            subject_topic_ids=target["topic_ids"], ingest_time="2026-11-16T03:05:00.654321Z"))

    def select(query, **params):
        return [json.loads(line) for line in client.execute(query + " FORMAT JSONEachRow", **params).splitlines()]

    events = [(p["event_time"], p["lang"] or "unknown", p["hashtags"], p["topic_ids"], 1, 0) for p in posts]
    events += [(r["event_time"], r["subject_lang"], r["subject_hashtags"], r["subject_topic_ids"], 0, 1)
               for r in interactions]
    try:
        monkeypatch.setattr("sys.argv", ["bluesky-processing", "init-clickhouse"])
        cli.main()
        data = ("\n".join(json.dumps(p) for p in posts) + "\n").encode()
        for _ in range(2):
            client.execute("INSERT INTO post_changes FORMAT JSONEachRow", data, date_time_input_format="best_effort",
                           insert_deduplication_token="br5:posts", deduplicate_insert="enable",
                           deduplicate_blocks_in_dependent_materialized_views="1")
            client.insert_interaction_rows(interactions, "br5:interactions")
        directory = MODULE_ROOT.parent / "clickhouse" / "queries"
        for grain, fmt in [("hour", "%Y-%m-%d %H:00:00"), ("minute", "%Y-%m-%d %H:%M:00")]:
            for scope, value in [("all", ""), ("language", "vi"), ("language", "unknown"),
                                 ("hashtag", "spark"), ("topic", "tech")]:
                query = (directory / f"br5_activity_{scope}.sql").read_text().replace("_hour", "_" + grain)
                params = dict(param_date_from="2026-10-25 00:00:00", param_date_to="2026-11-02 00:00:00")
                if scope != "all":
                    key = {"language": "lang", "hashtag": "hashtag", "topic": "topic_id"}[scope]
                    params["param_" + key] = value
                expected = defaultdict(lambda: [0, 0])
                for time, lang, tags, topics, new_posts, new_interactions in events:
                    if time >= "2026-11-02T00:00:00Z":
                        continue
                    if ((scope == "language" and value != lang) or (scope == "hashtag" and value not in tags)
                            or (scope == "topic" and value not in topics)):
                        continue
                    bucket = datetime.fromisoformat(time.replace("Z", "+00:00")).strftime(fmt)
                    expected[bucket][0] += new_posts
                    expected[bucket][1] += new_interactions
                result = select(query, **params)
                assert [(r["bucket_time"], int(r["new_post_count"]), int(r["interaction_count"])) for r in result] == [
                    (bucket, *counts) for bucket, counts in sorted(expected.items())]
                assert select(query, **{**params, "param_date_to": params["param_date_from"]}) == []
                if scope != "all":
                    assert select(query, **{**params, "param_" + key: "missing"}) == []
        # Repeated local DST labels remain separate UTC buckets in the source result.
        query = (directory / "br5_activity_all.sql").read_text()
        result = select(query, param_date_from="2026-10-25 00:00:00", param_date_to="2026-10-25 03:00:00")
        assert [r["bucket_time"] for r in result] == ["2026-10-25 00:00:00", "2026-10-25 01:00:00", "2026-10-25 02:00:00"]
        assert int(result[2]["new_post_count"]) == 0 and int(result[2]["interaction_count"]) == 1
    finally:
        admin.execute(f"DROP DATABASE {database}")
