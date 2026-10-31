"""Verify source times, post routing and Silver checkpoint continuation on Spark."""

import json
import os
from datetime import datetime

import pytest

from bluesky_processing.bronze import to_bronze
from bluesky_processing.config import Settings
from bluesky_processing.normalize import parse_envelopes, to_post_changes
from bluesky_processing.silver import bind_post_checkpoint, start_silver_posts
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
    posts = to_post_changes(events).collect()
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


def test_silver_post_checkpoint_resumes_and_appends(spark, tmp_path):
    settings = Settings(_env_file=None, data_dir=tmp_path / "data", checkpoint_dir=tmp_path / "checkpoints")

    def append_bronze(collections):
        bronze_records(spark, collections).write.mode("append").partitionBy("ingest_date").parquet(
            settings.bronze_raw_dir.as_uri()
        )

    def run_once():
        query = start_silver_posts(spark, settings, available_now=True)
        try:
            assert query.awaitTermination(60), "Silver stream did not finish in 60 seconds"
        finally:
            if query.isActive:
                query.stop()
        return str(query.id)

    append_bronze(["app.bsky.feed.post", "app.bsky.feed.like", "app.bsky.feed.repost"])
    first_id = run_once()
    assert spark.read.parquet(settings.silver_post_dir.as_uri()).count() == 1
    assert run_once() == first_id
    assert spark.read.parquet(settings.silver_post_dir.as_uri()).count() == 1
    append_bronze(["app.bsky.feed.post"])
    assert run_once() == first_id
    assert spark.read.parquet(settings.silver_post_dir.as_uri()).count() == 2
    # Resume tracks consumed Bronze files; business replay dedup is a separate scope.


def test_silver_checkpoint_rejects_different_input(tmp_path):
    settings = Settings(_env_file=None, data_dir=tmp_path / "first", checkpoint_dir=tmp_path / "checkpoints")
    bind_post_checkpoint(settings)
    changed = Settings(_env_file=None, data_dir=tmp_path / "other", checkpoint_dir=settings.checkpoint_dir)
    with pytest.raises(RuntimeError, match="different input, output or normalization contract"):
        bind_post_checkpoint(changed)
