"""Verify UTC source times and normalized post routing before ClickHouse inserts."""

import json
import os
import time
from datetime import datetime
from unittest.mock import Mock

import pytest

from bluesky_processing.bronze import to_bronze
from bluesky_processing.config import Settings
from bluesky_processing.hashtags import HashtagSnapshot
from bluesky_processing.normalize import parse_envelopes, to_post_changes
from bluesky_processing.spark import create_session

pytestmark = pytest.mark.skipif(
    os.environ.get("PROCESSING_SPARK_TESTS") != "1",
    reason="Set PROCESSING_SPARK_TESTS=1 to run real Spark checks",
)


@pytest.fixture(scope="module")
def spark():
    session = create_session(Settings())
    session.sparkContext.setLogLevel("ERROR")
    yield session
    session.stop()


def bronze_records(spark, collections, record_extra=None):
    values = []
    for offset, collection in enumerate(collections):
        envelope = {
            "schema_version": 1,
            "ingest": {"source": "jetstream", "mode": "realtime", "job_id": 7,
                       "ingest_time": "2026-10-31T03:00:00.654321Z"},
            "message": {"payload": {
                "seq": offset + 100, "did": "did:plc:test", "collection": collection,
                "rkey": f"record-{offset}", "operation": "create",
                "time": "2026-10-31T02:00:00.222222Z",
                "witnessedAt": "2026-10-31T02:00:01.333333Z",
                "record": {"text": "HỌC Spark", "langs": ["vi-VN"], "tags": ["Spark", "SPARK"],
                           "createdAt": "2026-10-30T23:59:59.123456+07:00",
                           "subject": {"uri": "at://did:plc:target/app.bsky.feed.post/old"}},
            }},
        }
        envelope["message"]["payload"]["record"].update(record_extra or {})
        values.append((bytearray(b"did:plc:test"), bytearray(json.dumps(envelope).encode()),
                       "test", 0, offset, datetime(2026, 10, 31, 4), 0, []))
    schema = "key BINARY, value BINARY, topic STRING, partition INT, offset LONG, timestamp TIMESTAMP, timestampType INT, headers ARRAY<STRUCT<key:STRING,value:BINARY>>"
    return to_bronze(spark.createDataFrame(values, schema))


def test_parse_post_like_repost_retains_distinct_clocks(spark):
    bronze = bronze_records(spark, ["app.bsky.feed.post", "app.bsky.feed.like", "app.bsky.feed.repost"])
    events = parse_envelopes(bronze).orderBy("kafka_offset").collect()
    assert len(events) == 3
    for row in events:
        assert row.schema_version == 1
        assert row.event_time == datetime(2026, 10, 30, 16, 59, 59, 123456)
        assert row.source_time == datetime(2026, 10, 31, 2, 0, 0, 222222)
        assert row.source_witnessed_at == datetime(2026, 10, 31, 2, 0, 1, 333333)
        assert row.collector_ingest_time == datetime(2026, 10, 31, 3, 0, 0, 654321)
        assert row.kafka_timestamp == datetime(2026, 10, 31, 4)
        assert row.ingested_at != row.event_time
        assert row.job_id == 7
        assert row.source_seq == row.kafka_offset + 100


def test_post_route_preserves_business_fields_and_raw_reference(spark):
    events = parse_envelopes(bronze_records(spark, ["app.bsky.feed.post", "app.bsky.feed.like"]))
    bounds = HashtagSnapshot("2026-10-31T00:00:00Z", (("spark", "2026-10-01T00:00:00Z", None),)).bounds()
    posts = to_post_changes(events, bounds).collect()
    assert len(posts) == 1
    post = posts[0]
    assert post.record_uri == "at://did:plc:test/app.bsky.feed.post/record-0"
    assert post.event_time == post.post_created_at == datetime(2026, 10, 30, 16, 59, 59, 123456)
    assert str(post.event_date) == "2026-10-30"
    assert post.text_raw == "HỌC Spark"
    assert post.text_match == "học spark"
    assert post.hashtags == ["spark"]
    assert post.lang == "vi"
    assert post.topic_ids == []
    assert (post.kafka_topic, post.kafka_partition, post.kafka_offset) == ("test", 0, 0)


