"""Stream completed Bronze Parquet files into normalized Silver posts."""

import json
from typing import TYPE_CHECKING

from bluesky_processing.normalize import parse_envelopes, to_post_changes

if TYPE_CHECKING:
    from pyspark.sql import SparkSession
    from pyspark.sql.streaming import StreamingQuery

    from bluesky_processing.config import Settings


def bind_post_checkpoint(settings: "Settings") -> None:
    settings.silver_post_checkpoint_dir.mkdir(parents=True, exist_ok=True)
    manifest = settings.silver_post_checkpoint_dir / "blueskypulse-source.json"
    binding = {
        "silver_schema_version": 1,
        "event_time_source": "message.payload.record.createdAt",
        "input": str(settings.bronze_raw_dir),
        "output": str(settings.silver_post_dir),
    }
    try:
        with manifest.open("x", encoding="utf-8") as stream:
            json.dump(binding, stream, indent=2)
            stream.write("\n")
    except FileExistsError:
        if json.loads(manifest.read_text(encoding="utf-8")) != binding:
            raise RuntimeError("Silver checkpoint belongs to a different input, output or normalization contract")


def start_silver_posts(
    spark: "SparkSession", settings: "Settings", *, available_now: bool = False
) -> "StreamingQuery":
    if not settings.bronze_raw_dir.is_dir():
        raise RuntimeError("Bronze output does not exist yet; run stream-bronze first")
    # Read committed file-sink metadata, not a recursive listing of unfinished files.
    schema = spark.read.parquet(settings.bronze_raw_dir.as_uri()).schema
    bind_post_checkpoint(settings)
    bronze = spark.readStream.schema(schema).parquet(settings.bronze_raw_dir.as_uri())
    writer = (
        to_post_changes(parse_envelopes(bronze)).writeStream.format("parquet")
        .queryName("silver-post-changes")
        .outputMode("append")
        .option("path", settings.silver_post_dir.as_uri())
        .option("checkpointLocation", settings.silver_post_checkpoint_dir.as_uri())
        .partitionBy("event_date")
    )
    if available_now:
        writer = writer.trigger(availableNow=True)
    return writer.start()
