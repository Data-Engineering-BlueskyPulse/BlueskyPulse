"""
BackfillRunner — drives the planSnapshot → getSegment/getBlock → Kafka flow.

Flow
----
1. Plan: POST planSnapshot (pin sealedTipSeq, page until plannedThroughSeq >= tip)
   → insert tasks (one per segment or one per block-range).
2. Persist planned_through_seq after each page.
3. (If job.params["segments"] is set, skip planning and use listSegments instead.)
4. Process: for each pending task:
   a. Claim task.
   b. Download segment or block with Range-resume, checking for 429 / compaction.
   c. Decode all block frames in the downloaded bytes.
   d. Apply exact filter (collections, dids, kinds, operations, seq window).
   e. Convert each matching row to v2 wire message + backfill envelope.
   f. Publish batch to Kafka and flush.
   g. Complete task; update last_published_seq.
5. When all tasks done, mark job completed.
"""
from __future__ import annotations

import asyncio
import io
import struct
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncIterator

import structlog

from bluesky_collector.config import Settings
from bluesky_collector.jetstream.convert import row_to_v2_message
from bluesky_collector.jetstream.filters import EventFilter, filter_from_params
from bluesky_collector.jetstream.http_api import (
    JetstreamAuthError,
    JetstreamHttpClient,
    JetstreamNotFoundError,
    JetstreamRateLimited,
    JetstreamServerError,
)
from bluesky_collector.jetstream.jss import decode_block_frame, _parse_header, HEADER_SIZE
from bluesky_collector.jetstream.ratelimit import ByteTokenBucket
from bluesky_collector.jobs.repository import JobRepository
from bluesky_collector.kafka.envelope import build_backfill_envelope
from bluesky_collector.kafka.producer import KafkaPublisher

log = structlog.get_logger(__name__)

_BLOCK_INDEX_ENTRY_SIZE = 12  # 8 bytes offset + 4 bytes compressed size