@pytest.mark.parametrize("relationship", [
    {"reply": {"parent": {"uri": "at://did:plc:target/app.bsky.feed.post/parent"}}},
    {"embed": {"$type": "app.bsky.embed.record", "record": {"uri": "at://did:plc:target/app.bsky.feed.post/quoted"}}},
])
def test_reply_and_quote_remain_posts_with_the_source_creation_time(spark, relationship):
    events = parse_envelopes(bronze_records(spark, ["app.bsky.feed.post"], relationship))
    record = json.loads(events.first().record_json)
    assert all(record[key] == value for key, value in relationship.items())
    posts = to_post_changes(events).collect()
    assert len(posts) == 1
    assert posts[0].event_time == datetime(2026, 10, 30, 16, 59, 59, 123456)


def test_silver_filters_tags_without_dropping_posts_or_mutating_raw(spark):
    bronze = bronze_records(spark, ["app.bsky.feed.post"], {"tags": ["SPARK", "Kafka", "random"]})
    events = parse_envelopes(bronze)
    snapshot = HashtagSnapshot("2026-10-31T00:00:00Z", (
        ("kafka", "2026-10-01T00:00:00Z", None),
        ("spark", "2026-10-31T00:00:00Z", None),
    ))
    post = to_post_changes(events, snapshot.bounds()).first()
    assert post.hashtags == ["kafka"]
    assert post.text_match == "học spark"
    assert json.loads(events.first().record_json)["tags"] == ["SPARK", "Kafka", "random"]
    assert to_post_changes(events, {}).count() == 1
    assert to_post_changes(events, {}).first().hashtags == []


def test_topic_uses_complete_hashtags_before_tracking_filter(spark):
    from bluesky_processing.topics import TopicRule, compile_topics

    events = parse_envelopes(bronze_records(spark, ["app.bsky.feed.post"], {
        "text": "No keyword here", "tags": ["Untracked", "SPARK", "spark"]}))
    rules = compile_topics((TopicRule("tag_only", "Tag only", (), ("untracked",)),))
    post = to_post_changes(events, {}, rules).first()
    assert post.topic_ids == ["tag_only"]
    assert post.hashtags == []
    assert post.text_raw == "No keyword here"
    assert json.loads(events.first().record_json)["tags"] == ["Untracked", "SPARK", "spark"]
    assert to_post_changes(events, {}, []).first().topic_ids == []


def test_watchlists_route_posts_and_keep_all_keyword_matches_once(spark):
    from bluesky_processing.normalize import to_watchlist_checks
    from bluesky_processing.watchlists import WatchlistRule, compile_watchlists

    events = parse_envelopes(bronze_records(spark, ["app.bsky.feed.post", "app.bsky.feed.like"], {
        "text": "Apache Spark spark", "tags": ["untracked"]}))
    posts = to_post_changes(events, {})
    checks = to_watchlist_checks(posts, compile_watchlists((
        WatchlistRule("spark", "Spark", ("spark", "apache spark")),
        WatchlistRule("other", "Other", ("absent",)),
    ))).collect()
    assert len(checks) == 1
    assert checks[0].matches[0].asDict() == {
        "watchlist_id": "spark", "matched_keywords": ["apache spark", "spark"]}
    assert checks[0].event_time == datetime(2026, 10, 30, 16, 59, 59, 123456)
    assert posts.first().hashtags == []
    assert to_watchlist_checks(posts, []).count() == 0


def test_reply_quote_candidates_keep_source_activity_time(spark):
    from bluesky_processing.interactions import to_interaction_candidates

    events = parse_envelopes(bronze_records(spark, ["app.bsky.feed.post"], {
        "reply": {"parent": {"uri": "at://did:plc:target/app.bsky.feed.post/p"},
                  "root": {"uri": "at://did:plc:target/app.bsky.feed.post/root"}},
        "embed": {"$type": "app.bsky.embed.recordWithMedia", "record": {
            "$type": "app.bsky.embed.record", "record": {"uri": "at://did:plc:target/app.bsky.feed.post/q"}}}}))
    rows = to_interaction_candidates(events).orderBy("interaction_type").collect()
    assert [(r.interaction_type, r.subject_uri.rsplit('/', 1)[1]) for r in rows] == [("quote", "q"), ("reply", "p")]
    assert all(r.event_time == datetime(2026, 10, 30, 16, 59, 59, 123456) for r in rows)
    assert all(r.actor_did == "did:plc:test" for r in rows)


