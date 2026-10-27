"""
Tests for jss.py, convert.py and filters.py.
These tests use synthetic in-memory data so no real .jss files are needed.
"""
from __future__ import annotations

import struct
import zstandard

import pytest

from bluesky_collector.jetstream.jss import (
    MAGIC,
    HEADER_SIZE,
    KIND_CREATE,
    KIND_DELETE,
    KIND_UPDATE,
    KIND_IDENTITY,
    KIND_ACCOUNT,
    KIND_SYNC,
    KIND_CREATE_RESYNC,
    cbor_decode,
    compute_dag_cbor_cid,
    decode_block_frame,
    _decode_block_body,
)
from bluesky_collector.jetstream.convert import row_to_v2_message
from bluesky_collector.jetstream.filters import (
    EventFilter,
    filter_from_params,
    message_matches_operations,
)


# ── CBOR ─────────────────────────────────────────────────────────────────────

def test_cbor_integer():
    # CBOR major type 0, value 42 → 0x18 0x2a
    assert cbor_decode(bytes([0x18, 42])) == 42


def test_cbor_text():
    # "hi" = 0x62 0x68 0x69
    assert cbor_decode(bytes([0x62, ord("h"), ord("i")])) == "hi"


def test_cbor_bool_null():
    assert cbor_decode(bytes([0xF4])) is False
    assert cbor_decode(bytes([0xF5])) is True
    assert cbor_decode(bytes([0xF6])) is None


def test_cbor_map():
    # {"a": 1} = 0xA1 0x61 0x61 0x01
    assert cbor_decode(bytes([0xA1, 0x61, ord("a"), 0x01])) == {"a": 1}


# ── CID computation ───────────────────────────────────────────────────────────

def test_compute_cid_empty():
    assert compute_dag_cbor_cid(b"") is None


def test_compute_cid_non_empty():
    cid = compute_dag_cbor_cid(b"\xa0")  # empty CBOR map
    assert isinstance(cid, str)
    assert cid.startswith("b")
    assert len(cid) > 10


# ── Block body encoder (synthetic) ────────────────────────────────────────────

def _encode_block_body(events: list[dict]) -> bytes:
    """
    Minimal block body encoder for testing; mirrors block.go encodeBlockInto.
    Each event dict must have: seq, witnessed_at_us, indexed_at_us, kind_int,
    collection, did, rkey, rev, payload_raw.
    """
    n = len(events)
    buf = struct.pack("<I", n)
    buf += struct.pack(f"<{n}Q", *[e["seq"] for e in events])
    buf += struct.pack(f"<{n}q", *[e["witnessed_at_us"] for e in events])
    buf += struct.pack(f"<{n}q", *[e.get("indexed_at_us", 0) for e in events])
    buf += bytes([e["kind_int"] for e in events])
    buf += bytes([len(e["collection"].encode()) for e in events])
    buf += struct.pack(f"<{n}H", *[len(e["did"].encode()) for e in events])
    buf += bytes([len(e["rkey"].encode()) for e in events])
    buf += bytes([len(e["rev"].encode()) for e in events])
    buf += struct.pack(f"<{n}I", *[len(e["payload_raw"]) for e in events])
    buf += b"".join(e["collection"].encode() for e in events)
    buf += b"".join(e["did"].encode() for e in events)
    buf += b"".join(e["rkey"].encode() for e in events)
    buf += b"".join(e["rev"].encode() for e in events)
    buf += b"".join(e["payload_raw"] for e in events)
    return buf


def _make_frame(events: list[dict]) -> bytes:
    body = _encode_block_body(events)
    comp = zstandard.ZstdCompressor()
    return comp.compress(body)


# ── Block decoding ────────────────────────────────────────────────────────────

_SAMPLE_EVENTS = [
    {
        "seq": 1001,
        "witnessed_at_us": 1_700_000_000_000_000,
        "indexed_at_us": 0,
        "kind_int": KIND_CREATE,
        "collection": "app.bsky.feed.post",
        "did": "did:plc:abc",
        "rkey": "3abc",
        "rev": "rev1",
        "payload_raw": b"\xa0",  # empty CBOR map
    },
    {
        "seq": 1002,
        "witnessed_at_us": 1_700_000_001_000_000,
        "indexed_at_us": 0,
        "kind_int": KIND_DELETE,
        "collection": "app.bsky.feed.post",
        "did": "did:plc:abc",
        "rkey": "3abc",
        "rev": "",
        "payload_raw": b"",
    },
    {
        "seq": 1003,
        "witnessed_at_us": 1_700_000_002_000_000,
        "indexed_at_us": 0,
        "kind_int": KIND_CREATE_RESYNC,
        "collection": "app.bsky.feed.like",
        "did": "did:plc:xyz",
        "rkey": "3xyz",
        "rev": "rev2",
        "payload_raw": b"\xa0",
    },
]


