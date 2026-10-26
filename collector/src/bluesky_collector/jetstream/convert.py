"""
Convert a raw segment-row dict (from jss.py) into the Jetstream v2 wire JSON
shape produced by subscribeEvents.

v2 wire shape reference:
  https://github.com/bluesky-social/jetstream/blob/main/lexicons/network/bsky/jetstream/subscribeEvents.json

The output is a dict matching:

  {
    "$type": "message",
    "payload": {
      "$type": "network.bsky.jetstream.subscribeEvents#<kind>",
      "seq":        <int>,
      "did":        "<did>",
      "time":       "<RFC-3339>",
      "witnessedAt": "<RFC-3339>",
      "operation":  "create|update|delete",   # commit only
      "collection": "<nsid>",                 # commit only
      "rkey":       "<rkey>",                 # commit only
      "rev":        "<rev>",                  # commit only; omit on delete
      "cid":        "<cidv1>",                # commit materialisation only
      "record":     { ... },                  # commit create/update only
      "identity":   { ... },                  # identity kind
      "account":    { ... },                  # account kind
      "sync":       { ... },                  # sync kind
    }
  }
"""
from __future__ import annotations

import datetime
from typing import Any

from bluesky_collector.jetstream.jss import (
    KIND_ACCOUNT,
    KIND_CREATE,
    KIND_CREATE_RESYNC,
    KIND_DELETE,
    KIND_IDENTITY,
    KIND_SYNC,
    KIND_UPDATE,
    cbor_decode,
    compute_dag_cbor_cid,
)

_EPOCH = datetime.datetime(1970, 1, 1, tzinfo=datetime.timezone.utc)


def _us_to_rfc3339(us: int) -> str:
    """Convert unix microseconds → RFC 3339 with microsecond precision."""
    dt = _EPOCH + datetime.timedelta(microseconds=us)
    return dt.isoformat(timespec="microseconds").replace("+00:00", "Z")


def _decode_cbor_safe(raw: bytes) -> Any:
    try:
        return cbor_decode(raw)
    except Exception as exc:
        return {"$cbor_decode_error": str(exc)}


def row_to_v2_message(row: dict) -> dict:
    """
    Convert a raw row dict from jss.decode_block_frame() to the v2 wire dict.
    Returns a dict with "$type":"message" at the top level.
    """
    k = row["kind_int"]
    payload_raw: bytes = row.get("payload_raw") or b""

    time_str = _us_to_rfc3339(row["time_us"])
    witnessed_str = _us_to_rfc3339(row["witnessed_at_us"])

    if k in (KIND_CREATE, KIND_UPDATE, KIND_DELETE, KIND_CREATE_RESYNC):
        return _build_commit(row, payload_raw, time_str, witnessed_str)
    if k == KIND_IDENTITY:
        return _build_identity(row, payload_raw, time_str, witnessed_str)
    if k == KIND_ACCOUNT:
        return _build_account(row, payload_raw, time_str, witnessed_str)
    if k == KIND_SYNC:
        return _build_sync(row, payload_raw, time_str, witnessed_str)

    # Fallback for unknown kinds
    return {
        "$type": "message",
        "payload": {
            "$type": "network.bsky.jetstream.subscribeEvents#unknown",
            "seq": row["seq"],
            "did": row["did"],
            "time": time_str,
            "witnessedAt": witnessed_str,
            "kindInt": k,
        },
    }


def _build_commit(
    row: dict, payload_raw: bytes, time_str: str, witnessed_str: str
) -> dict:
    k = row["kind_int"]
    is_delete = k == KIND_DELETE
    operation = row["kind"]  # "create", "update", or "delete"

    p: dict[str, Any] = {
        "$type": "network.bsky.jetstream.subscribeEvents#commit",
        "seq": row["seq"],
        "did": row["did"],
        "time": time_str,
        "witnessedAt": witnessed_str,
        "operation": operation,
        "collection": row["collection"],
        "rkey": row["rkey"],
    }

    if row.get("rev") and not is_delete:
        p["rev"] = row["rev"]

    if not is_delete and payload_raw:
        cid = compute_dag_cbor_cid(payload_raw)
        if cid:
            p["cid"] = cid
        record = _decode_cbor_safe(payload_raw)
        p["record"] = record

    return {"$type": "message", "payload": p}


def _build_identity(
    row: dict, payload_raw: bytes, time_str: str, witnessed_str: str
) -> dict:
    """
    Identity payload CBOR follows com.atproto.sync.subscribeRepos#identity:
      { "did": ..., "handle": ..., "time": ... }
    """
    identity: dict[str, Any] = {"did": row["did"]}
    if payload_raw:
        decoded = _decode_cbor_safe(payload_raw)
        if isinstance(decoded, dict):
            if "handle" in decoded:
                identity["handle"] = decoded["handle"]
            if "time" in decoded:
                identity["time"] = decoded["time"]

    return {
        "$type": "message",
        "payload": {
            "$type": "network.bsky.jetstream.subscribeEvents#identity",
            "seq": row["seq"],
            "did": row["did"],
            "time": time_str,
            "witnessedAt": witnessed_str,
            "identity": identity,
        },
    }


def _build_account(
    row: dict, payload_raw: bytes, time_str: str, witnessed_str: str
) -> dict:
    """
    Account payload CBOR follows com.atproto.sync.subscribeRepos#account:
      { "did": ..., "active": bool, "status": str, "time": ... }
    """
    account: dict[str, Any] = {"did": row["did"], "active": True}
    if payload_raw:
        decoded = _decode_cbor_safe(payload_raw)
        if isinstance(decoded, dict):
            if "active" in decoded:
                account["active"] = bool(decoded["active"])
            if "status" in decoded:
                account["status"] = decoded["status"]
            if "time" in decoded:
                account["time"] = decoded["time"]

    return {
        "$type": "message",
        "payload": {
            "$type": "network.bsky.jetstream.subscribeEvents#account",
            "seq": row["seq"],
            "did": row["did"],
            "time": time_str,
            "witnessedAt": witnessed_str,
            "account": account,
        },
    }


def _build_sync(
    row: dict, payload_raw: bytes, time_str: str, witnessed_str: str
) -> dict:
    """
    Sync payload CBOR follows com.atproto.sync.subscribeRepos#sync.
    We keep the raw decoded form.
    """
    sync: dict[str, Any] = {"did": row["did"]}
    if payload_raw:
        decoded = _decode_cbor_safe(payload_raw)
        if isinstance(decoded, dict):
            sync.update(decoded)

    return {
        "$type": "message",
        "payload": {
            "$type": "network.bsky.jetstream.subscribeEvents#sync",
            "seq": row["seq"],
            "did": row["did"],
            "time": time_str,
            "witnessedAt": witnessed_str,
            "sync": sync,
        },
    }
