"""Opt-in checks against local Kafka and ClickHouse, with isolated test data."""

import json
import os
from uuid import uuid4

import pytest

from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing.config import MODULE_ROOT, Settings
from bluesky_processing.pipeline import prepare_run, process_batch, start_processing
from bluesky_processing.spark import create_session

pytestmark = pytest.mark.skipif(
    os.environ.get("PROCESSING_LIVE_TESTS") != "1",
    reason="Set PROCESSING_LIVE_TESTS=1 with local Kafka and ClickHouse available",
)


def test_direct_clickhouse_latest_resume_and_fresh_restart(tmp_path):
    suffix = uuid4().hex[:12]
    topic = f"bsky.acceptance.direct.{suffix}"
    database = f"acceptance_{suffix}"
    settings = Settings(_env_file=None, kafka_topic=topic, clickhouse_database=database,
                        data_dir=tmp_path / "data", checkpoint_dir=tmp_path / "checkpoints")
    ClickHouseClient(Settings()).execute(f"CREATE DATABASE {database}")
    client = ClickHouseClient(settings)
    migration = MODULE_ROOT.parent / "clickhouse" / "migrations" / "001_normalized_tables.sql"
    client.execute(migration.read_text(encoding="utf-8"))
    spark = create_session(settings, with_kafka=True)
    spark.sparkContext.setLogLevel("ERROR")
    jvm = spark._jvm
    props = jvm.java.util.Properties()
    props.setProperty("bootstrap.servers", settings.kafka_bootstrap)
    admin = jvm.org.apache.kafka.clients.admin.AdminClient.create(props)
    new_topic = jvm.org.apache.kafka.clients.admin.NewTopic(topic, 1, 1)
    config = jvm.java.util.HashMap()
    config.put("retention.ms", "3600000")
    new_topic.configs(config)
    admin.createTopics(jvm.java.util.Collections.singletonList(new_topic)).all().get()
    props.setProperty("key.serializer", "org.apache.kafka.common.serialization.StringSerializer")
    props.setProperty("value.serializer", "org.apache.kafka.common.serialization.StringSerializer")
    producer = jvm.org.apache.kafka.clients.producer.KafkaProducer(props)
    query = None

    def send(number, collection="post"):
        envelope = {
            "schema_version": 1,
            "ingest": {"source": "jetstream", "mode": "realtime", "job_id": 0,
                       "ingest_time": "2026-10-31T03:00:00.654321Z"},
            "message": {"payload": {
                "seq": number, "did": "did:plc:acceptance", "collection": f"app.bsky.feed.{collection}",
                "rkey": f"record-{number}", "operation": "create",
                "time": "2026-10-31T02:00:00.222222Z",
                "record": {"text": "HỌC Spark", "langs": ["vi-VN"], "tags": ["SPARK", "Spark"],
                           "createdAt": "2026-10-30T23:59:59.123456+07:00"},
            }},
        }
        record = jvm.org.apache.kafka.clients.producer.ProducerRecord(topic, json.dumps(envelope))
        producer.send(record).get()

    def count():
        return int(client.execute("SELECT count() FROM post_changes").strip())

    try:
        send(0)  # Existing backlog must not be consumed by a new default run.
        first = prepare_run(settings)
        query = start_processing(spark, settings, first)
        query.processAllAvailable()
        assert count() == 0
        send(1)
        send(2, "like")
        query.processAllAvailable()
        assert count() == 1
        source_id = str(query.id)
        query.stop()
        send(3)  # Published while the first query is stopped.
        resumed = prepare_run(settings, resume=True)
        assert resumed == first
        query = start_processing(spark, settings, resumed, available_now=True)
        assert str(query.id) == source_id
        assert query.awaitTermination(60)
        assert count() == 2
        raw = spark.read.option("recursiveFileLookup", "true").parquet(settings.bronze_raw_dir.as_uri())
        assert raw.count() == 3  # post + like + resumed post, excluding backlog.
        assert not (settings.data_dir / "silver").exists()
        business = json.loads(client.execute(
            "SELECT formatDateTime(event_time, '%Y-%m-%d %H:%i:%S', 'UTC') AS utc, "
            "toUnixTimestamp64Micro(event_time) AS micros, "
            "toUnixTimestamp64Micro(source_time) AS source_micros, text_match, hashtags "
            "FROM post_changes LIMIT 1 FORMAT JSONEachRow"
        ))
        assert business["utc"] == "2026-10-30 16:59:59"
        assert int(business["micros"]) % 1000000 == 123456
        assert business["micros"] != business["source_micros"]
        assert business["text_match"] == "học spark"
        assert business["hashtags"] == ["spark"]
        # Retry an already completed batch: reuse raw and ClickHouse insert tokens.
        replay = spark.read.format("kafka").options(
            **{key: value for key, value in settings.kafka_options().items()
               if key not in {"startingOffsets", "maxOffsetsPerTrigger"}},
            startingOffsets=json.dumps({topic: {"0": 1}}),
            endingOffsets=json.dumps({topic: {"0": 3}}),
        ).load()
        before_retry = count()
        process_batch(replay, 999, settings, first)
        after_first_insert = count()
        process_batch(replay, 999, settings, first)
        assert count() == after_first_insert
        assert after_first_insert == before_retry + 1
        send(4)
        fresh = prepare_run(settings)
        assert fresh != first
        before_fresh = count()
        query = start_processing(spark, settings, fresh)
        query.processAllAvailable()
        assert count() == before_fresh  # Backlog from the stopped interval is skipped.
        send(5)
        query.processAllAvailable()
        assert count() == before_fresh + 1
        assert (first.checkpoint / "offsets").is_dir()
        assert (fresh.checkpoint / "offsets").is_dir()
        print(f"ACCEPTANCE database={database}, topic={topic}; direct insert, UTC, latest, resume and token retry passed")
    finally:
        if query is not None and query.isActive:
            query.stop()
        producer.close()
        admin.close()
        spark.stop()
