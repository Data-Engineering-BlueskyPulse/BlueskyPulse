"""
Byte-quota rate limiter for Jetstream replay HTTP endpoints.

Jetstream meters usage by bytes downloaded (compressed, as sent on the wire),
not by request count.  Response headers:
  headwind-quota-burst-bytes: 1000000000   (1 GB burst)
  headwind-quota-refill-bytes: 2000000     (2 MB/s refill)

On exhaustion the server returns HTTP 429 with:
  body: {"error": "byte limit exceeded"}
  header: Retry-After: <seconds>

Design
------
• Client-side token bucket: try to spend `n` bytes before sending the request.
  If the bucket is empty, sleep until it refills.
• 429 response: sleep Retry-After seconds, persist blocked_until to Postgres so
  every worker on this machine backs off together.
• The bucket is process-local (in-memory); Postgres state is shared across processes.
"""
from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone


@dataclass
class ByteTokenBucket:
    """
    A token bucket measured in bytes.

    burst_bytes      – maximum stored tokens (seeded from headwind-quota-burst-bytes).
    refill_bytes_s   – tokens added per second (seeded from headwind-quota-refill-bytes).
    """

    burst_bytes: float = 1_000_000_000  # 1 GB
    refill_bytes_s: float = 2_000_000   # 2 MB/s
    _tokens: float = field(init=False)
    _last_refill: float = field(init=False)

    def __post_init__(self) -> None:
        self._tokens = self.burst_bytes
        self._last_refill = time.monotonic()

    def _refill(self) -> None:
        now = time.monotonic()
        elapsed = now - self._last_refill
        self._tokens = min(
            self.burst_bytes,
            self._tokens + elapsed * self.refill_bytes_s,
        )
        self._last_refill = now

    def wait_seconds(self, n: int) -> float:
        """Return how many seconds to wait before n bytes can be consumed."""
        self._refill()
        if self._tokens >= n:
            return 0.0
        deficit = n - self._tokens
        return deficit / self.refill_bytes_s

    async def acquire(self, n: int) -> None:
        """Sleep until n bytes are available, then consume them."""
        while True:
            wait = self.wait_seconds(n)
            if wait <= 0:
                break
            await asyncio.sleep(min(wait, 5.0))  # poll at most every 5s
        self._refill()
        self._tokens = max(0.0, self._tokens - n)

    def consume(self, n: int) -> None:
        """Consume n bytes without sleeping (call after a successful response)."""
        self._refill()
        self._tokens = max(0.0, self._tokens - n)

    def update_from_headers(self, headers: dict[str, str]) -> None:
        """Refresh bucket parameters from headwind quota response headers."""
        if burst := headers.get("headwind-quota-burst-bytes"):
            self.burst_bytes = float(burst)
        if refill := headers.get("headwind-quota-refill-bytes"):
            self.refill_bytes_s = float(refill)
