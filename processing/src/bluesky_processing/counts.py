"""Build and emit pipeline_counts rows for the processing services."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from bluesky_processing.clickhouse import ClickHouseClient

log = logging.getLogger(__name__)

PIPELINE_COUNT_COLUMNS = (
    "service",
    "stage",
    "source_key",
    "window_start",
    "window_end",
    "kafka_topic",
    "ingest_mode",
    "kind",
    "collection",
    "operation",
    "interaction_type",
    "reason",
    "count",
)


def _utc_iso(dt: datetime | None = None) -> str:
    instant = dt or datetime.now(timezone.utc)
    return instant.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def build_count_row(
    *,
    service: str,
    stage: str,
    source_key: str,
    count: int,
    window_start: str | None = None,
    window_end: str | None = None,
    kafka_topic: str = "",
    ingest_mode: str = "",
    kind: str = "",
    collection: str = "",
    operation: str = "",
    interaction_type: str = "",
    reason: str = "",
) -> dict:
    end = window_end or _utc_iso()
    start = window_start or end
    return {
        "service": service,
        "stage": stage,
        "source_key": source_key,
        "window_start": start,
        "window_end": end,
        "kafka_topic": kafka_topic,
        "ingest_mode": ingest_mode,
        "kind": kind,
        "collection": collection,
        "operation": operation,
        "interaction_type": interaction_type,
        "reason": reason,
        "count": count,
    }


def batch_source_key(run_id: str, batch_id: int) -> str:
    return f"{run_id}:{batch_id}"


def rows_for_received(events, run_id: str, batch_id: int) -> list[dict]:
    window = _utc_iso()
    source_key = batch_source_key(run_id, batch_id)
    rows: list[dict] = []
    grouped = events.groupBy("kafka_topic", "ingest_mode", "collection", "operation").count().collect()
    for row in grouped:
        rows.append(
            build_count_row(
                service="processing-stream",
                stage="processing.received",
                source_key=source_key,
                window_start=window,
                window_end=window,
                count=int(row["count"]),
                kafka_topic=row["kafka_topic"] or "",
                ingest_mode=row["ingest_mode"] or "",
                kind="commit" if row["collection"] else "",
                collection=row["collection"] or "",
                operation=row["operation"] or "",
            )
        )
    return rows


def rows_for_posts_submitted(posts, run_id: str, batch_id: int) -> list[dict]:
    window = _utc_iso()
    source_key = batch_source_key(run_id, batch_id)
    rows: list[dict] = []
    grouped = posts.groupBy("operation").count().collect()
    for row in grouped:
        rows.append(
            build_count_row(
                service="processing-stream",
                stage="processing.posts_submitted",
                source_key=source_key,
                window_start=window,
                window_end=window,
                count=int(row["count"]),
                collection="app.bsky.feed.post",
                operation=row["operation"] or "",
            )
        )
    return rows


def rows_for_interaction_candidates(by_type: dict[str, int], run_id: str, batch_id: int) -> list[dict]:
    window = _utc_iso()
    source_key = batch_source_key(run_id, batch_id)
    return [
        build_count_row(
            service="processing-stream",
            stage="processing.interaction_candidates",
            source_key=source_key,
            window_start=window,
            window_end=window,
            count=count,
            interaction_type=interaction_type,
        )
        for interaction_type, count in sorted(by_type.items())
    ]


def rows_for_sink(counts: dict[tuple[str, str, str], int], run_id: str, batch_id: int) -> list[dict]:
    window = _utc_iso()
    source_key = batch_source_key(run_id, batch_id)
    rows: list[dict] = []
    for (stage, interaction_type, reason), count in sorted(counts.items()):
        rows.append(
            build_count_row(
                service="processing-sink",
                stage=stage,
                source_key=source_key,
                window_start=window,
                window_end=window,
                count=count,
                interaction_type=interaction_type,
                reason=reason,
            )
        )
    return rows


def emit_counts(client: ClickHouseClient | None, rows: list[dict]) -> None:
    if not rows:
        return
    print(json.dumps({"pipeline_counts": rows}, ensure_ascii=False), flush=True)
    if client is None:
        return
    try:
        client.insert_pipeline_counts(rows)
    except Exception as exc:
        log.warning("pipeline_counts_write_failed: %s", exc)


class PipelineCountEmitter:
    """Periodic enrichment-stage counter with monotonic emit sequence."""

    def __init__(
        self,
        *,
        service: str,
        run_id: str,
        client: ClickHouseClient | None,
        flush_seconds: float = 60.0,
    ) -> None:
        self.service = service
        self.run_id = run_id
        self.client = client
        self.flush_seconds = flush_seconds
        self._seq = 0
        self._pending: dict[tuple, int] = {}

    def record(
        self,
        stage: str,
        *,
        count: int = 1,
        interaction_type: str = "",
        reason: str = "",
    ) -> None:
        key = (stage, interaction_type, reason)
        self._pending[key] = self._pending.get(key, 0) + count

    def maybe_emit(self, elapsed_seconds: float) -> None:
        if not self._pending or elapsed_seconds < self.flush_seconds:
            return
        self.emit()

    def emit(self) -> None:
        if not self._pending:
            return
        self._seq += 1
        window = _utc_iso()
        source_key = f"{self.run_id}:enrich:{self._seq}"
        rows = [
            build_count_row(
                service=self.service,
                stage=stage,
                source_key=source_key,
                window_start=window,
                window_end=window,
                count=count,
                interaction_type=interaction_type,
                reason=reason,
            )
            for (stage, interaction_type, reason), count in self._pending.items()
        ]
        emit_counts(self.client, rows)
        self._pending.clear()
