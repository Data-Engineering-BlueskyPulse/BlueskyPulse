"""
Pure-Python decoder for Jetstream v2 segment files (.jss) and raw block frames.

Format reference: https://github.com/bluesky-social/jetstream  docs/README.md §3
Go implementation: segment/block.go, segment/header.go, segment/event.go

Block columnar layout (decompressed, little-endian)
---------------------------------------------------
  4 bytes:  n_events (uint32)
  n × 8:    seq[]         uint64
  n × 8:    witnessed_at[]  int64  (unix microseconds)
  n × 8:    indexed_at[]    int64  (unix microseconds; 0 = use witnessed_at)
  n × 1:    kind[]          uint8  (1=create 2=update 3=delete 4=identity 5=account 6=sync 7=create_resync)
  n × 1:    collection_len[]  uint8
  n × 2:    did_len[]         uint16
  n × 1:    rkey_len[]        uint8
  n × 1:    rev_len[]         uint8
  n × 4:    payload_len[]     uint32
  blob: all collections concatenated
  blob: all DIDs concatenated
  blob: all rkeys concatenated
  blob: all revs concatenated
  blob: all payloads (raw DAG-CBOR) concatenated

Header layout (256 bytes, little-endian)
-----------------------------------------
  [0:4]   magic = b"jss0"
  [4:12]  checksum uint64 (xxh3; 0 = active/unsealed)
  [12:14] version uint16
  [14:18] block_count uint32
  [18:22] event_count uint32
  [22:26] unique_did_count uint32
  [26:34] min_seq uint64
  [34:42] max_seq uint64
  [42:50] min_witnessed_at int64
  [50:58] max_witnessed_at int64
  [58:66] footer_offset uint64
  [66:74] did_bloom_offset uint64
  [74:82] block_did_bloom_offset uint64
  [82:90] collection_index_offset uint64
  [90:98] block_index_offset uint64
  [98:256] reserved (zeros)
"""
from __future__ import annotations

import base64
import struct
from pathlib import Path
from typing import Any, Iterator

import zstandard

# ── constants ────────────────────────────────────────────────────────────────

MAGIC = b"jss0"
HEADER_SIZE = 256
CURRENT_VERSION = 1

# Kind constants from segment/event.go
KIND_CREATE = 1
KIND_UPDATE = 2
KIND_DELETE = 3
KIND_IDENTITY = 4
KIND_ACCOUNT = 5
KIND_SYNC = 6
KIND_CREATE_RESYNC = 7  # Sync 1.1 resync replacement → rendered as create

_KIND_NAMES: dict[int, str] = {
    KIND_CREATE: "create",
    KIND_UPDATE: "update",
    KIND_DELETE: "delete",
    KIND_IDENTITY: "identity",
    KIND_ACCOUNT: "account",
    KIND_SYNC: "sync",
    KIND_CREATE_RESYNC: "create",  # presented identically to create on the wire
}

ZSTD_MAGIC = b"\x28\xb5\x2f\xfd"

_DECOMP = zstandard.ZstdDecompressor()


# ── CBOR decoder ─────────────────────────────────────────────────────────────
# Minimal DAG-CBOR subset (same as read.py but with tag-42 CID handling).

def _cid_from_bytes(raw: bytes) -> str:
    """Convert tag-42 CID bytes (with 0x00 multibase prefix) to CIDv1 string."""
    if raw and raw[0] == 0x00:
        raw = raw[1:]
    # base32 lower without padding, prefixed with 'b' (CIDv1 multibase)
    return "b" + base64.b32encode(raw).decode().lower().rstrip("=")


