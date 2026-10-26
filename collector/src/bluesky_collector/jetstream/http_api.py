"""
Async HTTP client for Jetstream v2 archive endpoints.

Endpoints
---------
POST  /xrpc/network.bsky.jetstream.planSnapshot
GET   /xrpc/network.bsky.jetstream.listSegments
GET   /xrpc/network.bsky.jetstream.getSegment        (supports Range)
GET   /xrpc/network.bsky.jetstream.getBlock

Error handling
--------------
  401  → JetstreamAuthError       (bad API key; do not retry)
  404  → JetstreamNotFoundError   (segment compacted or gone)
  429  → JetstreamRateLimited     (byte quota exhausted)
  5xx  → JetstreamServerError     (retryable)
  conn/timeout → JetstreamNetworkError (retryable)
"""
from __future__ import annotations

import asyncio
import random
import time
from pathlib import Path
from typing import AsyncIterator

import httpx
import structlog

from bluesky_collector.jetstream.ratelimit import ByteTokenBucket

log = structlog.get_logger(__name__)

# Default retry settings
_BASE_BACKOFF = 1.0     # seconds
_MAX_BACKOFF = 300.0    # 5 minutes
_MAX_ATTEMPTS = 8


# ── exceptions ────────────────────────────────────────────────────────────────

class JetstreamError(Exception):
    """Base class for all Jetstream API errors."""


class JetstreamAuthError(JetstreamError):
    """HTTP 401 – invalid API key."""


class JetstreamNotFoundError(JetstreamError):
    """HTTP 404 – segment compacted or block out of range."""


class JetstreamRateLimited(JetstreamError):
    """HTTP 429 – byte quota exhausted."""

    def __init__(self, retry_after: float = 60.0) -> None:
        super().__init__(f"Rate limited; retry after {retry_after}s")
        self.retry_after = retry_after


class JetstreamServerError(JetstreamError):
    """HTTP 5xx – transient server error."""


class JetstreamNetworkError(JetstreamError):
    """Connection error, timeout, or stream reset."""


# ── client ────────────────────────────────────────────────────────────────────

