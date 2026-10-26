"""
Build Kafka message envelopes matching contracts/schemas/raw_jetstream_event.schema.json.

Key  = payload.did  (keeps each DID's events in-order within a partition)
Headers = {"mode": ..., "kind": ..., "collection": ...}
Value = JSON bytes of the envelope dict
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace(
        "+00:00", "Z"
    )


def build_backfill_envelope(
    *,
    v2_message: dict,
    host: str,
    interface: str,
    job_id: int | None = None,
    task_id: int | None = None,
    segment: str | None = None,
    segment_checksum: str | None = None,
    block_index: int | None = None,
) -> dict:
    """Build a raw_jetstream_event envelope for a backfill row."""
    return {
        "schema_version": 1,
        "ingest": {
            "source": "jetstream",
            "mode": "backfill",
            "interface": interface,
            "host": host,
            "ingest_time": _now_iso(),
            "job_id": job_id,
            "task_id": task_id,
            "segment": segment,
            "segment_checksum": segment_checksum,
            "block_index": block_index,
        },
        "message": v2_message,
    }


def build_realtime_envelope(
    *,
    v2_message: dict,
    host: str,
    job_id: int | None = None,
) -> dict:
    """Build a raw_jetstream_event envelope for a realtime event."""
    return {
        "schema_version": 1,
        "ingest": {
            "source": "jetstream",
            "mode": "realtime",
            "interface": "network.bsky.jetstream.subscribeEvents",
            "host": host,
            "ingest_time": _now_iso(),
            "job_id": job_id,
            "task_id": None,
            "segment": None,
            "segment_checksum": None,
            "block_index": None,
        },
        "message": v2_message,
    }


def envelope_to_kafka_message(envelope: dict) -> tuple[bytes, bytes, list[tuple[str, bytes]]]:
    """
    Convert envelope to (key_bytes, value_bytes, headers).

    Returns
    -------
    key     : bytes  – payload.did encoded as UTF-8
    value   : bytes  – JSON envelope
    headers : list[(name, bytes)]  – mode, kind, collection
    """
    payload = envelope["message"].get("payload", {})
    key = (payload.get("did") or "").encode("utf-8")
    value = json.dumps(envelope, ensure_ascii=False).encode("utf-8")

    ptype: str = payload.get("$type", "")
    # Derive wire kind from $type suffix
    if ptype.endswith("#commit"):
        kind = "commit"
    elif ptype.endswith("#identity"):
        kind = "identity"
    elif ptype.endswith("#account"):
        kind = "account"
    elif ptype.endswith("#sync"):
        kind = "sync"
    else:
        kind = "unknown"

    headers = [
        ("mode", envelope["ingest"]["mode"].encode()),
        ("kind", kind.encode()),
        ("collection", (payload.get("collection") or "").encode()),
    ]
    return key, value, headers