def test_canonical_l4_metadata_is_reused_when_source_post_arrives_later(spark):
    from bluesky_processing.interactions import post_metadata
    from bluesky_processing.topics import TopicRule, compile_topics

    events = parse_envelopes(bronze_records(spark, ["app.bsky.feed.post"]))
    uri = "at://did:plc:test/app.bsky.feed.post/record-0"
    cached = post_metadata(uri, "did:plc:test", {
        "text": "First metadata", "createdAt": "2026-10-30T23:59:59.123456+07:00",
        "langs": ["en-US"], "tags": ["fullonly"]},
        compile_topics((TopicRule("old", "Original rule", (), ("fullonly",)),)))
    post = to_post_changes(events, {}, [], {uri: cached}).first()
    assert post.text_raw == "First metadata" and post.lang == "en"
    assert post.topic_ids == ["old"]
    assert post.hashtags == []


@pytest.mark.skipif(not hasattr(time, "tzset"), reason="Changing the driver timezone requires time.tzset")
@pytest.mark.parametrize("host_timezone", ["UTC", "Asia/Ho_Chi_Minh", "America/New_York"])
@pytest.mark.parametrize("created_at", ["2026-11-02T03:00:00.123456Z", "2026-11-02T10:00:00.123456+07:00"])
def test_staged_interactions_keep_utc_across_driver_timezones(spark, tmp_path, monkeypatch, host_timezone, created_at):
    from bluesky_processing.enrichment import enrich_once, stage_interactions
    from bluesky_processing.enrichment_state import EnrichmentState
    from bluesky_processing.interactions import post_metadata

    settings = Settings(_env_file=None, data_dir=tmp_path / "data")
    state = EnrichmentState(settings)
    targets = [f"at://did:plc:target/app.bsky.feed.post/{key}" for key in ("old", "parent", "quoted")]
    for uri in targets:
        state.remember([post_metadata(uri, "did:plc:target", {
            "text": "Target", "createdAt": "2020-01-01T00:00:00Z", "tags": ["spark", "later"]}, [])])
    bounds = HashtagSnapshot("2026-11-02T00:00:00Z", (
        ("spark", "2026-11-02T03:00:00.123456Z", "2026-11-02T03:00:00.123457Z"),
        ("later", "2026-11-02T10:00:00Z", None),
    )).bounds()
    with monkeypatch.context() as patch:
        patch.setenv("TZ", host_timezone)
        time.tzset()
        try:
            assert spark.conf.get("spark.sql.session.timeZone") == "UTC"
            expected_hour = {"UTC": 3, "Asia/Ho_Chi_Minh": 10, "America/New_York": 22}[host_timezone]
            reference = datetime.fromisoformat("2026-11-02T03:00:00+00:00")
            assert datetime.fromtimestamp(reference.timestamp()).hour == expected_hour
            events = parse_envelopes(bronze_records(spark, [
                "app.bsky.feed.post", "app.bsky.feed.like", "app.bsky.feed.repost",
            ], {"createdAt": created_at,
                "reply": {"parent": {"uri": targets[1]}},
                "embed": {"$type": "app.bsky.embed.record", "record": {"uri": targets[2]}}}))
            assert stage_interactions(events, state, bounds, "timezone-run", 0) == 4
            pending = state.pending_rows(targets, 10)
            expected_time = "2026-11-02T03:00:00.123456+00:00"
            assert {row["event_time"] for _, row, _ in pending} == {expected_time}
            client = Mock()
            appview = Mock()
            report = enrich_once(settings, state=state, client=client, appview=appview)
            submitted = client.insert_interaction_rows.call_args.args[0]
            assert report["submitted_interactions"] == 4 and report["pending_interactions"] == 0
            assert {row["interaction_type"] for row in submitted} == {"like", "repost", "reply", "quote"}
            assert all(row["event_time"] == expected_time and row["subject_hashtags"] == ["spark"] for row in submitted)
            appview.get_posts.assert_not_called()
        finally:
            patch.undo()
            time.tzset()