def test_decode_block_frame_roundtrip():
    frame = _make_frame(_SAMPLE_EVENTS)
    rows = decode_block_frame(frame)
    assert len(rows) == 3
    assert rows[0]["seq"] == 1001
    assert rows[0]["collection"] == "app.bsky.feed.post"
    assert rows[0]["kind"] == "create"
    assert rows[1]["kind"] == "delete"
    assert rows[1]["payload_raw"] == b""
    # KIND_CREATE_RESYNC must decode as "create"
    assert rows[2]["kind"] == "create"
    assert rows[2]["is_create_resync"] is True


def test_decode_empty_block():
    frame = _make_frame([])
    rows = decode_block_frame(frame)
    assert rows == []


def test_time_us_fallback_to_witnessed_at():
    events = [dict(_SAMPLE_EVENTS[0])]
    events[0]["indexed_at_us"] = 0
    frame = _make_frame(events)
    rows = decode_block_frame(frame)
    assert rows[0]["time_us"] == rows[0]["witnessed_at_us"]


def test_time_us_uses_indexed_at():
    events = [dict(_SAMPLE_EVENTS[0])]
    events[0]["indexed_at_us"] = 9_999_999_999_999_999
    frame = _make_frame(events)
    rows = decode_block_frame(frame)
    assert rows[0]["time_us"] == 9_999_999_999_999_999


# ── Convert ───────────────────────────────────────────────────────────────────

def _make_decoded_rows() -> list[dict]:
    frame = _make_frame(_SAMPLE_EVENTS)
    return decode_block_frame(frame)


def test_convert_commit_create():
    row = _make_decoded_rows()[0]
    msg = row_to_v2_message(row)
    assert msg["$type"] == "message"
    p = msg["payload"]
    assert p["$type"] == "network.bsky.jetstream.subscribeEvents#commit"
    assert p["operation"] == "create"
    assert p["collection"] == "app.bsky.feed.post"
    assert "cid" in p
    assert "record" in p
    assert p["did"] == "did:plc:abc"


def test_convert_commit_delete():
    row = _make_decoded_rows()[1]
    msg = row_to_v2_message(row)
    p = msg["payload"]
    assert p["operation"] == "delete"
    assert "record" not in p
    assert "cid" not in p


def test_convert_create_resync_looks_like_create():
    row = _make_decoded_rows()[2]
    msg = row_to_v2_message(row)
    p = msg["payload"]
    assert p["operation"] == "create"


def test_convert_identity():
    import struct as _struct
    # Build a synthetic identity row
    events = [
        {
            "seq": 2001,
            "witnessed_at_us": 1_700_000_000_000_000,
            "indexed_at_us": 0,
            "kind_int": KIND_IDENTITY,
            "collection": "",
            "did": "did:plc:iden",
            "rkey": "",
            "rev": "",
            # CBOR: {"did": "did:plc:iden", "handle": "alice.bsky.social"}
            "payload_raw": b"",  # empty; test the empty-payload path
        }
    ]
    frame = _make_frame(events)
    rows = decode_block_frame(frame)
    msg = row_to_v2_message(rows[0])
    p = msg["payload"]
    assert p["$type"] == "network.bsky.jetstream.subscribeEvents#identity"
    assert p["identity"]["did"] == "did:plc:iden"


# ── Filters ───────────────────────────────────────────────────────────────────

def test_filter_no_filter_passes_all():
    f = EventFilter()
    rows = _make_decoded_rows()
    assert list(f.filter(rows)) == rows


def test_filter_by_collection():
    f = EventFilter(collections=["app.bsky.feed.post"])
    rows = _make_decoded_rows()
    result = list(f.filter(rows))
    # rows 0 (create post) and 1 (delete post) should pass; row 2 is like
    assert len(result) == 2
    assert all(r["collection"] == "app.bsky.feed.post" for r in result)


def test_filter_wildcard_collection():
    f = EventFilter(collections=["app.bsky.feed.*"])
    rows = _make_decoded_rows()
    result = list(f.filter(rows))
    assert len(result) == 3  # all three are feed.*


