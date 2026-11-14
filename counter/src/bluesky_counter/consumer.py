"""Kafka consumer loop: classify, accumulate, flush to ClickHouse, then commit offsets."""

from __future__ import annotations

import signal
import time
import uuid
from typing import TYPE_CHECKING

import structlog
from confluent_kafka import Consumer, KafkaException

from bluesky_counter.accumulator import CounterAccumulator
from bluesky_counter.classify import classify_kafka_value
from bluesky_counter.clickhouse import ClickHouseClient

if TYPE_CHECKING:
    from bluesky_counter.config import Settings

log = structlog.get_logger(__name__)


class CounterConsumer:
    def __init__(self, cfg: Settings) -> None:
        self._cfg = cfg
        self._accumulator = CounterAccumulator()
        self._writer = ClickHouseClient(cfg)
        self._consumer = Consumer(
            {
                "bootstrap.servers": cfg.kafka_bootstrap,
                "group.id": cfg.counter_group_id,
                "enable.auto.commit": False,
                "auto.offset.reset": cfg.counter_auto_offset_reset,
            }
        )
        self._stop = False
        self._last_flush = time.monotonic()

    def _handle_signal(self, signum, frame) -> None:
        log.info("counter_shutdown_signal", signal=signum)
        self._stop = True

    def run(self) -> None:
        signal.signal(signal.SIGINT, self._handle_signal)
        signal.signal(signal.SIGTERM, self._handle_signal)
        topic = self._cfg.kafka_topic_live
        self._consumer.subscribe([topic])
        log.info(
            "counter_started",
            topic=topic,
            group_id=self._cfg.counter_group_id,
            flush_seconds=self._cfg.counter_flush_seconds,
        )
        try:
            while not self._stop:
                message = self._consumer.poll(self._cfg.counter_poll_timeout_seconds)
                if message is None:
                    self._maybe_flush()
                    continue
                if message.error():
                    raise KafkaException(message.error())
                keys = classify_kafka_value(message.value() or b"", message.topic() or topic)
                self._accumulator.record_keys(keys)
                self._maybe_flush()
        finally:
            self._flush(commit=True)
            self._consumer.close()
            log.info("counter_stopped")

    def _maybe_flush(self) -> None:
        if not self._accumulator.pending():
            return
        elapsed = time.monotonic() - self._last_flush
        if elapsed >= self._cfg.counter_flush_seconds:
            self._flush(commit=True)

    def _flush(self, *, commit: bool = False) -> None:
        if not self._accumulator.pending():
            return
        flush_id = str(uuid.uuid4())
        rows = self._accumulator.rows_for_flush(flush_id)
        try:
            self._writer.insert_counter_rows(rows)
        except Exception as exc:
            log.warning("counter_flush_failed", error=str(exc), rows=len(rows))
            return
        self._accumulator.clear()
        self._last_flush = time.monotonic()
        if commit:
            self._consumer.commit(asynchronous=False)
        log.info("counter_flushed", flush_id=flush_id, rows=len(rows))