def _cbor_decode(buf: bytes, p: int) -> tuple[Any, int]:
    ib = buf[p]
    mt, ai = ib >> 5, ib & 0x1F
    p += 1
    if ai < 24:
        n = ai
    elif ai == 24:
        n = buf[p]; p += 1
    elif ai == 25:
        (n,) = struct.unpack_from(">H", buf, p); p += 2
    elif ai == 26:
        (n,) = struct.unpack_from(">I", buf, p); p += 4
    elif ai == 27:
        (n,) = struct.unpack_from(">Q", buf, p); p += 8
    else:
        raise ValueError(f"Unsupported CBOR additional info {ai} at offset {p-1}")

    if mt == 0:
        return n, p
    if mt == 1:
        return -1 - n, p
    if mt == 2:
        return {"$bytes": base64.b64encode(buf[p : p + n]).decode()}, p + n
    if mt == 3:
        return buf[p : p + n].decode("utf-8", errors="replace"), p + n
    if mt == 4:
        out: list = []
        for _ in range(n):
            v, p = _cbor_decode(buf, p)
            out.append(v)
        return out, p
    if mt == 5:
        d: dict = {}
        for _ in range(n):
            k, p = _cbor_decode(buf, p)
            v, p = _cbor_decode(buf, p)
            d[k] = v
        return d, p
    if mt == 6:
        v, p = _cbor_decode(buf, p)
        if n == 42 and isinstance(v, dict) and "$bytes" in v:
            raw = base64.b64decode(v["$bytes"])
            return {"$link": _cid_from_bytes(raw)}, p
        return v, p
    if mt == 7:
        if ai == 20:
            return False, p
        if ai == 21:
            return True, p
        if ai == 22:
            return None, p
        if ai == 27:
            return struct.unpack(">d", struct.pack(">Q", n))[0], p
    raise ValueError(f"Unsupported CBOR major type {mt}/{ai} at offset {p-1}")


def cbor_decode(buf: bytes) -> Any:
    if not buf:
        return None
    val, pos = _cbor_decode(buf, 0)
    if pos != len(buf):
        raise ValueError(
            f"CBOR trailing bytes: decoded {pos} of {len(buf)}"
        )
    return val


# ── CID computation ───────────────────────────────────────────────────────────

def compute_dag_cbor_cid(payload: bytes) -> str | None:
    """
    Compute CIDv1 dag-cbor sha2-256 for a raw DAG-CBOR payload.
    Returns None if payload is empty (delete rows).

    CIDv1 multihash bytes:
      version: varint(1)     = 0x01
      codec:   varint(0x71)  = dag-cbor
      multihash:
        fn:     varint(0x12) = sha2-256
        digest_len: varint(32) = 0x20
        digest: sha256(payload)
    All encoded together in raw bytes then base32-lower without padding.
    """
    if not payload:
        return None
    import hashlib
    digest = hashlib.sha256(payload).digest()
    cid_bytes = bytes([0x01, 0x71, 0x12, 0x20]) + digest
    return "b" + base64.b32encode(cid_bytes).decode().lower().rstrip("=")


# ── Header ────────────────────────────────────────────────────────────────────

_HEADER_FMT = "<4sQHIIIQQqqQQQQQ"  # 98 bytes
_HEADER_STRUCT = struct.Struct(_HEADER_FMT)
assert _HEADER_STRUCT.size == 98  # noqa: S101


def _parse_header(data: bytes) -> dict:
    if len(data) < HEADER_SIZE:
        raise ValueError(
            f"Data too short ({len(data)} bytes) to be a .jss file"
        )
    (
        magic,
        checksum,
        version,
        block_count,
        event_count,
        unique_dids,
        min_seq,
        max_seq,
        min_witnessed_at,
        max_witnessed_at,
        footer_offset,
        _did_bloom,
        _blk_bloom,
        _coll_idx,
        block_index_offset,
    ) = _HEADER_STRUCT.unpack_from(data, 0)

    if magic != MAGIC:
        raise ValueError(f"Bad magic: {magic!r}, expected {MAGIC!r}")
    if version != CURRENT_VERSION:
        raise ValueError(
            f"Unsupported header version {version}; only version {CURRENT_VERSION} is supported"
        )

    sealed = checksum != 0
    return {
        "sealed": sealed,
        "checksum": f"{checksum:016x}",
        "version": version,
        "block_count": block_count,
        "event_count": event_count,
        "unique_did_count": unique_dids,
        "min_seq": min_seq,
        "max_seq": max_seq,
        "min_witnessed_at": min_witnessed_at,
        "max_witnessed_at": max_witnessed_at,
        "footer_offset": footer_offset,
        "block_index_offset": block_index_offset,
    }


# ── Block frame decoder ───────────────────────────────────────────────────────

def decode_block_frame(frame: bytes) -> list[dict]:
    """
    Decompress and decode a single zstd block frame into a list of raw event dicts.
    frame = exactly the bytes returned by getBlock (no 8-byte length prefix).
    """
    body = _DECOMP.decompressobj().decompress(frame)
    return _decode_block_body(body)


