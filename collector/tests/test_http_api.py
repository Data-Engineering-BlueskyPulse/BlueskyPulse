"""
Tests for http_api.py retry and error-handling logic using respx.
"""
from __future__ import annotations

import pytest
import httpx
import respx

from bluesky_collector.jetstream.http_api import (
    JetstreamHttpClient,
    JetstreamAuthError,
    JetstreamNotFoundError,
    JetstreamRateLimited,
    JetstreamServerError,
)
from bluesky_collector.jetstream.ratelimit import ByteTokenBucket


BASE = "https://jetstream.us-west.bsky.network"


@pytest.fixture
def bucket():
    """A large bucket that never throttles in tests."""
    return ByteTokenBucket(burst_bytes=1e12, refill_bytes_s=1e12)


@pytest.fixture
async def client(bucket):
    async with JetstreamHttpClient(BASE, api_key="test-key", bucket=bucket) as c:
        yield c


# ── planSnapshot ─────────────────────────────────────────────────────────────

@respx.mock
@pytest.mark.asyncio
async def test_plan_snapshot_success(client):
    respx.post(f"{BASE}/xrpc/network.bsky.jetstream.planSnapshot").mock(
        return_value=httpx.Response(200, json={"plannedThroughSeq": 100, "sealedTipSeq": 100, "segments": [], "stats": {}})
    )
    result = await client.plan_snapshot(collections=["app.bsky.feed.post"])
    assert result["sealedTipSeq"] == 100


@respx.mock
@pytest.mark.asyncio
async def test_plan_snapshot_401_raises_auth_error(client):
    respx.post(f"{BASE}/xrpc/network.bsky.jetstream.planSnapshot").mock(
        return_value=httpx.Response(401, json={"error": "invalid bearer credential"})
    )
    with pytest.raises(JetstreamAuthError):
        await client.plan_snapshot()


@respx.mock
@pytest.mark.asyncio
async def test_plan_snapshot_429_raises_rate_limited(client):
    respx.post(f"{BASE}/xrpc/network.bsky.jetstream.planSnapshot").mock(
        return_value=httpx.Response(
            429, json={"error": "byte limit exceeded"},
            headers={"Retry-After": "5"}
        )
    )
    with pytest.raises(JetstreamRateLimited) as exc_info:
        await client.plan_snapshot()
    assert exc_info.value.retry_after == 5.0


# ── getBlock ──────────────────────────────────────────────────────────────────

@respx.mock
@pytest.mark.asyncio
async def test_get_block_success(client):
    payload = b"\x28\xb5\x2f\xfd\x00"  # fake zstd magic
    respx.get(f"{BASE}/xrpc/network.bsky.jetstream.getBlock").mock(
        return_value=httpx.Response(200, content=payload)
    )
    result = await client.get_block("seg_0000000000.jss", 0)
    assert result == payload


@respx.mock
@pytest.mark.asyncio
async def test_get_block_404_raises_not_found(client):
    respx.get(f"{BASE}/xrpc/network.bsky.jetstream.getBlock").mock(
        return_value=httpx.Response(404, json={"error": "SegmentNotFound"})
    )
    with pytest.raises(JetstreamNotFoundError):
        await client.get_block("seg_gone.jss", 0)


@respx.mock
@pytest.mark.asyncio
async def test_get_block_5xx_retries_then_raises(bucket):
    """5xx should retry up to max_attempts then raise JetstreamServerError."""
    async with JetstreamHttpClient(
        BASE, api_key="key", bucket=bucket, max_attempts=3
    ) as client:
        respx.get(f"{BASE}/xrpc/network.bsky.jetstream.getBlock").mock(
            return_value=httpx.Response(503, text="service unavailable")
        )
        with pytest.raises(JetstreamServerError):
            await client.get_block("seg.jss", 0)


# ── token bucket ─────────────────────────────────────────────────────────────

def test_bucket_no_wait_when_full():
    b = ByteTokenBucket(burst_bytes=1000, refill_bytes_s=100)
    assert b.wait_seconds(500) == 0.0


def test_bucket_wait_when_empty():
    b = ByteTokenBucket(burst_bytes=100, refill_bytes_s=100)
    b.consume(100)
    wait = b.wait_seconds(50)
    assert wait > 0


def test_bucket_update_from_headers():
    b = ByteTokenBucket()
    b.update_from_headers({
        "headwind-quota-burst-bytes": "500000000",
        "headwind-quota-refill-bytes": "1000000",
    })
    assert b.burst_bytes == 500_000_000
    assert b.refill_bytes_s == 1_000_000
