"""Map raw jetstream envelopes to counter dimensions (mirrors processing interaction routing)."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone

POST_URI = re.compile(r"at://did:[^/]+/app\.bsky\.feed\.post/[^/?#]+$")
TRACKED_COLLECTIONS = frozenset({"app.bsky.feed.post", "app.bsky.feed.like", "app.bsky.feed.repost"})


@dataclass(frozen=True, slots=True)
class CountKey:
    bucket: str
    kafka_topic: str
    collection: str
    operation: str
    metric: str
    interaction_type: str


def _parse_instant(value: str | None) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if instant.tzinfo is None:
        raise ValueError("Source timestamps must include a timezone")
    return instant.astimezone(timezone.utc)


def _record_dict(payload: dict) -> dict | None:
    record = payload.get("record")
    if record is None:
        return None
    if isinstance(record, str):
        try:
            parsed = json.loads(record)
        except json.JSONDecodeError:
            return None
        return parsed if isinstance(parsed, dict) else None
    return record if isinstance(record, dict) else None


def bucket_for_envelope(envelope: dict, payload: dict, record: dict | None) -> str:
    """Minute-truncated UTC bucket aligned with normalized ingest_time and MV check_counter."""
    ingest = envelope.get("ingest")
    instant = _parse_instant(ingest.get("ingest_time")) if isinstance(ingest, dict) else None
    if instant is None:
        record = record or {}
        instant = _parse_instant(record.get("createdAt")) or _parse_instant(payload.get("time"))
    if instant is None:
        instant = datetime.now(timezone.utc)
    truncated = instant.replace(second=0, microsecond=0)
    return truncated.strftime("%Y-%m-%d %H:%M:%S")


def extract_relations(collection: str, record: dict) -> list[tuple[str, str]]:
    relations: list[tuple[str, str]] = []
    if collection in {"app.bsky.feed.like", "app.bsky.feed.repost"}:
        relations.append((collection.rsplit(".", 1)[1], (record.get("subject") or {}).get("uri")))
    elif collection == "app.bsky.feed.post":
        relations.append(("reply", ((record.get("reply") or {}).get("parent") or {}).get("uri")))
        embed = record.get("embed") or {}
        if embed.get("$type") == "app.bsky.embed.recordWithMedia":
            embed = embed.get("record") or {}
        if embed.get("$type") == "app.bsky.embed.record":
            relations.append(("quote", (embed.get("record") or {}).get("uri")))
    return [
        (kind, uri)
        for kind, uri in relations
        if isinstance(kind, str) and isinstance(uri, str) and POST_URI.fullmatch(uri)
    ]


def classify_envelope(envelope: dict, kafka_topic: str) -> list[CountKey]:
    """Return counter keys for one Kafka message value (empty list if not tracked)."""
    payload = envelope.get("message", {}).get("payload", {})
    if not isinstance(payload, dict):
        bucket = datetime.now(timezone.utc).replace(second=0, microsecond=0).strftime("%Y-%m-%d %H:%M:%S")
        return [CountKey(bucket, kafka_topic, "", "", "malformed", "")]

    collection = str(payload.get("collection") or "")
    if collection not in TRACKED_COLLECTIONS:
        return []

    operation = str(payload.get("operation") or "")
    record = _record_dict(payload)
    bucket = bucket_for_envelope(envelope, payload, record)
    keys = [CountKey(bucket, kafka_topic, collection, operation, "record", "")]
    if operation != "create" or record is None:
        return keys
    for interaction_type, _uri in extract_relations(collection, record):
        keys.append(
            CountKey(bucket, kafka_topic, collection, operation, "interaction", interaction_type)
        )
    return keys


def classify_kafka_value(value: bytes, kafka_topic: str) -> list[CountKey]:
    try:
        envelope = json.loads(value.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        bucket = datetime.now(timezone.utc).replace(second=0, microsecond=0).strftime("%Y-%m-%d %H:%M:%S")
        return [CountKey(bucket, kafka_topic, "", "", "malformed", "")]
    if not isinstance(envelope, dict):
        bucket = datetime.now(timezone.utc).replace(second=0, microsecond=0).strftime("%Y-%m-%d %H:%M:%S")
        return [CountKey(bucket, kafka_topic, "", "", "malformed", "")]
    return classify_envelope(envelope, kafka_topic)