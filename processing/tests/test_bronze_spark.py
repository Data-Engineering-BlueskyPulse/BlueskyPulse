"""Opt-in real Spark checks; no broker, containers or network are started."""

import os

import pytest

from bluesky_processing.bronze import archive_batch, to_bronze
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
def test_completed_bronze_batch_is_not_rewritten_on_retry(spark, tmp_path):
    source = spark.sql("""
        SELECT unhex('FF00') AS key, unhex('FF7B') AS value, 'test' AS topic,
               0 AS partition, 42L AS offset, TIMESTAMP '2026-10-31 00:00:00' AS timestamp,
               0 AS timestampType, CAST(array() AS ARRAY<STRUCT<key:STRING,value:BINARY>>) AS headers
    """)
    output = tmp_path / "run_id=regression" / "batch_id=00000000000000000001"
    archive_batch(to_bronze(source), output)
    assert (output / "_SUCCESS").is_file()
    original_files = sorted(output.rglob("*.parquet"))
    archive_batch(to_bronze(source), output)
    assert sorted(output.rglob("*.parquet")) == original_files
    row = spark.read.parquet(str(output)).first()
    assert row.kafka_offset == 42
    assert bytes(row.raw_value) == b"\xff{"
