"""Quiet sources must flush and observe pause without another incoming event."""
import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from bluesky_collector.jobs.realtime import RealtimeRunner
from .test_scheduler import _make_cfg


@pytest.mark.asyncio
async def test_single_event_flushes_while_source_remains_open():
    delivered = asyncio.Event()
    source_closed = asyncio.Event()
    rows = []
    repo, producer = AsyncMock(), AsyncMock()

    async def publish(batch, topic=None):
        rows.extend(batch)
        delivered.set()

    producer.publish_batch_and_flush.side_effect = publish
    event = {"$type": "message", "payload": {
        "$type": "network.bsky.jetstream.subscribeEvents#commit", "seq": 123,
        "did": "did:plc:test", "time": "2026-01-01T00:00:00Z",
        "operation": "create", "collection": "app.bsky.feed.post", "rkey": "post1",
        "record": {"text": "one quiet post"},
    }}

    async def source():
        try:
            yield event
            await asyncio.Future()
        finally:
            source_closed.set()

    runner = RealtimeRunner({"id": 7, "params": {}}, repo, producer, _make_cfg(), "worker")
    with patch("bluesky_collector.jobs.realtime.JetstreamWsClient.__aiter__", return_value=source()), \
         patch("bluesky_collector.jobs.realtime.FLUSH_INTERVAL", 0.02, create=True):
        task = asyncio.create_task(runner.run())
        try:
            await asyncio.wait_for(delivered.wait(), timeout=0.5)
            assert not task.done()
            assert [row["message"]["payload"]["seq"] for row in rows] == [123]
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        assert source_closed.is_set()


@pytest.mark.asyncio
async def test_pause_is_observed_without_source_events():
    repo = AsyncMock()
    repo.get_desired_state.return_value = "paused"

    async def source():
        await asyncio.Future()
        yield

    runner = RealtimeRunner({"id": 7, "params": {}}, repo, AsyncMock(), _make_cfg(), "worker")
    with patch("bluesky_collector.jobs.realtime.JetstreamWsClient.__aiter__", return_value=source()), \
         patch("bluesky_collector.jobs.realtime.FLUSH_INTERVAL", 0.01, create=True), \
         patch("bluesky_collector.jobs.realtime.HEARTBEAT_INTERVAL", 0.0):
        await asyncio.wait_for(runner.run(), timeout=0.5)
    assert any(c.kwargs.get("status") == "paused" for c in repo.update_job_status.call_args_list)
