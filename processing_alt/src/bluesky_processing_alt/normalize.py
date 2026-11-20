"""Record-at-a-time adaptation of the shared Bluesky transformations."""

import json

from bluesky_processing.hashtags import filter_hashtags
from bluesky_processing.interactions import extract_relations, post_metadata, utc_timestamp
from bluesky_processing.normalize import normalize_post_content
from bluesky_processing.topics import match_topics
from bluesky_processing.watchlists import match_watchlists

POST_COLLECTION = "app.bsky.feed.post"
ACTIVITY_COLLECTIONS = {POST_COLLECTION, "app.bsky.feed.like", "app.bsky.feed.repost"}


def timestamp(value: str | None) -> str | None:
    return utc_timestamp(value) if value is not None else None


def normalize_event(raw_json: str | None, topic_rules: list) -> tuple[dict | None, dict | None, list[dict]]:
    envelope = json.loads(raw_json) if raw_json is not None else {}
    payload = ((envelope.get("message") or {}).get("payload") or {})
    collection = payload.get("collection")
    if collection not in ACTIVITY_COLLECTIONS:
        return None, None, []

    record = payload.get("record")
    record_json = json.dumps(record, ensure_ascii=False)
    author = payload.get("did")
    rkey = payload.get("rkey")
    uri = f"at://{author}/{collection}/{rkey}" if author is not None and rkey is not None else None
    event_time = timestamp(record.get("createdAt") if record is not None else None)
    ingest_time = timestamp((envelope.get("ingest") or {}).get("ingest_time"))
    operation = payload.get("operation")
    activity = {"operation": operation, "event_time": event_time, "ingest_time": ingest_time}
    interactions = [
        {**activity, "source_record_uri": uri, "actor_did": author,
         "interaction_type": kind, "subject_uri": target}
        for kind, target in extract_relations(collection, record_json)
    ]
    if collection != POST_COLLECTION:
        return None, None, interactions

    canonical = post_metadata(uri, author, record, topic_rules) if uri is not None else None
    if canonical is None:
        text, match, lang, tags = normalize_post_content(record_json)
        content = {"text_raw": text, "text_match": match, "lang": lang, "hashtags": tags,
                   "topic_ids": match_topics(match, tags, topic_rules)}
    else:
        content = {name: canonical[name] for name in ("text_raw", "text_match", "lang", "hashtags", "topic_ids")}
    post = {**activity, **content, "record_uri": uri, "author_did": author, "post_created_at": event_time}
    return post, canonical, interactions


def apply_post_rules(post: dict, canonical: dict | None, labels, watchlist_rules) -> tuple[dict, dict | None]:
    if canonical is not None:
        for name in ("text_raw", "text_match", "lang", "hashtags", "topic_ids"):
            post[name] = canonical[name]
    post["hashtags"] = filter_hashtags(post["hashtags"], labels)
    matches = [
        {"watchlist_id": watchlist_id, "matched_keywords": keywords}
        for watchlist_id, keywords in match_watchlists(post["text_match"], watchlist_rules)
    ]
    check = {name: post[name] for name in ("record_uri", "operation", "event_time", "ingest_time")}
    return post, {**check, "matches": matches} if matches else None
