import json

from bluesky_counter.classify import classify_envelope, classify_kafka_value


def _envelope(collection: str, operation: str, record: dict | None = None) -> dict:
    payload: dict = {
        "collection": collection,
        "operation": operation,
        "did": "did:plc:actor",
        "rkey": "3jx7ctnz52q2",
        "time": "2024-06-01T12:34:56.789Z",
    }
    if record is not None:
        payload["record"] = record
    return {
        "schema_version": 1,
        "ingest": {"source": "jetstream", "mode": "realtime", "ingest_time": "2024-06-01T12:34:57Z"},
        "message": {"payload": payload},
    }


def _metrics(keys):
    return {(k.metric, k.collection, k.interaction_type) for k in keys}


def test_plain_post_record_only():
    record = {"$type": "app.bsky.feed.post", "text": "hi", "createdAt": "2024-06-01T12:34:56.789Z"}
    keys = classify_envelope(_envelope("app.bsky.feed.post", "create", record), "live")
    assert _metrics(keys) == {("record", "app.bsky.feed.post", "")}


def test_bucket_uses_collector_ingest_time_not_created_at():
    record = {"$type": "app.bsky.feed.post", "text": "hi", "createdAt": "2024-06-01T12:34:56.789Z"}
    envelope = _envelope("app.bsky.feed.post", "create", record)
    envelope["ingest"]["ingest_time"] = "2024-06-01T15:40:22.123456Z"
    keys = classify_envelope(envelope, "live")
    assert keys[0].bucket == "2024-06-01 15:40:00"


def test_post_reply_and_quote():
    record = {
        "$type": "app.bsky.feed.post",
        "text": "reply",
        "createdAt": "2024-06-01T12:34:56.789Z",
        "reply": {
            "parent": {"uri": "at://did:plc:parent/app.bsky.feed.post/aaa"},
            "root": {"uri": "at://did:plc:parent/app.bsky.feed.post/aaa"},
        },
        "embed": {
            "$type": "app.bsky.embed.record",
            "record": {"uri": "at://did:plc:quoted/app.bsky.feed.post/bbb"},
        },
    }
    keys = classify_envelope(_envelope("app.bsky.feed.post", "create", record), "live")
    assert _metrics(keys) == {
        ("record", "app.bsky.feed.post", ""),
        ("interaction", "app.bsky.feed.post", "reply"),
        ("interaction", "app.bsky.feed.post", "quote"),
    }


def test_record_with_media_quote():
    record = {
        "$type": "app.bsky.feed.post",
        "text": "media quote",
        "createdAt": "2024-06-01T12:34:56.789Z",
        "embed": {
            "$type": "app.bsky.embed.recordWithMedia",
            "record": {
                "$type": "app.bsky.embed.record",
                "record": {"uri": "at://did:plc:quoted/app.bsky.feed.post/bbb"},
            },
        },
    }
    keys = classify_envelope(_envelope("app.bsky.feed.post", "create", record), "live")
    assert ("interaction", "app.bsky.feed.post", "quote") in _metrics(keys)


def test_like_and_repost_interaction():
    like = {
        "$type": "app.bsky.feed.like",
        "subject": {"uri": "at://did:plc:parent/app.bsky.feed.post/abc"},
        "createdAt": "2024-06-01T12:34:56.789Z",
    }
    repost = {
        "$type": "app.bsky.feed.repost",
        "subject": {"uri": "at://did:plc:parent/app.bsky.feed.post/abc"},
        "createdAt": "2024-06-01T12:34:56.789Z",
    }
    like_keys = classify_envelope(_envelope("app.bsky.feed.like", "create", like), "live")
    repost_keys = classify_envelope(_envelope("app.bsky.feed.repost", "create", repost), "live")
    assert _metrics(like_keys) == {
        ("record", "app.bsky.feed.like", ""),
        ("interaction", "app.bsky.feed.like", "like"),
    }
    assert _metrics(repost_keys) == {
        ("record", "app.bsky.feed.repost", ""),
        ("interaction", "app.bsky.feed.repost", "repost"),
    }


def test_delete_only_record():
    keys = classify_envelope(_envelope("app.bsky.feed.post", "delete"), "live")
    assert _metrics(keys) == {("record", "app.bsky.feed.post", "")}


def test_invalid_subject_uri_skips_interaction():
    like = {
        "$type": "app.bsky.feed.like",
        "subject": {"uri": "not-a-post-uri"},
        "createdAt": "2024-06-01T12:34:56.789Z",
    }
    keys = classify_envelope(_envelope("app.bsky.feed.like", "create", like), "live")
    assert _metrics(keys) == {("record", "app.bsky.feed.like", "")}


def test_untracked_collection_ignored():
    assert classify_envelope(_envelope("app.bsky.actor.profile", "create", {}), "live") == []


def test_malformed_json():
    keys = classify_kafka_value(b"{", "live")
    assert len(keys) == 1
    assert keys[0].metric == "malformed"