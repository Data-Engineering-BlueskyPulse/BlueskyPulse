"""
Scheduler — claims jobs from Postgres and dispatches runners.

Design
------
• Single asyncio event loop per worker process.
• `concurrency` semaphore limits how many jobs run simultaneously.
• Claims via SELECT ... FOR UPDATE SKIP LOCKED + lease (heartbeat every 15s).
• Checks desired_state (pause/cancel) and LISTEN/NOTIFY for fast response.
• Each job type maps to a runner class:
    backfill  → BackfillRunner
    realtime  → RealtimeRunner
"""
from __future__ import annotations

import asyncio
import os
import socket
from datetime import datetime, timezone

import structlog

from bluesky_collector.config import Settings
from bluesky_collector.counts import ClickHouseCountWriter, CountAccumulator
from bluesky_collector.jobs.repository import JobRepository
from bluesky_collector.kafka.producer import KafkaPublisher

log = structlog.get_logger(__name__)

_HEARTBEAT_INTERVAL = 15.0   # seconds
_NOTIFY_CHANNEL = "collector_job_change"


def _make_worker_id() -> str:
    return f"{socket.gethostname()}:{os.getpid()}"


class Scheduler:
    """
    Worker process scheduler.

    Parameters
    ----------
    dsn          : PostgreSQL DSN.
    worker_types : Which job types to process (e.g. ["backfill", "realtime"]).
    concurrency  : Max concurrent jobs.
    cfg          : Application settings.
    """

    def __init__(
        self,
        dsn: str,
        worker_types: list[str],
        concurrency: int,
        cfg: Settings,
    ) -> None:
        self._dsn = dsn
        self._worker_types = worker_types
        self._concurrency = concurrency
        self._cfg = cfg
        self._worker_id = _make_worker_id()
        self._sem = asyncio.Semaphore(concurrency)
        self._active_runners: dict[int, asyncio.Task] = {}

    async def run(self) -> None:
        """Main loop — runs until interrupted (SIGINT/SIGTERM)."""
        repo = await JobRepository.connect(self._dsn)
        count_writer = ClickHouseCountWriter(self._cfg)
        counts = CountAccumulator(
            "collector",
            self._worker_id,
            self._cfg.counts_flush_seconds,
            count_writer,
        )
        producer = KafkaPublisher(
            bootstrap=self._cfg.kafka_bootstrap,
            topic=self._cfg.kafka_topic_live,
            dlq_topic=self._cfg.kafka_topic_dlq,
            counts=counts,
        )

        await repo.upsert_worker(self._worker_id, self._worker_types)
        log.info(
            "scheduler_start",
            worker_id=self._worker_id,
            types=self._worker_types,
            concurrency=self._concurrency,
        )

        heartbeat_task = asyncio.create_task(
            self._heartbeat_loop(repo), name="heartbeat"
        )

        try:
            while True:
                await self._poll_once(repo, producer)
                await asyncio.sleep(self._cfg.worker_poll_interval)
        except asyncio.CancelledError:
            log.info("scheduler_shutdown")
        finally:
            heartbeat_task.cancel()
            await asyncio.gather(heartbeat_task, return_exceptions=True)
            # Stop all active runners
            for task in self._active_runners.values():
                task.cancel()
            if self._active_runners:
                await asyncio.gather(
                    *self._active_runners.values(), return_exceptions=True
                )
            await counts.emit()
            await producer.close()
            await repo.close()

    async def _poll_once(
        self, repo: JobRepository, producer: KafkaPublisher
    ) -> None:
        """Try to claim one job per available concurrency slot."""
        while True:
            if self._sem._value == 0:
                break  # all slots busy

            job = await repo.claim_job(
                self._worker_id,
                self._worker_types,
                self._cfg.worker_lease_seconds,
            )
            if not job:
                break

            job_id = job["id"]
            if job_id in self._active_runners:
                # Already running (race condition from reconnect); skip
                continue

            log.info(
                "job_claimed",
                job_id=job_id,
                job_type=job["job_type"],
                worker_id=self._worker_id,
            )

            task = asyncio.create_task(
                self._run_job(job, repo, producer),
                name=f"job-{job_id}",
            )
            self._active_runners[job_id] = task
            task.add_done_callback(
                lambda t, jid=job_id: self._active_runners.pop(jid, None)
            )

    async def _run_job(
        self, job: dict, repo: JobRepository, producer: KafkaPublisher
    ) -> None:
        job_id = job["id"]
        async with self._sem:
            try:
                runner = self._make_runner(job, repo, producer)
                await runner.run()
            except asyncio.CancelledError:
                log.info("job_cancelled", job_id=job_id)
                await repo.update_job_status(job_id, status="cancelled")
                raise
            except Exception as exc:
                log.error("job_unhandled_error", job_id=job_id, exc=str(exc))
                await repo.update_job_status(
                    job_id, status="failed", last_error=str(exc)
                )

    def _make_runner(self, job: dict, repo: JobRepository, producer: KafkaPublisher):
        job_type = job["job_type"]
        if job_type == "backfill":
            from bluesky_collector.jobs.backfill import BackfillRunner
            return BackfillRunner(
                job=job,
                repo=repo,
                producer=producer,
                cfg=self._cfg,
                worker_id=self._worker_id,
            )
        if job_type == "realtime":
            from bluesky_collector.jobs.realtime import RealtimeRunner
            return RealtimeRunner(
                job=job,
                repo=repo,
                producer=producer,
                cfg=self._cfg,
                worker_id=self._worker_id,
            )
        raise ValueError(f"Unknown job type: {job_type}")

    async def _heartbeat_loop(self, repo: JobRepository) -> None:
        """Periodically update worker heartbeat and active job leases."""
        while True:
            await asyncio.sleep(_HEARTBEAT_INTERVAL)
            try:
                await repo.heartbeat_worker(self._worker_id)
                for job_id in list(self._active_runners):
                    await repo.heartbeat_job(
                        job_id,
                        self._worker_id,
                        self._cfg.worker_lease_seconds,
                    )
            except Exception as exc:
                log.warning("heartbeat_error", exc=str(exc))
