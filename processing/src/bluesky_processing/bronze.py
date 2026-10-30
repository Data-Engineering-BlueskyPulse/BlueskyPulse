"""Persist Kafka records unchanged before any business parsing or filtering."""

import json
from typing import TYPE_CHECKING

from bluesky_processing.config import Settings

if TYPE_CHECKING:
    from pyspark.sql import DataFrame, SparkSession
    from pyspark.sql.streaming import StreamingQuery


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


def bind_checkpoint(settings: Settings) -> None:
    """Refuse accidental reuse of a checkpoint with another source or output."""
    settings.bronze_checkpoint_dir.mkdir(parents=True, exist_ok=True)
    manifest = settings.bronze_checkpoint_dir / "blueskypulse-source.json"
    binding = {
        "bronze_schema_version": 1,
        "kafka_bootstrap": settings.kafka_bootstrap,
        "kafka_topic": settings.kafka_topic,
        "output": str(settings.bronze_raw_dir),
    }
    try:
        with manifest.open("x", encoding="utf-8") as stream:
            json.dump(binding, stream, indent=2)
            stream.write("\n")
    except FileExistsError:
        if json.loads(manifest.read_text(encoding="utf-8")) != binding:
            raise RuntimeError("Checkpoint belongs to a different Kafka source, output or Bronze schema")


def start_bronze(spark: "SparkSession", settings: Settings, *, available_now: bool = False) -> "StreamingQuery":
    bind_checkpoint(settings)
    records = spark.readStream.format("kafka").options(**settings.kafka_options()).load()
    return write_bronze(to_bronze(records), settings, available_now=available_now)


def write_bronze(records: "DataFrame", settings: Settings, *, available_now: bool = False) -> "StreamingQuery":
    writer = (
        records.writeStream.format("parquet")
        .queryName("bronze-jetstream")
        .outputMode("append")
        .option("path", settings.bronze_raw_dir.as_uri())
        .option("checkpointLocation", settings.bronze_checkpoint_dir.as_uri())
        .partitionBy("ingest_date")
    )
    if available_now:
        writer = writer.trigger(availableNow=True)
    else:
        writer = writer.trigger(processingTime=f"{settings.bronze_trigger_seconds} seconds")
    return writer.start()