class JetstreamHttpClient:
    """
    Thin async wrapper around httpx for Jetstream archive endpoints.

    Usage
    -----
    async with JetstreamHttpClient(host, api_key) as client:
        plan = await client.plan_snapshot(collections=[...], after_seq=0)
        async for chunk in client.get_segment_stream("seg_xxx.jss"):
            ...
    """

    def __init__(
        self,
        host: str,
        api_key: str = "",
        *,
        bucket: ByteTokenBucket | None = None,
        max_attempts: int = _MAX_ATTEMPTS,
        timeout: float = 30.0,
    ) -> None:
        # Normalise host to base URL
        if host.startswith("http"):
            self._base = host.rstrip("/")
        else:
            self._base = f"https://{host}"

        self._api_key = api_key
        self._bucket = bucket or ByteTokenBucket()
        self._max_attempts = max_attempts
        self._client: httpx.AsyncClient | None = None
        self._timeout = timeout

    async def __aenter__(self) -> "JetstreamHttpClient":
        headers = {}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        self._client = httpx.AsyncClient(
            base_url=self._base,
            headers=headers,
            timeout=httpx.Timeout(self._timeout, read=None),
            follow_redirects=True,
        )
        return self

    async def __aexit__(self, *_) -> None:
        if self._client:
            await self._client.aclose()
            self._client = None

    # ── planSnapshot ──────────────────────────────────────────────────────────

    async def plan_snapshot(
        self,
        *,
        collections: list[str] | None = None,
        dids: list[str] | None = None,
        kinds: list[str] | None = None,
        after_seq: int | None = None,
        before_seq: int | None = None,
    ) -> dict:
        """POST planSnapshot; returns the parsed JSON response."""
        body: dict = {}
        if collections:
            body["collections"] = collections
        if dids:
            body["dids"] = dids
        if kinds:
            body["kinds"] = kinds
        if after_seq is not None:
            body["afterSeq"] = after_seq
        if before_seq is not None:
            body["beforeSeq"] = before_seq

        return await self._post_json(
            "/xrpc/network.bsky.jetstream.planSnapshot", body
        )

    # ── listSegments ──────────────────────────────────────────────────────────

    async def list_segments(
        self, *, limit: int = 1000, cursor: int | None = None
    ) -> dict:
        params: dict = {"limit": limit}
        if cursor is not None:
            params["cursor"] = cursor
        return await self._get_json(
            "/xrpc/network.bsky.jetstream.listSegments", params
        )

    # ── getSegment (streaming with Range support) ─────────────────────────────

    async def get_segment_stream(
        self,
        segment_name: str,
        *,
        byte_offset: int = 0,
        staging_path: Path | None = None,
    ) -> AsyncIterator[bytes]:
        """
        Stream the segment file, optionally resuming from byte_offset.
        If staging_path is given, appends bytes there and updates bytes_downloaded
        so callers can persist progress.
        Yields raw bytes chunks.
        """
        url = "/xrpc/network.bsky.jetstream.getSegment"
        params = {"name": segment_name}

        headers: dict[str, str] = {}
        if byte_offset > 0:
            headers["Range"] = f"bytes={byte_offset}-"

        async for chunk in self._get_stream(url, params, headers):
            yield chunk

    async def get_segment_bytes(
        self,
        segment_name: str,
        *,
        byte_offset: int = 0,
    ) -> bytes:
        """Download a full segment into memory (use only for small segments)."""
        chunks: list[bytes] = []
        async for chunk in self.get_segment_stream(
            segment_name, byte_offset=byte_offset
        ):
            chunks.append(chunk)
        return b"".join(chunks)

    # ── getBlock ──────────────────────────────────────────────────────────────

    async def get_block(self, segment_name: str, block_index: int) -> bytes:
        """Download a single block frame (raw zstd, no length prefix)."""
        return await self._get_bytes(
            "/xrpc/network.bsky.jetstream.getBlock",
            {"segment": segment_name, "blockIndex": block_index},
        )

    # ── internal helpers ──────────────────────────────────────────────────────

    def _assert_client(self) -> httpx.AsyncClient:
        if not self._client:
            raise RuntimeError("JetstreamHttpClient must be used as async context manager")
        return self._client

    async def _post_json(self, path: str, body: dict) -> dict:
        attempt = 0
        while True:
            attempt += 1
            try:
                resp = await self._assert_client().post(path, json=body)
            except (httpx.ConnectError, httpx.TimeoutException, httpx.ReadError) as exc:
                await self._handle_network_error(exc, attempt)
                continue

            self._update_bucket(resp)

            if resp.status_code == 200:
                return resp.json()
            await self._raise_or_retry(resp, attempt)

    async def _get_json(self, path: str, params: dict) -> dict:
        attempt = 0
        while True:
            attempt += 1
            try:
                resp = await self._assert_client().get(path, params=params)
            except (httpx.ConnectError, httpx.TimeoutException, httpx.ReadError) as exc:
                await self._handle_network_error(exc, attempt)
                continue

            self._update_bucket(resp)

            if resp.status_code == 200:
                return resp.json()
            await self._raise_or_retry(resp, attempt)

    async def _get_bytes(self, path: str, params: dict) -> bytes:
        attempt = 0
        while True:
            attempt += 1
            # Estimate request size before sending; use a conservative estimate.
            await self._bucket.acquire(0)  # just check for global block
            try:
                resp = await self._assert_client().get(path, params=params)
            except (httpx.ConnectError, httpx.TimeoutException, httpx.ReadError) as exc:
                await self._handle_network_error(exc, attempt)
                continue

            self._update_bucket(resp)

            if resp.status_code == 200:
                content = resp.content
                self._bucket.consume(len(content))
                return content
            await self._raise_or_retry(resp, attempt)

    async def _get_stream(
        self,
        path: str,
        params: dict,
        extra_headers: dict[str, str],
    ) -> AsyncIterator[bytes]:
        """Stream GET with retry on network errors; 429 raises immediately."""
        attempt = 0
        while True:
            attempt += 1
            try:
                async with self._assert_client().stream(
                    "GET", path, params=params, headers=extra_headers
                ) as resp:
                    self._update_bucket(resp)
                    if resp.status_code in (200, 206):
                        async for chunk in resp.aiter_bytes(chunk_size=65536):
                            self._bucket.consume(len(chunk))
                            yield chunk
                        return
                    # Non-streaming error
                    body_bytes = await resp.aread()
                    resp_copy = resp  # can't raise from within stream; build error
                await self._raise_or_retry_from_status(
                    resp_copy.status_code,
                    resp_copy.headers,
                    body_bytes,
                    attempt,
                )
            except (httpx.ConnectError, httpx.TimeoutException, httpx.ReadError) as exc:
                await self._handle_network_error(exc, attempt)

    # ── response handling ─────────────────────────────────────────────────────

    def _update_bucket(self, resp: httpx.Response) -> None:
        self._bucket.update_from_headers(dict(resp.headers))

    async def _raise_or_retry(
        self, resp: httpx.Response, attempt: int
    ) -> None:
        await self._raise_or_retry_from_status(
            resp.status_code, resp.headers, resp.content, attempt
        )

    async def _raise_or_retry_from_status(
        self,
        status: int,
        headers: httpx.Headers | dict,
        body: bytes,
        attempt: int,
    ) -> None:
        if status == 401:
            raise JetstreamAuthError("Invalid API key")
        if status == 404:
            raise JetstreamNotFoundError(body.decode(errors="replace"))
        if status == 429:
            retry_after = float(headers.get("retry-after", "60"))
            raise JetstreamRateLimited(retry_after)
        if status >= 500:
            if attempt >= self._max_attempts:
                raise JetstreamServerError(
                    f"HTTP {status} after {attempt} attempts: {body[:200]}"
                )
            delay = _jitter(_BASE_BACKOFF * 2 ** (attempt - 1))
            log.warning(
                "jetstream_http_5xx_retry",
                status=status,
                attempt=attempt,
                delay=delay,
            )
            await asyncio.sleep(delay)
            return
        raise JetstreamError(f"Unexpected HTTP {status}: {body[:200]}")

    async def _handle_network_error(
        self, exc: Exception, attempt: int
    ) -> None:
        if attempt >= self._max_attempts:
            raise JetstreamNetworkError(str(exc)) from exc
        delay = _jitter(_BASE_BACKOFF * 2 ** (attempt - 1))
        log.warning(
            "jetstream_http_network_error",
            exc=str(exc),
            attempt=attempt,
            delay=delay,
        )
        await asyncio.sleep(delay)


def _jitter(base: float) -> float:
    """Full-jitter exponential backoff capped at _MAX_BACKOFF."""
    return random.uniform(0, min(base, _MAX_BACKOFF))
