"""In-memory counters keyed by classify.CountKey."""

from __future__ import annotations

from bluesky_counter.classify import CountKey

COUNTER_COLUMNS = (
    "bucket",
    "kafka_topic",
    "collection",
    "operation",
    "metric",
    "interaction_type",
    "flush_id",
    "count",
)


class CounterAccumulator:
    def __init__(self) -> None:
        self._counts: dict[CountKey, int] = {}

    def record_keys(self, keys: list[CountKey], count: int = 1) -> None:
        for key in keys:
            self._counts[key] = self._counts.get(key, 0) + count

    def pending(self) -> bool:
        return bool(self._counts)

    def rows_for_flush(self, flush_id: str) -> list[dict]:
        rows: list[dict] = []
        for key, total in self._counts.items():
            rows.append(
                {
                    "bucket": key.bucket,
                    "kafka_topic": key.kafka_topic,
                    "collection": key.collection,
                    "operation": key.operation,
                    "metric": key.metric,
                    "interaction_type": key.interaction_type,
                    "flush_id": flush_id,
                    "count": total,
                }
            )
        return rows

    def clear(self) -> None:
        self._counts.clear()