def _decode_block_body(body: bytes) -> list[dict]:
    if len(body) < 4:
        raise ValueError("Block body too short")

    (n,) = struct.unpack_from("<I", body, 0)
    p = 4

    if n == 0:
        return []

    def _read(size: int) -> bytes:
        nonlocal p
        chunk = body[p : p + size]
        if len(chunk) != size:
            raise ValueError(
                f"Truncated block: need {size} bytes at offset {p}, got {len(chunk)}"
            )
        p += size
        return chunk

    # Fixed-width columns
    seqs = struct.unpack_from(f"<{n}Q", _read(n * 8), 0)
    witnessed_ats = struct.unpack_from(f"<{n}q", _read(n * 8), 0)
    indexed_ats = struct.unpack_from(f"<{n}q", _read(n * 8), 0)
    kinds = _read(n)
    coll_lens = _read(n)
    did_lens = struct.unpack_from(f"<{n}H", _read(n * 2), 0)
    rkey_lens = _read(n)
    rev_lens = _read(n)
    payload_lens = struct.unpack_from(f"<{n}I", _read(n * 4), 0)

    # Variable-length blobs
    coll_blob = _read(sum(coll_lens))
    did_blob = _read(sum(did_lens))
    rkey_blob = _read(sum(rkey_lens))
    rev_blob = _read(sum(rev_lens))
    payload_blob = _read(sum(payload_lens))

    if p != len(body):
        raise ValueError(
            f"Block body has {len(body) - p} unexpected trailing bytes"
        )

    events: list[dict] = []
    c_off = d_off = r_off = v_off = e_off = 0

    for i in range(n):
        cl = coll_lens[i]
        dl = did_lens[i]
        kl = rkey_lens[i]
        vl = rev_lens[i]
        pl = payload_lens[i]
        k = kinds[i]

        collection = coll_blob[c_off : c_off + cl].decode("utf-8", errors="replace")
        did = did_blob[d_off : d_off + dl].decode("utf-8", errors="replace")
        rkey = rkey_blob[r_off : r_off + kl].decode("utf-8", errors="replace")
        rev = rev_blob[v_off : v_off + vl].decode("utf-8", errors="replace")
        payload_raw = payload_blob[e_off : e_off + pl] if pl else b""

        c_off += cl
        d_off += dl
        r_off += kl
        v_off += vl
        e_off += pl

        # Display timestamp: prefer indexed_at if non-zero, else witnessed_at
        time_us = indexed_ats[i] if indexed_ats[i] != 0 else witnessed_ats[i]

        events.append(
            {
                "seq": seqs[i],
                "witnessed_at_us": witnessed_ats[i],
                "time_us": time_us,
                "kind_int": k,
                "kind": _KIND_NAMES.get(k, f"unknown({k})"),
                "is_create_resync": k == KIND_CREATE_RESYNC,
                "did": did,
                "collection": collection,
                "rkey": rkey,
                "rev": rev,
                "payload_raw": payload_raw,  # raw bytes; convert.py will decode
            }
        )

    return events


# ── Segment file reader ───────────────────────────────────────────────────────

class JssReader:
    """
    Read a .jss segment file or a raw block frame (result of getBlock).
    Call iter_events() to iterate over decoded event dicts.
    """

    def __init__(self, path: Path) -> None:
        self._path = path
        self._data = path.read_bytes()
        self._is_raw_block = self._data[:4] == ZSTD_MAGIC

    def header(self) -> dict:
        if self._is_raw_block:
            return {"type": "raw_block_frame"}
        return _parse_header(self._data)

    def iter_blocks(self) -> Iterator[tuple[int, bytes]]:
        """
        Yield (block_index, raw_zstd_frame) for each block.
        For a raw block frame file, yields a single (0, data).
        """
        if self._is_raw_block:
            yield 0, self._data
            return

        hdr = _parse_header(self._data)
        end = (
            hdr["footer_offset"]
            if hdr["sealed"] and hdr["footer_offset"] > HEADER_SIZE
            else len(self._data)
        )
        p = HEADER_SIZE
        idx = 0
        while p + 8 <= end:
            (frame_len,) = struct.unpack_from("<Q", self._data, p)
            p += 8
            if frame_len == 0 or p + frame_len > len(self._data):
                break
            yield idx, self._data[p : p + frame_len]
            p += frame_len
            idx += 1

    def iter_events(self) -> Iterator[dict]:
        for _idx, frame in self.iter_blocks():
            yield from decode_block_frame(frame)
