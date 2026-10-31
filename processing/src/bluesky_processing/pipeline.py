"""Read Kafka once; archive raw batches and insert normalized posts directly."""

import json
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from bluesky_processing.bronze import archive_batch, to_bronze
from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing.config import MODULE_ROOT, Settings
from bluesky_processing.normalize import parse_envelopes, to_post_changes

if TYPE_CHECKING:
    from pyspark.sql import DataFrame, SparkSession
    from pyspark.sql.streaming import StreamingQuery


@dataclass(frozen=True)
class ProcessingRun:
    checkpoint: Path
    run_id: str


def prepare_run(settings: Settings, *, resume: bool = False, checkpoint: Path | None = None) -> ProcessingRun:
    run_id = uuid4().hex
    root = checkpoint or settings.processing_checkpoint_dir
    root = (root if root.is_absolute() else MODULE_ROOT / root).resolve()
    output = settings.bronze_raw_dir
    if root == output or root in output.parents or output in root.parents:
        raise RuntimeError("Checkpoint and Bronze output must not overlap")
    if (root / "blueskypulse-source.json").exists() or (root / "offsets").exists():
        raise RuntimeError("Use a processing checkpoint root, not a legacy checkpoint or an individual run directory")
    latest = root / "latest-run.json"
    if resume and latest.is_file():
        try:
            run_id = UUID(json.loads(latest.read_text(encoding="utf-8"))["run_id"]).hex
        except (ValueError, TypeError, KeyError, AttributeError):
            raise RuntimeError("Invalid latest processing checkpoint reference") from None
    path = root / run_id
    binding = {
        "pipeline_version": 1,
        "event_time_source": "message.payload.record.createdAt",
        "kafka_bootstrap": settings.kafka_bootstrap,
        "kafka_topic": settings.kafka_topic,
        "bronze_output": str(output),
        "clickhouse_url": str(settings.clickhouse_url),
        "clickhouse_database": settings.clickhouse_database,
        "clickhouse_batch_rows": settings.clickhouse_batch_rows,
    }
    manifest = path / "blueskypulse-source.json"
    if manifest.is_file():
        saved = json.loads(manifest.read_text(encoding="utf-8"))
        saved_id = saved.pop("run_id", None)
        if saved != binding:
            raise RuntimeError("Checkpoint belongs to a different source, target or pipeline version")
        try:
            run_id = UUID(saved_id).hex
        except (ValueError, TypeError, AttributeError):
            raise RuntimeError("Checkpoint has an invalid processing run ID") from None
        if run_id != path.name:
            raise RuntimeError("Checkpoint has an invalid processing run ID")
    else:
        if resume and latest.is_file():
            raise RuntimeError("Saved processing checkpoint is missing its manifest")
        if path.exists() and any(path.iterdir()):
            raise RuntimeError("Checkpoint directory is nonempty but has no pipeline manifest")
        path.mkdir(parents=True, exist_ok=True)
        with manifest.open("x", encoding="utf-8") as stream:
            json.dump({**binding, "run_id": run_id}, stream, indent=2)
            stream.write("\n")
    root.mkdir(parents=True, exist_ok=True)
    pending = root / f"latest-run-{uuid4().hex}.json.tmp"
    pending.write_text(json.dumps({"run_id": run_id}) + "\n", encoding="utf-8")
    pending.replace(latest)
    return ProcessingRun(path, run_id)


def process_batch(records: "DataFrame", batch_id: int, settings: Settings, run: ProcessingRun) -> None:
    bronze = to_bronze(records).persist()
    try:
        if bronze.isEmpty():
            return
        output = settings.bronze_raw_dir / f"run_id={run.run_id}" / f"batch_id={batch_id:020d}"
        archive_batch(bronze, output)
        # Normalize the in-memory batch; Bronze is never read on this path.
        count = ClickHouseClient(settings).insert_posts(to_post_changes(parse_envelopes(bronze)), run.run_id, batch_id)
        print(json.dumps({"batch_id": batch_id, "run_id": run.run_id, "submitted_posts": count}), flush=True)
    finally:
        bronze.unpersist()


def start_processing(
    spark: "SparkSession", settings: Settings, run: ProcessingRun, *, available_now: bool = False
) -> "StreamingQuery":
    ClickHouseClient(settings).check_target()
    records = spark.readStream.format("kafka").options(**settings.kafka_options()).load()
    writer = (
        records.writeStream.queryName("processing-live")
        .foreachBatch(lambda batch, batch_id: process_batch(batch, batch_id, settings, run))
        .option("checkpointLocation", run.checkpoint.as_uri())
    )
    if available_now:
        writer = writer.trigger(availableNow=True)
    return writer.start()
