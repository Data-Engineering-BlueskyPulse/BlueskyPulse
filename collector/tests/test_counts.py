"""Unit tests for pipeline count accumulation and ClickHouse writer."""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from bluesky_collector.counts import ClickHouseCountWriter, CountAccumulator
from bluesky_collector.kafka.envelope import build_realtime_envelope


def _envelope() -> dict:
    return build_realtime_envelope(
        v2_message={
            "$type": "message",
            "payload": {
                "$type": "network.bsky.jetstream.subscribeEvents#commit",
                "seq": 1,
                "did": "did:plc:test",
                "time": "2026-01-01T00:00:00Z",
                "operation": "create",
                "collection": "app.bsky.feed.post",
                "rkey": "abc",
            },
        },
        host="jetstream.test",
        job_id=7,
    )


@pytest.mark.asyncio
async def test_accumulator_emits_grouped_rows():
    cfg = MagicMock(
        clickhouse_url="",
        clickhouse_database="bluesky",
        clickhouse_user="bluesky",
        clickhouse_password=MagicMock(get_secret_value=lambda: "bluesky"),
        clickhouse_timeout_seconds=5.0,
    )
    writer = ClickHouseCountWriter(cfg)
    acc = CountAccumulator("collector", "host:1", 3600, writer)
    env = _envelope()
    acc.record_envelope("collector.published", env, "bsky.raw.jetstream.live")
    with patch.object(writer, "insert_rows", new_callable=AsyncMock) as insert:
        await acc.emit()
    assert insert.await_count == 1
    rows = insert.await_args.args[0]
    assert len(rows) == 1
    assert rows[0]["stage"] == "collector.published"
    assert rows[0]["count"] == 1
    assert rows[0]["collection"] == "app.bsky.feed.post"
    assert rows[0]["source_key"].startswith("7:host:1:")


@pytest.mark.asyncio
async def test_writer_disabled_when_url_empty():
    cfg = MagicMock(
        clickhouse_url="",
        clickhouse_database="bluesky",
        clickhouse_user="bluesky",
        clickhouse_password=MagicMock(get_secret_value=lambda: ""),
        clickhouse_timeout_seconds=5.0,
    )
    writer = ClickHouseCountWriter(cfg)
    assert writer.enabled is False
    await writer.insert_rows([{"service": "collector", "stage": "collector.published", "count": 1}])
