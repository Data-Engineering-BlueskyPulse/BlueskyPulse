"""Aggregate pipeline record counts and write them to ClickHouse."""
from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from typing import TYPE_CHECKING

import httpx
import structlog

if TYPE_CHECKING:
    from bluesky_collector.config import Settings

log = structlog.get_logger(__name__)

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


def dimensions_from_envelope(envelope: dict, kafka_topic: str) -> dict[str, str]:
    payload = envelope.get("message", {}).get("payload", {})
    ptype = str(payload.get("$type", ""))
    if ptype.endswith("#commit"):
        kind = "commit"
    elif ptype.endswith("#identity"):
        kind = "identity"
    elif ptype.endswith("#account"):
        kind = "account"
    elif ptype.endswith("#sync"):
        kind = "sync"
    else:
        kind = "unknown"
    return {
        "kafka_topic": kafka_topic,
        "ingest_mode": envelope.get("ingest", {}).get("mode") or "",
        "kind": kind,
        "collection": str(payload.get("collection") or ""),
        "operation": str(payload.get("operation") or ""),
        "interaction_type": "",
        "reason": "",
    }


def build_count_row(
    *,
    service: str,
    stage: str,
    source_key: str,
    window_start: str,
    window_end: str,
    count: int,
    **dims: str,
) -> dict:
    return {
        "service": service,
        "stage": stage,
        "source_key": source_key,
        "window_start": window_start,
        "window_end": window_end,
        "kafka_topic": dims.get("kafka_topic", ""),
        "ingest_mode": dims.get("ingest_mode", ""),
        "kind": dims.get("kind", ""),
        "collection": dims.get("collection", ""),
        "operation": dims.get("operation", ""),
        "interaction_type": dims.get("interaction_type", ""),
        "reason": dims.get("reason", ""),
        "count": count,
    }


class ClickHouseCountWriter:
    """Best-effort INSERT into pipeline_counts; failures are logged only."""

    def __init__(self, cfg: Settings) -> None:
        self._url = (cfg.clickhouse_url or "").rstrip("/")
        self._database = cfg.clickhouse_database
        self._user = cfg.clickhouse_user
        self._password = cfg.clickhouse_password.get_secret_value()
        self._timeout = cfg.clickhouse_timeout_seconds

    @property
    def enabled(self) -> bool:
        return bool(self._url)

    async def insert_rows(self, rows: list[dict]) -> None:
        if not rows:
            return
        print(json.dumps({"pipeline_counts": rows}, ensure_ascii=False), flush=True)
        if not self.enabled:
            return
        payload = "\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n"
        query = (
            f"INSERT INTO pipeline_counts ({', '.join(PIPELINE_COUNT_COLUMNS)}) "
            "FORMAT JSONEachRow"
        )
        params = {
            "database": self._database,
            "query": query,
            "date_time_input_format": "best_effort",
            "session_timezone": "UTC",
        }
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.post(
                    f"{self._url}/",
                    params=params,
                    content=payload.encode("utf-8"),
                    headers={
                        "X-ClickHouse-User": self._user,
                        "X-ClickHouse-Key": self._password,
                        "Content-Type": "application/json",
                    },
                )
                response.raise_for_status()
        except Exception as exc:
            log.warning("pipeline_counts_write_failed", error=str(exc), rows=len(rows))


class CountAccumulator:
    """In-memory counters keyed by stage, job, and envelope dimensions."""

    def __init__(
        self,
        service: str,
        worker_id: str,
        flush_seconds: float,
        writer: ClickHouseCountWriter,
    ) -> None:
        self.service = service
        self.worker_id = worker_id
        self.flush_seconds = flush_seconds
        self.writer = writer
        self._window_start = time.monotonic()
        self._window_start_utc = datetime.now(timezone.utc)
        self._last_emit = time.monotonic()
        self._counts: dict[tuple, int] = {}

    def record_envelope(self, stage: str, envelope: dict, kafka_topic: str, *, count: int = 1) -> None:
        job_id = envelope.get("ingest", {}).get("job_id") or 0
        dims = dimensions_from_envelope(envelope, kafka_topic)
        key = (stage, job_id, *tuple(dims.values()))
        self._counts[key] = self._counts.get(key, 0) + count

    def _rows_for_emit(self, window_end: datetime) -> list[dict]:
        window_start = _utc_iso(self._window_start_utc)
        window_end_s = _utc_iso(window_end)
        rows: list[dict] = []
        for key, count in self._counts.items():
            (
                stage,
                job_id,
                kafka_topic,
                ingest_mode,
                kind,
                collection,
                operation,
                interaction_type,
                reason,
            ) = key
            source_key = f"{job_id}:{self.worker_id}:{window_start}"
            rows.append(
                build_count_row(
                    service=self.service,
                    stage=stage,
                    source_key=source_key,
                    window_start=window_start,
                    window_end=window_end_s,
                    count=count,
                    kafka_topic=kafka_topic,
                    ingest_mode=ingest_mode,
                    kind=kind,
                    collection=collection,
                    operation=operation,
                    interaction_type=interaction_type,
                    reason=reason,
                )
            )
        return rows

    def _reset_window(self) -> None:
        self._counts.clear()
        self._window_start = time.monotonic()
        self._window_start_utc = datetime.now(timezone.utc)
        self._last_emit = self._window_start

    async def maybe_emit(self) -> None:
        if not self._counts:
            return
        now = time.monotonic()
        if now - self._last_emit < self.flush_seconds:
            return
        await self.emit()

    async def emit(self) -> None:
        if not self._counts:
            return
        window_end = datetime.now(timezone.utc)
        rows = self._rows_for_emit(window_end)
        await self.writer.insert_rows(rows)
        self._reset_window()
