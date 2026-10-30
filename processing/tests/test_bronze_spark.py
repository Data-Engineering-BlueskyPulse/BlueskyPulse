"""Opt-in real Spark checks; no broker, containers or network are started."""

import json
import os

import pytest

from bluesky_processing.bronze import to_bronze, write_bronze
from bluesky_processing.config import Settings
from bluesky_processing.spark import create_session

pytestmark = pytest.mark.skipif(
    os.environ.get("PROCESSING_SPARK_TESTS") != "1",
    reason="Set PROCESSING_SPARK_TESTS=1 to run real Spark checks",
)


@pytest.fixture(scope="module")
def spark():
    session = create_session(Settings(), with_kafka=True)
    session.sparkContext.setLogLevel("ERROR")
    yield session
    session.stop()


def test_raw_bytes_tombstones_headers_and_metadata_survive(spark):
    source = spark.sql("""
        SELECT unhex('FF00') AS key, unhex('FF7B') AS value, 'test' AS topic,
               2 AS partition, 42L AS offset, TIMESTAMP '2026-10-31 00:00:00' AS timestamp,
               0 AS timestampType, array(named_struct('key', 'header', 'value', unhex('00FF'))) AS headers
        UNION ALL
        SELECT NULL, NULL, 'test', 2, 43L, TIMESTAMP '2026-10-31 00:00:01', 0, array()
    """)
    result = to_bronze(source).orderBy("kafka_offset").collect()
    assert bytes(result[0].kafka_key) == b"\xff\x00"
    assert bytes(result[0].raw_value) == b"\xff{"
    assert bytes(result[0].kafka_headers[0].value) == b"\x00\xff"
    assert result[0].kafka_topic == "test"
    assert result[0].kafka_partition == 2
    assert result[0].kafka_offset == 42
    assert result[0].kafka_timestamp_type == 0
    assert result[0].ingested_at is not None
    assert result[0].ingest_date is not None
    assert result[1].raw_value is None
    assert result[1].raw_json is None


def test_kafka_provider_is_on_jvm_classpath(spark):
    provider = spark._jvm.java.lang.Class.forName("org.apache.spark.sql.kafka010.KafkaSourceProvider")
    assert provider.getName() == "org.apache.spark.sql.kafka010.KafkaSourceProvider"


@pytest.mark.skipif(os.name == "nt" and not os.environ.get("HADOOP_HOME"), reason="Native Hadoop unavailable on this Windows host")
def test_parquet_and_checkpoint_resume_after_restart(spark, tmp_path):
    settings = Settings(_env_file=None, data_dir=tmp_path / "data", checkpoint_dir=tmp_path / "checkpoint")
    input_dir = tmp_path / "input"
    input_dir.mkdir()
    schema = "key STRING, value STRING, topic STRING, partition INT, offset LONG, timestamp TIMESTAMP, timestampType INT, headers ARRAY<STRUCT<key:STRING,value:STRING>>"

    def write_input(number):
        record = {"key": "sample-key", "value": f"invalid-json-{number}", "topic": "test", "partition": 0,
                  "offset": number, "timestamp": "2026-10-31T00:00:00Z", "timestampType": 0, "headers": []}
        (input_dir / f"{number}.json").write_text(json.dumps(record) + "\n", encoding="utf-8")

    def run_once():
        source = spark.readStream.schema(schema).json(input_dir.as_uri()).selectExpr(
            "CAST(key AS BINARY) AS key", "CAST(value AS BINARY) AS value", "topic", "partition", "offset",
            "timestamp", "timestampType", "CAST(array() AS ARRAY<STRUCT<key:STRING,value:BINARY>>) AS headers",
        )
        query = write_bronze(to_bronze(source), settings, available_now=True)
        try:
            assert query.awaitTermination(60), "File stream did not finish in 60 seconds"
        finally:
            if query.isActive:
                query.stop()

    write_input(0)
    run_once()
    write_input(1)
    run_once()
    run_once()
    rows = spark.read.parquet(settings.bronze_raw_dir.as_uri()).orderBy("kafka_offset").collect()
    assert [row.kafka_offset for row in rows] == [0, 1]
    assert [row.raw_json for row in rows] == ["invalid-json-0", "invalid-json-1"]
    assert bytes(rows[1].raw_value) == b"invalid-json-1"
    timestamp_text = spark.read.parquet(settings.bronze_raw_dir.as_uri()).selectExpr(
        "CAST(kafka_timestamp AS STRING) AS timestamp_text"
    ).first().timestamp_text
    assert timestamp_text == "2026-10-31 00:00:00"
