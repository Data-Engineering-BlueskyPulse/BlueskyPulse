"""Route create activities and normalize complete, canonical target metadata."""

import json
import re
from datetime import datetime, timezone

from bluesky_processing.normalize import normalize_post_content
from bluesky_processing.topics import match_topics

POST_URI = re.compile(r"at://did:[^/]+/app\.bsky\.feed\.post/[^/?#]+$")


def utc_timestamp(value: str) -> str:
    instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if instant.tzinfo is None:
        raise ValueError("Source timestamps must include a timezone")
    return instant.astimezone(timezone.utc).isoformat(timespec="microseconds")


def extract_relations(collection: str, record_json: str) -> list:
    record = json.loads(record_json)
    relations = []
    if collection in {"app.bsky.feed.like", "app.bsky.feed.repost"}:
        relations.append((collection.rsplit(".", 1)[1], (record.get("subject") or {}).get("uri")))
    elif collection == "app.bsky.feed.post":
        relations.append(("reply", ((record.get("reply") or {}).get("parent") or {}).get("uri")))
        embed = record.get("embed") or {}
        if embed.get("$type") == "app.bsky.embed.recordWithMedia":
            embed = embed.get("record") or {}
        if embed.get("$type") == "app.bsky.embed.record":
            relations.append(("quote", (embed.get("record") or {}).get("uri")))
    return [(kind, uri) for kind, uri in relations if isinstance(uri, str) and POST_URI.fullmatch(uri)]


def post_metadata(uri: str, author: str, record: dict, topic_rules: list) -> dict | None:
    if not POST_URI.fullmatch(uri) or not isinstance(author, str) or not author.startswith("did:"):
        return None
    if not isinstance(record, dict) or not isinstance(record.get("text"), str):
        return None
    try:
        created = utc_timestamp(record["createdAt"])
        text, text_match, lang, tags = normalize_post_content(json.dumps(record))
    except (ValueError, TypeError, KeyError, AttributeError):
        return None
    return {"record_uri": uri, "author_did": author, "post_created_at": created,
            "text_raw": text, "text_match": text_match, "lang": lang, "hashtags": tags,
            "topic_ids": match_topics(text_match, tags, topic_rules)}


def to_interaction_candidates(events):
    from pyspark.sql import functions as F

    relations = F.udf(extract_relations, "array<struct<interaction_type:string,subject_uri:string>>", useArrow=False)
    return events.withColumn("_relation", F.explode(relations("collection", "record_json"))).select(
        F.concat(F.lit("at://"), F.col("did"), F.lit("/"), F.col("collection"), F.lit("/"), F.col("rkey")).alias("source_record_uri"),
        "operation", F.col("did").alias("actor_did"), "_relation.interaction_type", "_relation.subject_uri",
        "event_time", F.col("collector_ingest_time").alias("ingest_time"),
        "kafka_topic", "kafka_partition", "kafka_offset",
    )
