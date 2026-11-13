"""Read Kafka once; archive raw batches and insert normalized posts directly."""

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from bluesky_processing.bronze import archive_batch, to_bronze
from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing.counts import (
    emit_counts,
    rows_for_interaction_candidates,
    rows_for_posts_submitted,
    rows_for_received,
)
from bluesky_processing.config import MODULE_ROOT, Settings
from bluesky_processing.enrichment import EnrichmentRuntime, seed_post_metadata, stage_interactions
from bluesky_processing.normalize import parse_envelopes, to_post_changes, to_watchlist_checks
from bluesky_processing.hashtags import HashtagStore, snapshot_for_batch
from bluesky_processing.watchlists import WatchlistStore, watchlist_snapshot_for_batch
from bluesky_processing.topics import TopicStore, topic_snapshot_for_batch

if TYPE_CHECKING:
    from pyspark.sql import DataFrame, SparkSession
    from pyspark.sql.streaming import StreamingQuery


@dataclass(frozen=True)
class ProcessingRun:
    checkpoint: Path
    run_id: str


def prepare_run(settings: Settings, *, resume: bool = False, checkpoint: Path | None = None,
                interactions: bool = False) -> ProcessingRun:
    run_id = uuid4().hex
    root = checkpoint or (settings.interaction_checkpoint_dir if interactions else settings.processing_checkpoint_dir)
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
        "pipeline_version": 6,
        "stream": "interaction-sink" if interactions else "processing-live",
        "event_time_source": "message.payload.record.createdAt",
        "kafka_bootstrap": settings.kafka_bootstrap,
        "kafka_topic": settings.kafka_interaction_topic if interactions else settings.kafka_topic,
        "interaction_output_topic": settings.kafka_interaction_topic,
        "bronze_output": str(output),
        "clickhouse_url": str(settings.clickhouse_url),
        "clickhouse_database": settings.clickhouse_database,
        "clickhouse_batch_rows": settings.clickhouse_batch_rows,
        "metadata_cache": [settings.hazelcast_cluster_name, settings.hazelcast_map_name],
        "hashtag_config_source": hashlib.sha256(
            settings.postgres_dsn.get_secret_value().encode()
        ).hexdigest(),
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


def process_batch(records: "DataFrame", batch_id: int, settings: Settings, run: ProcessingRun,
                  runtime=None, heartbeat=None) -> None:
    if runtime is None:
        runtime = EnrichmentRuntime(
            settings,
            on_drop=heartbeat.dropped if heartbeat else None,
            run_id=run.run_id,
        )
        try:
            return process_batch(records, batch_id, settings, run, runtime, heartbeat)
        finally:
            runtime.close()
    bronze = to_bronze(records).persist()
    try:
        if bronze.isEmpty():
            return
        output = settings.bronze_raw_dir / f"run_id={run.run_id}" / f"batch_id={batch_id:020d}"
        archive_batch(bronze, output)
        snapshot = snapshot_for_batch(HashtagStore(settings), run.checkpoint, batch_id)
        topics = topic_snapshot_for_batch(TopicStore(settings), run.checkpoint, batch_id)
        watchlists = watchlist_snapshot_for_batch(WatchlistStore(settings), run.checkpoint, batch_id)
        # Normalize the in-memory batch; Bronze is never read on this path.
        events = parse_envelopes(bronze)
        rules = topics.compile()
        canonical = seed_post_metadata(events, runtime.cache, rules)
        posts = to_post_changes(events, snapshot.labels(), rules, canonical)
        posts = posts.persist()
        count_client = ClickHouseClient(settings)
        count_rows = rows_for_received(events, run.run_id, batch_id)
        try:
            count = count_client.insert_posts(posts, run.run_id, batch_id)
            check_count = count_client.insert_watchlist_checks(
                to_watchlist_checks(posts, watchlists.compile()), run.run_id, batch_id)
            count_rows.extend(rows_for_posts_submitted(posts, run.run_id, batch_id))
        finally:
            posts.unpersist()
        queued, interaction_by_type = stage_interactions(
            events, runtime.buffer, snapshot.labels(), rules
        )
        count_rows.extend(rows_for_interaction_candidates(interaction_by_type, run.run_id, batch_id))
        emit_counts(count_client, count_rows)
        print(json.dumps({"observed_interactions": queued, "batch_id": batch_id, "run_id": run.run_id, "submitted_posts": count, "submitted_watchlist_checks": check_count,
                          "watchlist_snapshot": watchlists.fingerprint,
                          "watchlist_snapshot_at": watchlists.captured_at,
                          "hashtag_snapshot": snapshot.fingerprint,
                          "hashtag_snapshot_at": snapshot.captured_at,
                          "topic_snapshot": topics.fingerprint, "topic_snapshot_at": topics.captured_at}), flush=True)
        if heartbeat is not None:
            heartbeat.batch_done(batch_id, count)
    finally:
        bronze.unpersist()


def start_processing(
    spark: "SparkSession", settings: Settings, run: ProcessingRun, *, available_now: bool = False, runtime=None,
    heartbeat=None,
) -> "StreamingQuery":
    ClickHouseClient(settings).check_target()
    runtime = runtime or EnrichmentRuntime(
        settings,
        on_drop=heartbeat.dropped if heartbeat else None,
        run_id=run.run_id,
    )
    try:
        records = spark.readStream.format("kafka").options(**settings.kafka_options()).load()
        writer = (
            records.writeStream.queryName("processing-live")
            .foreachBatch(lambda batch, batch_id: process_batch(batch, batch_id, settings, run, runtime, heartbeat))
            .option("checkpointLocation", run.checkpoint.as_uri())
        )
        if available_now:
            writer = writer.trigger(availableNow=True)
        query = writer.start()
    except Exception:
        runtime.close()
        raise
    query.enrichment_runtime = runtime
    return query
