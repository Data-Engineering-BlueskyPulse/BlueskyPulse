"""Persist Kafka records unchanged before any business parsing or filtering."""

from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from pyspark.sql import DataFrame


def to_bronze(records: "DataFrame") -> "DataFrame":
    from pyspark.sql import functions as F

    return records.select(
        F.col("key").alias("kafka_key"),
        F.col("value").alias("raw_value"),
        F.col("value").cast("string").alias("raw_json"),
        F.col("topic").alias("kafka_topic"),
        F.col("partition").alias("kafka_partition"),
        F.col("offset").alias("kafka_offset"),
        F.col("timestamp").alias("kafka_timestamp"),
        F.col("timestampType").alias("kafka_timestamp_type"),
        F.col("headers").alias("kafka_headers"),
        F.current_timestamp().alias("ingested_at"),
    ).withColumn("ingest_date", F.to_date("ingested_at"))


def archive_batch(records: "DataFrame", output: Path) -> None:
    """Reuse completed raw batches; overwrite only this run's incomplete batch."""
    if (output / "_SUCCESS").is_file():
        return
    # Hadoop's local Path must receive literal '=' segments, not Path.as_uri()'s %3D.
    records.write.mode("overwrite").partitionBy("ingest_date").parquet(str(output))