def test_filter_by_did():
    f = EventFilter(dids=["did:plc:abc"])
    rows = _make_decoded_rows()
    result = list(f.filter(rows))
    assert len(result) == 2
    assert all(r["did"] == "did:plc:abc" for r in result)


def test_filter_seq_window():
    f = EventFilter(after_seq=1001, before_seq=1002)
    rows = _make_decoded_rows()
    result = list(f.filter(rows))
    assert len(result) == 1
    assert result[0]["seq"] == 1002


def test_filter_kind_commit_only():
    # Add an identity row
    events_with_identity = list(_SAMPLE_EVENTS) + [
        {
            "seq": 1004,
            "witnessed_at_us": 1_700_000_003_000_000,
            "indexed_at_us": 0,
            "kind_int": KIND_IDENTITY,
            "collection": "",
            "did": "did:plc:iden",
            "rkey": "",
            "rev": "",
            "payload_raw": b"",
        }
    ]
    frame = _make_frame(events_with_identity)
    rows = decode_block_frame(frame)
    f = EventFilter(kinds=["commit"])
    result = list(f.filter(rows))
    assert len(result) == 3  # the 3 commit-shaped rows
    assert all(r["kind_int"] not in (KIND_IDENTITY, KIND_ACCOUNT, KIND_SYNC) for r in result)


def test_filter_from_params():
    params = {
        "collections": ["app.bsky.feed.post"],
        "dids": [],
        "kinds": ["commit", "sync"],
        "operations": ["delete"],
        "after_seq": 1000,
        "before_seq": 2000,
    }
    f = filter_from_params(params)
    assert f.collections == ["app.bsky.feed.post"]
    assert f.operations == ["delete"]
    assert f.after_seq == 1000
    assert f.before_seq == 2000


# ── Operation filter ──────────────────────────────────────────────────────────

def _rows_with_update_and_identity() -> list[dict]:
    events = list(_SAMPLE_EVENTS) + [
        {
            "seq": 1004,
            "witnessed_at_us": 1_700_000_003_000_000,
            "indexed_at_us": 0,
            "kind_int": KIND_UPDATE,
            "collection": "app.bsky.feed.post",
            "did": "did:plc:abc",
            "rkey": "3abc",
            "rev": "rev3",
            "payload_raw": b"\xa0",
        },
        {
            "seq": 1005,
            "witnessed_at_us": 1_700_000_004_000_000,
            "indexed_at_us": 0,
            "kind_int": KIND_IDENTITY,
            "collection": "",
            "did": "did:plc:iden",
            "rkey": "",
            "rev": "",
            "payload_raw": b"",
        },
    ]
    return decode_block_frame(_make_frame(events))


def test_filter_operation_delete_only():
    f = EventFilter(operations=["delete"])
    result = list(f.filter(_rows_with_update_and_identity()))
    # delete commit (1002) plus the identity event, which operations never filters
    assert [r["seq"] for r in result] == [1002, 1005]


def test_filter_operation_create_includes_resync():
    f = EventFilter(operations=["create"], kinds=["commit"])
    result = list(f.filter(_rows_with_update_and_identity()))
    # 1001 create, 1003 create-resync
    assert [r["seq"] for r in result] == [1001, 1003]


def test_filter_operation_multiple():
    f = EventFilter(operations=["update", "delete"], kinds=["commit"])
    result = list(f.filter(_rows_with_update_and_identity()))
    assert [r["seq"] for r in result] == [1002, 1004]


def test_filter_operation_empty_means_all():
    rows = _rows_with_update_and_identity()
    assert list(EventFilter(operations=[]).filter(rows)) == rows


def _live_message(type_suffix: str, operation: str | None = None) -> dict:
    payload = {
        "$type": f"network.bsky.jetstream.subscribeEvents#{type_suffix}",
        "seq": 1,
        "did": "did:plc:abc",
        "time": "2026-01-01T00:00:00Z",
    }
    if operation:
        payload["operation"] = operation
    return {"$type": "message", "payload": payload}


def test_message_matches_operations_commit():
    assert message_matches_operations(_live_message("commit", "delete"), {"delete"})
    assert not message_matches_operations(_live_message("commit", "create"), {"delete"})


def test_message_matches_operations_non_commit_passes():
    assert message_matches_operations(_live_message("sync"), {"delete"})
    assert message_matches_operations(_live_message("identity"), {"create"})


def test_message_matches_operations_empty_passes_all():
    assert message_matches_operations(_live_message("commit", "update"), set())
