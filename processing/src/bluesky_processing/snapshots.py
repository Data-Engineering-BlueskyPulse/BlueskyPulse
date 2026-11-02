"""Freeze configuration JSON locally before a batch can write any business rows."""

import hashlib
import json
import os
from pathlib import Path
from typing import Callable
from uuid import uuid4


def fingerprint(payload: dict) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def freeze_snapshot(path: Path, capture: Callable[[], dict]) -> dict:
    if path.exists():
        saved = json.loads(path.read_text(encoding="utf-8"))
        checksum = saved.pop("fingerprint")
        if checksum != fingerprint(saved):
            raise RuntimeError("Configuration snapshot checksum mismatch")
        return saved
    payload = capture()
    path.parent.mkdir(parents=True, exist_ok=True)
    pending = path.with_suffix(f".{uuid4().hex}.tmp")
    with pending.open("x", encoding="utf-8") as stream:
        json.dump({**payload, "fingerprint": fingerprint(payload)}, stream, ensure_ascii=False)
        stream.flush()
        os.fsync(stream.fileno())
    pending.replace(path)
    return payload
