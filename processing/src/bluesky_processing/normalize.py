"""Parse the trusted collector envelope and normalize post content."""

import json
import re
import unicodedata
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from pyspark.sql import DataFrame


def normalize_post_content(record_json: str) -> tuple[str | None, str | None, str, list[str]]:
    record = json.loads(record_json)
    text = record.get("text")
    text_match = unicodedata.normalize("NFC", text.lower()) if text is not None else None
    langs = record.get("langs") or []
    first_lang = langs[0] if langs else None
    lang = (
        first_lang.split("-")[0].lower()
        if isinstance(first_lang, str) and re.fullmatch(r"[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*", first_lang)
        else "unknown"
    )
    tags = list(record.get("tags") or [])
    for facet in record.get("facets") or []:
        for feature in facet.get("features") or []:
            if feature.get("$type") == "app.bsky.richtext.facet#tag":
                tags.append(feature["tag"])
    hashtags = sorted({unicodedata.normalize("NFC", tag.lower()) for tag in tags if tag})
    return text, text_match, lang, hashtags


def parse_envelopes(bronze: "DataFrame") -> "DataFrame":
    """Keep every collector event; collection routing belongs to each output."""
    from pyspark.sql import functions as F

    schema = """
        schema_version INT,
        ingest STRUCT<source:STRING, mode:STRING, ingest_time:STRING, job_id:BIGINT>,
        message STRUCT<payload:STRUCT<seq:BIGINT, did:STRING, collection:STRING,
            rkey:STRING, operation:STRING, time:STRING, witnessedAt:STRING>>
    """
    parsed = bronze.withColumn("_envelope", F.from_json("raw_json", schema, {"mode": "FAILFAST"}))
    payload = F.col("_envelope.message.payload")
    record_json = F.get_json_object("raw_json", "$.message.payload.record")
    return parsed.select(
        *[F.col(name) for name in bronze.columns],
        F.col("_envelope.schema_version").alias("schema_version"),
        F.col("_envelope.ingest.source").alias("source"),
        F.col("_envelope.ingest.mode").alias("ingest_mode"),
        F.col("_envelope.ingest.job_id").alias("job_id"),
        F.to_timestamp("_envelope.ingest.ingest_time").alias("collector_ingest_time"),
        payload["seq"].alias("source_seq"),
        payload["did"].alias("did"),
        payload["collection"].alias("collection"),
        payload["rkey"].alias("rkey"),
        payload["operation"].alias("operation"),
        F.to_timestamp(payload["time"]).alias("source_time"),
        F.to_timestamp(payload["witnessedAt"]).alias("source_witnessed_at"),
        record_json.alias("record_json"),
        F.to_timestamp(F.get_json_object(record_json, "$.createdAt")).alias("event_time"),
    )


def to_post_changes(events: "DataFrame") -> "DataFrame":
    from pyspark.sql import functions as F

    content = F.udf(
        normalize_post_content,
        "text_raw STRING, text_match STRING, lang STRING, hashtags ARRAY<STRING>",
        useArrow=False,
    )
    # This routes post/like/repost to their own outputs; it does not re-filter create.
    posts = events.where(F.col("collection") == "app.bsky.feed.post").withColumn(
        "_content", content("record_json")
    )
    return posts.select(
        F.concat(F.lit("at://"), F.col("did"), F.lit("/"), F.col("collection"), F.lit("/"), F.col("rkey")).alias("record_uri"),
        "operation",
        F.col("did").alias("author_did"),
        "event_time",
        F.col("event_time").alias("post_created_at"),
        "_content.*",
        F.array().cast("array<string>").alias("topic_ids"),
        "source", "ingest_mode", "job_id", "source_seq", "source_time", "source_witnessed_at",
        "collector_ingest_time", "kafka_topic", "kafka_partition", "kafka_offset",
        "kafka_timestamp", "ingested_at",
        F.to_date("event_time").alias("event_date"),
    )
