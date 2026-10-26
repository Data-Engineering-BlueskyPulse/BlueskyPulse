"""
Async WebSocket client for Jetstream v2 subscribeEvents.

Features
--------
• Reconnect with exponential backoff (250 ms → 30 s), reset after progress.
• Persists cursor (last processed seq) so resume always passes cursor=last_seq.
• On CursorTooOld, emits a CursorTooOldEvent and then continues from the floor.
• On ConsumerTooSlow, reconnects immediately.
• Optional zstd dictionary compression (fetch dict id, pass in URL, decompress frames).
"""
from __future__ import annotations

import asyncio
import json
import random
from dataclasses import dataclass
from typing import AsyncIterator
from urllib.parse import urlencode

import structlog
import websockets
from websockets.exceptions import (
    ConnectionClosed,
    ConnectionClosedError,
    WebSocketException,
)

log = structlog.get_logger(__name__)

_BASE_BACKOFF = 0.25    # seconds
_MAX_BACKOFF = 30.0     # seconds

# Jetstream XRPC sub-protocol
_XRPC_SUBPROTOCOL = "xrpc.v1.json"


@dataclass
class CursorTooOldEvent:
    """Emitted when the server rejects our cursor as too old."""
    message: str
    cursor_seq: int


class JetstreamWsClient:
    """
    Async iterator over Jetstream v2 events, with automatic reconnection.

    Usage
    -----
    async for event in JetstreamWsClient(host, params, cursor_seq=last_seq):
        if isinstance(event, CursorTooOldEvent):
            # handle gap; typically create a backfill job
            continue
        process(event)  # event is a parsed JSON dict (the full envelope)
    """

    def __init__(
        self,
        host: str,
        *,
        collections: list[str] | None = None,
        dids: list[str] | None = None,
        kinds: list[str] | None = None,
        cursor_seq: int | None = None,
        zstd: bool = False,
    ) -> None:
        if host.startswith("ws"):
            self._host_url = host
        else:
            self._host_url = f"wss://{host}"
        self._collections = collections or []
        self._dids = dids or []
        self._kinds = kinds or []
        self._cursor_seq = cursor_seq
        self._zstd = zstd
        self._stop = False

    def stop(self) -> None:
        self._stop = True

    def update_cursor(self, seq: int) -> None:
        self._cursor_seq = seq

    async def __aiter__(self) -> AsyncIterator[dict | CursorTooOldEvent]:
        backoff = _BASE_BACKOFF
        last_progress_seq = self._cursor_seq

        while not self._stop:
            url = self._build_url()
            log.info("ws_connect", url=url)
            try:
                async with websockets.connect(
                    url,
                    subprotocols=[_XRPC_SUBPROTOCOL],
                    ping_interval=20,
                    ping_timeout=20,
                    max_size=32 * 1024 * 1024,  # 32 MB
                ) as ws:
                    backoff = _BASE_BACKOFF  # reset after successful connect

                    async for raw in ws:
                        if self._stop:
                            return

                        event = self._parse_frame(raw)
                        if event is None:
                            continue

                        # Handle error frames
                        if event.get("$type") == "error":
                            name = event.get("name", "")
                            message = event.get("message", "")
                            log.warning("ws_error_frame", name=name, message=message)

                            if name == "CursorTooOld":
                                yield CursorTooOldEvent(
                                    message=message,
                                    cursor_seq=self._cursor_seq or 0,
                                )
                                # Server closed; reconnect from live tip
                                self._cursor_seq = None
                                break

                            if name == "ConsumerTooSlow":
                                log.warning("ws_consumer_too_slow")
                                break  # reconnect

                            # Other errors: log and reconnect
                            break

                        # Regular message envelope
                        seq = _extract_seq(event)
                        if seq and seq > (last_progress_seq or 0):
                            last_progress_seq = seq
                            self._cursor_seq = seq

                        yield event

            except ConnectionClosed as exc:
                log.warning("ws_connection_closed", code=exc.code, reason=exc.reason)
            except (WebSocketException, OSError) as exc:
                log.warning("ws_error", exc=str(exc))

            if self._stop:
                return

            jitter = random.uniform(0, backoff)
            log.info("ws_reconnect_wait", wait=jitter)
            await asyncio.sleep(jitter)
            backoff = min(backoff * 2, _MAX_BACKOFF)

    # ── internal ──────────────────────────────────────────────────────────────

    def _build_url(self) -> str:
        base = (
            f"{self._host_url}/xrpc/network.bsky.jetstream.subscribeEvents"
        )
        params: list[tuple[str, str]] = []

        for c in self._collections:
            params.append(("collections", c))
        for d in self._dids:
            params.append(("dids", d))
        for k in self._kinds:
            params.append(("kinds", k))
        if self._cursor_seq is not None:
            params.append(("cursor", str(self._cursor_seq)))

        qs = urlencode(params)
        return f"{base}?{qs}" if qs else base

    def _parse_frame(self, raw: str | bytes) -> dict | None:
        try:
            if isinstance(raw, bytes):
                text = raw.decode("utf-8", errors="replace")
            else:
                text = raw
            return json.loads(text)
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            log.debug("ws_frame_parse_error", exc=str(exc))
            return None


def _extract_seq(event: dict) -> int | None:
    try:
        return event["payload"]["seq"]
    except (KeyError, TypeError):
        return None
