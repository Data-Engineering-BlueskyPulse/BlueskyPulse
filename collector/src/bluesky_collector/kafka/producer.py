"""
Async-friendly idempotent Kafka producer wrapper.

Wraps confluent-kafka's synchronous Producer in an executor thread so the
async callers never block the event loop on I/O.

Guarantees
----------
• acks=all + idempotent=true.
• publish_and_flush() / flush() raise KafkaDeliveryError if the broker NACKs
  or messages remain queued after the flush timeout.
• Messages that cannot be serialised or enqueued (too large, produce error)
  are routed to the DLQ instead of failing the job.
"""
from __future__ import annotations

import asyncio
import json
import structlog
from concurrent.futures import ThreadPoolExecutor
from typing import TYPE_CHECKING

from confluent_kafka import Producer, KafkaException

from bluesky_collector.kafka.envelope import envelope_to_kafka_message

if TYPE_CHECKING:
    from bluesky_collector.counts import CountAccumulator

log = structlog.get_logger(__name__)

# Maximum message size before routing to DLQ (keep in sync with Kafka broker config).
MAX_MESSAGE_BYTES = 8 * 1024 * 1024  # 8 MB


class KafkaDeliveryError(Exception):
    """Broker rejected a message or flush could not drain the producer queue."""


class KafkaPublisher:
    """
    Async wrapper around confluent-kafka Producer.

    Parameters
    ----------
    bootstrap : Kafka bootstrap servers string.
    topic     : Default topic to publish to.
    dlq_topic : Dead-letter queue topic.
    """

    def __init__(
        self,
        bootstrap: str,
        topic: str,
        dlq_topic: str,
        *,
        extra_config: dict | None = None,
        counts: CountAccumulator | None = None,
    ) -> None:
        config = {
            "bootstrap.servers": bootstrap,
            "enable.idempotence": True,
            "acks": "all",
            "retries": 10,
            "max.in.flight.requests.per.connection": 5,
            "linger.ms": 5,
            "batch.size": 524288,  # 512 KB
            "message.max.bytes": MAX_MESSAGE_BYTES,
        }
        if extra_config:
            config.update(extra_config)

        self._producer = Producer(config)
        self._topic = topic
        self._dlq_topic = dlq_topic
        self._loop = asyncio.get_event_loop()
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="kafka-producer")
        self._delivery_errors: list[str] = []
        self._counts = counts
        self._pending_published: list[tuple[dict, str]] = []

    async def publish(self, envelope: dict, topic: str | None = None) -> None:
        """
        Serialise and enqueue one envelope.  Does NOT flush — call flush() or
        use publish_and_flush() when you need delivery confirmation.
        """
        dest = topic or self._topic
        try:
            key, value, headers = envelope_to_kafka_message(envelope)
        except Exception as exc:
            log.error("envelope_serialise_error", exc=str(exc))
            await self._send_to_dlq(envelope, error=f"serialise: {exc}", topic=dest)
            return

        if len(value) > MAX_MESSAGE_BYTES:
            log.warning(
                "message_too_large",
                size=len(value),
                did=envelope["message"].get("payload", {}).get("did"),
            )
            await self._send_to_dlq(envelope, error=f"too_large:{len(value)}", topic=dest)
            return

        try:
            await self._loop.run_in_executor(
                self._executor,
                lambda: self._produce_main(dest, key, value, headers),
            )
            self._pending_published.append((envelope, dest))
        except KafkaException as exc:
            log.warning("kafka_produce_error", error=str(exc), topic=dest)
            await self._send_to_dlq(envelope, error=f"produce: {exc}", topic=dest)

    async def flush(self, timeout: float = 30.0) -> None:
        """Block until all queued messages are delivered or raise KafkaDeliveryError."""
        remaining = await self._loop.run_in_executor(
            self._executor,
            lambda: self._flush_sync(timeout),
        )
        if remaining > 0:
            self._pending_published.clear()
            raise KafkaDeliveryError(
                f"flush timeout: {remaining} message(s) still queued"
            )
        if self._delivery_errors:
            self._pending_published.clear()
            detail = "; ".join(self._delivery_errors[:5])
            if len(self._delivery_errors) > 5:
                detail += f" (+{len(self._delivery_errors) - 5} more)"
            raise KafkaDeliveryError(detail)
        self._commit_pending_counts()

    async def publish_and_flush(
        self, envelope: dict, topic: str | None = None
    ) -> None:
        """Publish a single envelope and wait for delivery confirmation."""
        await self.publish(envelope, topic)
        await self.flush()

    async def publish_batch_and_flush(
        self,
        envelopes: list[dict],
        topic: str | None = None,
    ) -> None:
        """Publish a batch and flush once at the end."""
        for envelope in envelopes:
            await self.publish(envelope, topic)
        if envelopes:
            await self.flush()

    async def close(self) -> None:
        await self.flush()
        self._executor.shutdown(wait=True)

    # ── internal ──────────────────────────────────────────────────────────────

    def _produce_main(
        self,
        dest: str,
        key: bytes | None,
        value: bytes,
        headers: list[tuple[str, bytes]] | None,
    ) -> None:
        self._producer.produce(
            dest,
            key=key,
            value=value,
            headers=headers,
            on_delivery=self._on_delivery,
        )

    def _flush_sync(self, timeout: float) -> int:
        self._delivery_errors.clear()
        return self._producer.flush(timeout)

    async def _send_to_dlq(self, envelope: dict, error: str, *, topic: str | None = None) -> None:
        if self._counts is not None:
            self._counts.record_envelope(
                "collector.dlq", envelope, topic or self._topic
            )
        dlq_payload = json.dumps(
            {"error": error, "original": envelope}, ensure_ascii=False
        ).encode("utf-8")
        try:
            await self._loop.run_in_executor(
                self._executor,
                lambda: self._producer.produce(
                    self._dlq_topic,
                    value=dlq_payload,
                    on_delivery=self._on_delivery,
                ),
            )
        except KafkaException as exc:
            log.error("dlq_publish_error", exc=str(exc))
            raise

    def _commit_pending_counts(self) -> None:
        if self._counts is None:
            self._pending_published.clear()
            return
        for envelope, topic in self._pending_published:
            self._counts.record_envelope("collector.published", envelope, topic)
        self._pending_published.clear()

    def _on_delivery(self, err, msg) -> None:
        if err:
            self._delivery_errors.append(str(err))
            log.error(
                "kafka_delivery_error",
                error=str(err),
                topic=msg.topic() if msg else None,
            )
        else:
            log.debug(
                "kafka_delivery_ok",
                topic=msg.topic(),
                partition=msg.partition(),
                offset=msg.offset(),
            )
