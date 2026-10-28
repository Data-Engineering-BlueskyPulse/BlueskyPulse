"""
Scheduler pause/resume / desired_state tests (no live Postgres required).
Uses mock repositories to verify the state-machine logic.
"""
from __future__ import annotations

import asyncio
import pytest
from unittest.mock import AsyncMock, MagicMock, patch


# ── helper stubs ─────────────────────────────────────────────────────────────

def _make_repo(job_rows: list[dict], desired_sequence: list[str] | None = None):
    """
    Return a mock JobRepository that:
    - claim_job() yields job rows one by one, then None
    - get_desired_state() cycles through desired_sequence
    """
    repo = AsyncMock()
    job_iter = iter(job_rows + [None] * 10)
    repo.claim_job.side_effect = lambda *a, **kw: next(job_iter)
    desired_iter = iter(desired_sequence or ["running"] * 100)
    repo.get_desired_state.side_effect = lambda jid: next(desired_iter)
    return repo


def _make_cfg(
    concurrency=2,
    poll_interval=0.0,
    lease_seconds=60,
):
    cfg = MagicMock()
    cfg.worker_concurrency = concurrency
    cfg.worker_poll_interval = poll_interval
    cfg.worker_lease_seconds = lease_seconds
    cfg.jetstream_host = "jetstream.us-west.bsky.network"
    cfg.jetstream_api_key = ""
    cfg.kafka_topic_live = "bsky.raw.jetstream.live"
    cfg.kafka_topic_backfill = "bsky.raw.jetstream.backfill"
    cfg.kafka_topic_dlq = "bsky.raw.jetstream.dlq"
    cfg.kafka_bootstrap = "localhost:9092"
    return cfg


# ── tests ────────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_scheduler_claims_and_dispatches():
    """Scheduler should claim a job and start a runner task."""
    from bluesky_collector.jobs.scheduler import Scheduler

    job = {"id": 1, "job_type": "backfill", "params": {}, "status": "pending",
           "cursor_seq": None, "max_attempts": 8, "sealed_tip_seq": None,
           "planned_through_seq": None}
    cfg = _make_cfg()
    repo = _make_repo([job])

    dispatched_jobs = []

    class FakeRunner:
        def __init__(self, job, repo, producer, cfg, worker_id):
            dispatched_jobs.append(job["id"])
        async def run(self):
            pass  # instant completion

    sched = Scheduler(
        dsn="unused", worker_types=["backfill"], concurrency=2, cfg=cfg
    )
    sched._dsn = "unused"

    # Mock the internal _make_runner to return FakeRunner
    sched._make_runner = lambda job, repo, producer: FakeRunner(
        job, repo, producer, cfg, sched._worker_id
    )

    # Patch Postgres and Kafka
    with patch.object(sched, "_dsn", "unused"):
        mock_producer = AsyncMock()
        mock_producer.close = AsyncMock()

        # Inject mocked repo & producer directly into _poll_once
        await sched._poll_once(repo, mock_producer)

        # Give tasks a chance to run
        await asyncio.sleep(0.05)

    assert 1 in dispatched_jobs


@pytest.mark.asyncio
async def test_desired_state_pause_stops_runner():
    """RealtimeRunner should stop when desired_state=paused."""
    from bluesky_collector.jobs.realtime import RealtimeRunner

    job = {
        "id": 42,
        "job_type": "realtime",
        "params": {"host": "wss://jetstream.test", "topic": "test-topic"},
        "cursor_seq": None,
        "max_attempts": 8,
        "status": "running",
    }
    cfg = _make_cfg()
    repo = AsyncMock()
    repo.get_desired_state.return_value = "paused"
    repo.update_job_status = AsyncMock()
    repo.heartbeat_job = AsyncMock()
    repo.create_job = AsyncMock(return_value=99)

    producer = AsyncMock()
    producer.publish_batch_and_flush = AsyncMock()

    runner = RealtimeRunner(
        job=job, repo=repo, producer=producer, cfg=cfg, worker_id="test-worker"
    )

    # Inject a fake WebSocket client that yields one event then pauses
    events_sent = [
        {"$type": "message", "payload": {"$type": "network.bsky.jetstream.subscribeEvents#commit",
                                          "seq": 100, "did": "did:plc:test", "time": "2026-01-01T00:00:00Z"}}
    ]

    async def fake_iter():
        for evt in events_sent:
            yield evt
        await asyncio.sleep(0)  # allow desired_state check to fire

    with patch(
        "bluesky_collector.jobs.realtime.JetstreamWsClient.__aiter__",
        return_value=fake_iter().__aiter__()
    ):
        # Override HEARTBEAT_INTERVAL so check fires immediately
        with patch("bluesky_collector.jobs.realtime.HEARTBEAT_INTERVAL", 0.0):
            with patch("bluesky_collector.jobs.realtime.BATCH_SIZE", 1):
                await asyncio.wait_for(runner.run(), timeout=2.0)

    # update_job_status called with paused
    calls = [str(c) for c in repo.update_job_status.call_args_list]
    assert any("paused" in c for c in calls)


@pytest.mark.asyncio
async def test_realtime_operations_filter_skips_but_advances_cursor():
    """Skipped commits are not published, but the saved cursor still moves past them."""
    from bluesky_collector.jobs.realtime import RealtimeRunner

    job = {
        "id": 7,
        "job_type": "realtime",
        "params": {
            "host": "wss://jetstream.test",
            "topic": "test-topic",
            "operations": ["delete"],
        },
        "cursor_seq": None,
        "max_attempts": 8,
        "status": "running",
    }
    cfg = _make_cfg()
    repo = AsyncMock()
    repo.get_desired_state.return_value = "running"

    published: list[dict] = []
    producer = AsyncMock()

    async def capture(batch, topic=None):
        published.extend(batch)

    producer.publish_batch_and_flush.side_effect = capture

    def commit(seq: int, op: str) -> dict:
        return {
            "$type": "message",
            "payload": {
                "$type": "network.bsky.jetstream.subscribeEvents#commit",
                "seq": seq,
                "did": "did:plc:test",
                "time": "2026-01-01T00:00:00Z",
                "operation": op,
                "collection": "app.bsky.feed.like",
                "rkey": f"k{seq}",
            },
        }

    events = [commit(1, "create"), commit(2, "delete"), commit(3, "create")]

    async def fake_iter():
        for evt in events:
            yield evt

    runner = RealtimeRunner(
        job=job, repo=repo, producer=producer, cfg=cfg, worker_id="test-worker"
    )

    with patch(
        "bluesky_collector.jobs.realtime.JetstreamWsClient.__aiter__",
        return_value=fake_iter().__aiter__(),
    ):
        await asyncio.wait_for(runner.run(), timeout=2.0)

    published_seqs = [e["message"]["payload"]["seq"] for e in published]
    assert published_seqs == [2]

    saved_cursors = [
        c.kwargs.get("cursor_seq") for c in repo.update_job_status.call_args_list
    ]
    # Last seen seq (3) is saved even though event 3 was skipped.
    assert saved_cursors[-1] == 3