class BackfillRunner:
    """
    Runs a single backfill job to completion (or until stopped).

    Parameters
    ----------
    job      : Job row from Postgres (dict from JobRepository.get_job).
    repo     : Open JobRepository.
    producer : Open KafkaPublisher.
    cfg      : Application settings.
    worker_id: Worker identity string for lease tracking.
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
        self._topic: str = self._params.get("topic") or cfg.kafka_topic_backfill
        self._filter = filter_from_params(self._params)
        self._bucket = ByteTokenBucket()

    def stop(self) -> None:
        self._stop = True

    async def run(self) -> None:
        job_id = self._job["id"]
        log.info("backfill_start", job_id=job_id, host=self._host)

        async with JetstreamHttpClient(
            self._host,
            self._cfg.jetstream_api_key,
            bucket=self._bucket,
        ) as http:
            try:
                # Phase 1: planning (idempotent; skip if tasks already exist)
                if self._job.get("status") != "running" or not await self._repo.count_pending_tasks(job_id):
                    if self._params.get("segments"):
                        await self._plan_explicit_segments(http, job_id)
                    else:
                        await self._plan_snapshot(http, job_id)

                # Phase 2: process tasks
                await self._process_tasks(http, job_id)

            except JetstreamAuthError as exc:
                await self._repo.update_job_status(
                    job_id, status="failed", last_error=f"auth_error: {exc}"
                )
                await self._repo.log_event(job_id, "error", {"error": str(exc)})
                return
            except asyncio.CancelledError:
                raise

        # Check if all tasks done
        pending = await self._repo.count_pending_tasks(job_id)
        if pending == 0:
            await self._repo.update_job_status(job_id, status="completed")
            log.info("backfill_completed", job_id=job_id)
        else:
            log.info("backfill_suspended", job_id=job_id, pending_tasks=pending)
        if self._producer._counts is not None:
            await self._producer._counts.emit()

    # ── Planning ──────────────────────────────────────────────────────────────

    async def _plan_snapshot(
        self, http: JetstreamHttpClient, job_id: int
    ) -> None:
        after_seq: int = self._params.get("after_seq") or 0
        before_seq: int | None = self._params.get("before_seq")

        # Resume planning if interrupted
        if self._job.get("planned_through_seq"):
            after_seq = self._job["planned_through_seq"]

        sealed_tip: int | None = self._job.get("sealed_tip_seq")
        log.info("backfill_planning", job_id=job_id, after_seq=after_seq)

        while True:
            plan = await http.plan_snapshot(
                collections=self._params.get("collections"),
                dids=self._params.get("dids"),
                kinds=self._params.get("kinds"),
                after_seq=after_seq if after_seq else None,
                before_seq=before_seq,
            )

            if sealed_tip is None:
                sealed_tip = plan["sealedTipSeq"]
                await self._repo.update_job_status(
                    job_id, status="planning", sealed_tip_seq=sealed_tip
                )

            tasks = _segments_to_tasks(job_id, plan["segments"])
            if tasks:
                await self._repo.insert_tasks(tasks)

            through = plan["plannedThroughSeq"]
            await self._repo.update_job_status(
                job_id, status="planning", planned_through_seq=through
            )
            log.debug(
                "backfill_plan_page",
                job_id=job_id,
                through=through,
                tip=sealed_tip,
                segments=len(plan["segments"]),
            )

            if through >= sealed_tip:
                break
            after_seq = through

        await self._repo.update_job_status(job_id, status="running")
        log.info("backfill_planning_done", job_id=job_id)

    async def _plan_explicit_segments(
        self, http: JetstreamHttpClient, job_id: int
    ) -> None:
        """When segments= is given, skip planSnapshot and list their metadata."""
        segment_names: list[str] = self._params["segments"]
        cursor = None
        known: dict[str, dict] = {}
        while True:
            resp = await http.list_segments(limit=1000, cursor=cursor)
            for seg in resp.get("segments", []):
                if seg["name"] in segment_names:
                    known[seg["name"]] = seg
            cursor = resp.get("cursor")
            if not cursor or len(known) == len(segment_names):
                break

        tasks = []
        for name in segment_names:
            meta = known.get(name)
            if not meta:
                log.warning("explicit_segment_not_found", name=name)
                continue
            tasks.append(
                {
                    "job_id": job_id,
                    "segment_name": meta["name"],
                    "segment_index": meta["index"],
                    "checksum": meta["checksum"],
                    "mode": "segment",
                    "block_first": None,
                    "block_last": None,
                    "min_seq": meta["minSeq"],
                    "max_seq": meta["maxSeq"],
                }
            )
        if tasks:
            await self._repo.insert_tasks(tasks)
        await self._repo.update_job_status(job_id, status="running")

    # ── Processing ────────────────────────────────────────────────────────────

    async def _process_tasks(
        self, http: JetstreamHttpClient, job_id: int
    ) -> None:
        while not self._stop:
            # Check for pause/cancel
            desired = await self._repo.get_desired_state(job_id)
            if desired in ("paused", "cancelled"):
                await self._repo.update_job_status(job_id, status=desired)
                return

            task = await self._repo.claim_task(
                job_id, self._worker_id, self._cfg.worker_lease_seconds
            )
            if task is None:
                break  # All tasks consumed

            await self._process_one_task(http, task, job_id)

    async def _process_one_task(
        self,
        http: JetstreamHttpClient,
        task: dict,
        job_id: int,
    ) -> None:
        task_id = task["id"]
        seg = task["segment_name"]
        mode = task["mode"]
        log.info(
            "backfill_task_start",
            task_id=task_id,
            segment=seg,
            mode=mode,
        )

        try:
            if mode == "segment":
                await self._process_segment_task(http, task, job_id)
            else:
                await self._process_blocks_task(http, task, job_id)
        except JetstreamRateLimited as exc:
            log.warning("backfill_rate_limited", task_id=task_id, retry_after=exc.retry_after)
            await self._repo.fail_task(
                task_id,
                error=f"rate_limited:{exc.retry_after}s",
                retry_after_seconds=exc.retry_after,
                max_attempts=self._job.get("max_attempts", 8),
            )
            blocked = datetime.now(timezone.utc).timestamp() + exc.retry_after
            from datetime import timedelta
            await self._repo.set_blocked_until(
                self._host,
                self._cfg.jetstream_api_key or None,
                datetime.fromtimestamp(blocked, tz=timezone.utc),
            )
            await asyncio.sleep(exc.retry_after)
        except JetstreamNotFoundError as exc:
            # Segment was compacted; discard this task (data is gone).
            log.warning("backfill_segment_not_found", task_id=task_id, exc=str(exc))
            await self._repo.fail_task(task_id, error=f"not_found: {exc}")
        except JetstreamAuthError:
            raise  # propagate to outer run(); will fail the whole job
        except (JetstreamServerError, Exception) as exc:
            log.error("backfill_task_error", task_id=task_id, exc=str(exc))
            await self._repo.fail_task(
                task_id,
                error=str(exc),
                retry_after_seconds=30.0,
                max_attempts=self._job.get("max_attempts", 8),
            )

    async def _process_segment_task(
        self,
        http: JetstreamHttpClient,
        task: dict,
        job_id: int,
    ) -> None:
        """Download an entire segment file, decode, filter, and publish."""
        seg = task["segment_name"]
        checksum = task["checksum"]
        staging = self._cfg.staging_dir / f"{seg}.{task['id']}.part"
        staging.parent.mkdir(parents=True, exist_ok=True)

        # Resume: check existing partial file
        byte_offset = task.get("bytes_downloaded") or 0
        if staging.exists() and staging.stat().st_size != byte_offset:
            byte_offset = staging.stat().st_size
            await self._repo.update_task_bytes(task["id"], byte_offset)

        chunks: list[bytes] = [staging.read_bytes()] if staging.exists() else []

        async for chunk in http.get_segment_stream(
            seg, byte_offset=byte_offset, staging_path=staging
        ):
            chunks.append(chunk)
            byte_offset += len(chunk)
            if byte_offset % (10 * 1024 * 1024) < len(chunk):  # log every ~10 MB
                await self._repo.update_task_bytes(task["id"], byte_offset)

        data = b"".join(chunks)
        last_seq = await self._decode_and_publish_segment(data, task, job_id)

        # Clean up staging file
        try:
            staging.unlink()
        except FileNotFoundError:
            pass

        await self._repo.complete_task(task["id"], last_published_seq=last_seq)
        if self._producer._counts is not None:
            await self._producer._counts.maybe_emit()
        log.info("backfill_task_done", task_id=task["id"], segment=seg, bytes=byte_offset)

    async def _process_blocks_task(
        self,
        http: JetstreamHttpClient,
        task: dict,
        job_id: int,
    ) -> None:
        """Download block range and publish."""
        seg = task["segment_name"]
        block_first = task["block_first"]
        block_last = task["block_last"]
        last_published_seq = task.get("last_published_seq")

        for block_idx in range(block_first, block_last + 1):
            raw_frame = await http.get_block(seg, block_idx)
            envelopes, last_seq = self._decode_frame_to_envelopes(
                raw_frame,
                task,
                job_id,
                last_published_seq=last_published_seq,
                block_index=block_idx,
            )
            if envelopes:
                await self._producer.publish_batch_and_flush(
                    envelopes, topic=self._topic
                )
                last_published_seq = last_seq

        await self._repo.complete_task(task["id"], last_published_seq=last_published_seq)
        if self._producer._counts is not None:
            await self._producer._counts.maybe_emit()
        log.info("backfill_task_done", task_id=task["id"], segment=seg, mode="blocks")

    async def _decode_and_publish_segment(
        self, data: bytes, task: dict, job_id: int
    ) -> int | None:
        """Decode all blocks in a downloaded segment, filter, and publish."""
        # Determine block frames from the raw segment bytes
        seg = task["segment_name"]
        from bluesky_collector.jetstream.jss import _parse_header, HEADER_SIZE

        if len(data) < HEADER_SIZE:
            log.warning("segment_too_small", segment=seg, size=len(data))
            return None

        try:
            hdr = _parse_header(data)
        except Exception as exc:
            log.error("segment_header_error", segment=seg, exc=str(exc))
            return None

        end = (
            hdr["footer_offset"]
            if hdr["sealed"] and hdr["footer_offset"] > HEADER_SIZE
            else len(data)
        )

        p = HEADER_SIZE
        block_idx = 0
        last_published_seq: int | None = task.get("last_published_seq")
        envelopes: list[dict] = []

        while p + 8 <= end:
            (frame_len,) = struct.unpack_from("<Q", data, p)
            p += 8
            if frame_len == 0 or p + frame_len > len(data):
                break

            frame = data[p : p + frame_len]
            p += frame_len

            batch, seq = self._decode_frame_to_envelopes(
                frame,
                task,
                job_id,
                last_published_seq=last_published_seq,
                block_index=block_idx,
            )
            envelopes.extend(batch)
            if seq is not None:
                last_published_seq = seq

            block_idx += 1

            # Flush every 500 envelopes to avoid building up too much memory
            if len(envelopes) >= 500:
                await self._producer.publish_batch_and_flush(
                    envelopes, topic=self._topic
                )
                envelopes = []

        if envelopes:
            await self._producer.publish_batch_and_flush(envelopes, topic=self._topic)

        return last_published_seq

    def _decode_frame_to_envelopes(
        self,
        frame: bytes,
        task: dict,
        job_id: int,
        *,
        last_published_seq: int | None,
        block_index: int,
    ) -> tuple[list[dict], int | None]:
        """Decode one block frame → filter → build envelopes."""
        try:
            rows = decode_block_frame(frame)
        except Exception as exc:
            log.error(
                "block_decode_error",
                segment=task["segment_name"],
                block=block_index,
                exc=str(exc),
            )
            return [], last_published_seq

        envelopes: list[dict] = []
        last_seq = last_published_seq

        for row in rows:
            # Skip rows we already published (resuming)
            if last_published_seq and row["seq"] <= last_published_seq:
                continue
            if not self._filter.matches(row):
                continue
            v2 = row_to_v2_message(row)
            env = build_backfill_envelope(
                v2_message=v2,
                host=self._host,
                interface=(
                    "network.bsky.jetstream.getBlock"
                    if task["mode"] == "blocks"
                    else "network.bsky.jetstream.getSegment"
                ),
                job_id=job_id,
                task_id=task["id"],
                segment=task["segment_name"],
                segment_checksum=task["checksum"],
                block_index=block_index,
            )
            envelopes.append(env)
            last_seq = row["seq"]

        return envelopes, last_seq


# ── helpers ───────────────────────────────────────────────────────────────────

def _segments_to_tasks(job_id: int, segments: list[dict]) -> list[dict]:
    tasks: list[dict] = []
    for seg in segments:
        mode = seg.get("mode", "segment")
        if mode == "segment":
            tasks.append(
                {
                    "job_id": job_id,
                    "segment_name": seg["name"],
                    "segment_index": seg["index"],
                    "checksum": seg["checksum"],
                    "mode": "segment",
                    "block_first": None,
                    "block_last": None,
                    "min_seq": seg["minSeq"],
                    "max_seq": seg["maxSeq"],
                }
            )
        else:
            # blocks mode: one task per block range
            for br in seg.get("blocks", []):
                tasks.append(
                    {
                        "job_id": job_id,
                        "segment_name": seg["name"],
                        "segment_index": seg["index"],
                        "checksum": seg["checksum"],
                        "mode": "blocks",
                        "block_first": br["first"],
                        "block_last": br["last"],
                        "min_seq": seg["minSeq"],
                        "max_seq": seg["maxSeq"],
                    }
                )
    return tasks
