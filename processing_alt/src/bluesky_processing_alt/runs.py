"""Bind local Flink state to one source and target and retain replay boundaries."""

import hashlib
import json
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID, uuid4

import fcntl
from kafka import KafkaConsumer, TopicPartition

from .config import MODULE_ROOT


@dataclass(frozen=True)
class Run:
    checkpoint: Path
    run_id: str


def write_json(path: Path, value: dict) -> None:
    pending = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
    pending.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")
    pending.replace(path)


@contextmanager
def prepare_run(settings, *, interactions: bool, resume: bool, root: Path | None = None):
    root = root or (settings.interaction_checkpoint_dir if interactions else settings.processing_checkpoint_dir)
    root = (MODULE_ROOT / root).resolve()
    bronze = settings.bronze_raw_dir
    if root == bronze or root in bronze.parents or bronze in root.parents:
        raise RuntimeError("Checkpoint and Bronze paths must not overlap")
    if (root / "flink-binding.json").exists() or (root / "blueskypulse-source.json").exists():
        raise RuntimeError("Pass the Flink checkpoint root containing runs")
    root.mkdir(parents=True, exist_ok=True)
    with (root / ".lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("Another Flink job is using this checkpoint root") from None

        latest = root / "latest-run.json"
        binding = {
            "version": 1,
            "stream": "interactions" if interactions else "raw",
            "kafka_bootstrap": settings.kafka_bootstrap,
            "raw_topic": settings.kafka_topic,
            "enriched_topic": settings.kafka_interaction_topic,
            "bronze_output": str(bronze),
            "clickhouse": [str(settings.clickhouse_url), settings.clickhouse_database],
            "write_buffer": [settings.clickhouse_batch_rows, settings.flink_flush_interval_ms],
            "metadata_cache": [settings.hazelcast_cluster_name, settings.hazelcast_map_name],
            "postgres": hashlib.sha256(settings.postgres_dsn.get_secret_value().encode()).hexdigest(),
        }
        if resume and latest.is_file():
            run_id = UUID(json.loads(latest.read_text(encoding="utf-8"))["run_id"]).hex
            path = root / run_id
            if not (path / "flink-binding.json").is_file():
                raise RuntimeError("Saved Flink run is missing its binding")
            if json.loads((path / "flink-binding.json").read_text(encoding="utf-8")) != binding:
                raise RuntimeError("Checkpoint belongs to a different Flink source, target or configuration")
        else:
            run_id = uuid4().hex
            path = root / run_id
            path.mkdir()
            write_json(path / "flink-binding.json", binding)
            write_json(latest, {"run_id": run_id})

        yield Run(path, run_id)


def get_offsets(settings, topic: str, *, earliest: bool = False) -> dict[str, int]:
    with KafkaConsumer(bootstrap_servers=settings.kafka_bootstrap, request_timeout_ms=15000) as consumer:
        if topic not in consumer.topics():
            raise RuntimeError(f"Kafka topic does not exist: {topic}")
        partitions = [TopicPartition(topic, part) for part in sorted(consumer.partitions_for_topic(topic))]
        offsets = consumer.beginning_offsets(partitions) if earliest else consumer.end_offsets(partitions)
        return {str(part.partition): offsets[part] for part in partitions}


def prepare_offsets(run, settings, *, interactions: bool, available_now: bool) -> dict:
    path = run.checkpoint / "flink-offsets.json"
    topic = settings.kafka_interaction_topic if interactions else settings.kafka_topic
    if path.is_file():
        offsets = json.loads(path.read_text(encoding="utf-8"))
    else:
        offsets = {"generation": uuid4().hex, "start": get_offsets(settings, topic, earliest=interactions)}
        write_json(path, offsets)

    if offsets.get("mode") not in (None, available_now):
        raise RuntimeError("Resume the same Flink source mode until the bounded run completes")
    if "mode" not in offsets:
        offsets["mode"] = available_now
        if available_now:
            offsets["end"] = get_offsets(settings, topic)
        write_json(path, offsets)
    return offsets


def finish_available_now(run, offsets) -> None:
    write_json(run.checkpoint / "flink-offsets.json", {
        "generation": uuid4().hex,
        "start": offsets["end"],
    })


def latest_restore_point(path: Path) -> Path | None:
    points = [*path.glob("checkpoints/*/chk-*/_metadata"), *path.glob("savepoints/savepoint-*/_metadata")]
    newest = max(points, key=lambda file: file.stat().st_mtime_ns, default=None)
    return newest.parent if newest else None
