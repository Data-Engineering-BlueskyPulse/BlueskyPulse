"""
RealtimeRunner — drives the subscribeEvents WebSocket → Kafka flow.

Lifecycle
---------
1. Determine resume cursor:
   a. Use job.cursor_seq (last durable checkpoint) if present.
   b. Fall back to job.params["cursor"] (initial user-specified cursor).
   c. Fall back to live tip (no cursor = Jetstream sends from tip).
2. Open JetstreamWsClient; iterate over events.
3. Build realtime envelopes and publish to Kafka in micro-batches.
4. Checkpoint cursor_seq to Postgres every CHECKPOINT_INTERVAL messages
   (after flush).
5. Check desired_state every HEARTBEAT_INTERVAL seconds; pause/cancel if
   requested.
6. On CursorTooOldEvent: auto-create a backfill job to fill the gap and
   continue live from the floor.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

import structlog

from bluesky_collector.config import Settings
from bluesky_collector.jetstream.ws import CursorTooOldEvent, JetstreamWsClient
from bluesky_collector.jobs.repository import JobRepository
from bluesky_collector.kafka.envelope import build_realtime_envelope
from bluesky_collector.kafka.producer import KafkaPublisher

log = structlog.get_logger(__name__)

CHECKPOINT_INTERVAL = 100   # checkpoint every N published events
HEARTBEAT_INTERVAL = 30.0   # seconds between desired_state checks
BATCH_SIZE = 50             # max events to batch before flushing to Kafka


class RealtimeRunner:
    """
    Runs a single realtime job indefinitely (until stopped or cancelled).
    """

    def __init__(
        self,
        job: dict,
        repo: JobRepository,
        producer: KafkaPublisher,
        cfg: Settings,
        worker_id: str,
    ) -> None:
        self._job = job
        self._repo = repo
        self._producer = producer
        self._cfg = cfg
        self._worker_id = worker_id
        self._stop = False
        self._params: dict = job.get("params") or {}
        self._host: str = self._params.get("host") or cfg.jetstream_host
        self._topic: str = self._params.get("topic") or cfg.kafka_topic_live

    def stop(self) -> None:
        self._stop = True

    async def run(self) -> None:
        job_id = self._job["id"]
        log.info("realtime_start", job_id=job_id, host=self._host)

        # Determine initial cursor
        cursor_seq: int | None = (
            self._job.get("cursor_seq")
            or self._params.get("cursor")
            or None
        )

        ws = JetstreamWsClient(
            self._host,
            collections=self._params.get("collections"),
            dids=self._params.get("dids"),
            kinds=self._params.get("kinds"),
            cursor_seq=cursor_seq,
            zstd=self._params.get("zstd", False),
        )

        published = 0
        last_checkpoint_seq: int | None = cursor_seq
        batch: list[dict] = []
        last_heartbeat_check = asyncio.get_event_loop().time()

        try:
            async for event in ws:
                if self._stop:
                    break

                # Handle CursorTooOld
                if isinstance(event, CursorTooOldEvent):
                    await self._handle_cursor_too_old(event, job_id)
                    continue

                envelope = build_realtime_envelope(
                    v2_message=event,
                    host=self._host,
                    job_id=job_id,
                )
                batch.append(envelope)

                if len(batch) >= BATCH_SIZE:
                    await self._producer.publish_batch_and_flush(batch, topic=self._topic)
                    published += len(batch)
                    seq = _envelope_seq(batch[-1])
                    batch = []

                    if seq and published % CHECKPOINT_INTERVAL == 0:
                        await self._repo.update_job_status(
                            job_id, status="running", cursor_seq=seq
                        )
                        last_checkpoint_seq = seq
                        ws.update_cursor(seq)

                # Periodic desired_state check
                now = asyncio.get_event_loop().time()
                if now - last_heartbeat_check >= HEARTBEAT_INTERVAL:
                    last_heartbeat_check = now
                    desired = await self._repo.get_desired_state(job_id)
                    if desired in ("paused", "cancelled"):
                        # Flush remaining batch and checkpoint
                        if batch:
                            await self._producer.publish_batch_and_flush(
                                batch, topic=self._topic
                            )
                            batch = []
                        await self._repo.update_job_status(
                            job_id,
                            status=desired,
                            cursor_seq=last_checkpoint_seq,
                        )
                        ws.stop()
                        return
                    await self._repo.heartbeat_job(
                        job_id, self._worker_id, self._cfg.worker_lease_seconds
                    )

        except asyncio.CancelledError:
            pass
        finally:
            # Flush anything left in the batch
            if batch:
                try:
                    await self._producer.publish_batch_and_flush(batch, topic=self._topic)
                    last_seq = _envelope_seq(batch[-1])
                    if last_seq:
                        await self._repo.update_job_status(
                            job_id, status="running", cursor_seq=last_seq
                        )
                except Exception as exc:
                    log.error("realtime_final_flush_error", exc=str(exc))

        log.info("realtime_stopped", job_id=job_id, published=published)

    async def _handle_cursor_too_old(
        self, event: CursorTooOldEvent, job_id: int
    ) -> None:
        """
        When the cursor is too old (outside the 36-hour lookback window),
        create a gap backfill job to recover the missing events,
        then continue live from the live tip.
        """
        log.warning(
            "realtime_cursor_too_old",
            job_id=job_id,
            cursor_seq=event.cursor_seq,
            message=event.message,
        )
        await self._repo.log_event(
            job_id,
            "cursor_too_old",
            {
                "cursor_seq": event.cursor_seq,
                "message": event.message,
                "action": "auto_backfill_created",
            },
        )
        # Create a gap backfill job
        gap_params = {
            "host": self._host,
            "topic": self._cfg.kafka_topic_backfill,
            "after_seq": event.cursor_seq,
            "collections": self._params.get("collections"),
            "dids": self._params.get("dids"),
            "kinds": self._params.get("kinds"),
        }
        gap_id = await self._repo.create_job(
            name=f"gap-fill-job-{job_id}-seq-{event.cursor_seq}",
            job_type="backfill",
            params=gap_params,
        )
        log.info(
            "realtime_gap_backfill_created",
            job_id=job_id,
            gap_job_id=gap_id,
        )


def _envelope_seq(envelope: dict) -> int | None:
    try:
        return envelope["message"]["payload"]["seq"]
    except (KeyError, TypeError):
        return None
