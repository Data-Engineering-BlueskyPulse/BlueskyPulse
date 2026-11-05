"""Interaction relations use the immediate target and source activity time."""

import json

import pytest

from bluesky_processing.interactions import extract_relations, post_metadata
from bluesky_processing.topics import TopicRule, compile_topics

P = "at://did:plc:author/app.bsky.feed.post/p"
Q = "at://did:plc:author/app.bsky.feed.post/q"


@pytest.mark.parametrize("kind", ["like", "repost"])
def test_like_and_repost_subject(kind):
    assert extract_relations(f"app.bsky.feed.{kind}", json.dumps({"subject": {"uri": P}})) == [(kind, P)]


@pytest.mark.parametrize("media", [False, True])
def test_reply_parent_and_quote_are_independent_even_with_media(media):
    embed = {"$type": "app.bsky.embed.record", "record": {"uri": Q}}
    if media:
        embed = {"$type": "app.bsky.embed.recordWithMedia", "record": embed}
    record = {"reply": {"parent": {"uri": P}, "root": {"uri": Q}}, "embed": embed}
    assert extract_relations("app.bsky.feed.post", json.dumps(record)) == [("reply", P), ("quote", Q)]


def test_plain_post_and_nonpost_embed_do_not_create_interactions():
    assert extract_relations("app.bsky.feed.post", '{"text":"hi"}') == []
    assert extract_relations("app.bsky.feed.post", json.dumps({
        "embed": {"$type": "app.bsky.embed.external", "external": {"uri": "https://example.com"}}})) == []
    assert extract_relations("app.bsky.feed.like", '{"subject":{"uri":"at://did:plc:a/app.bsky.graph.list/x"}}') == []


def test_metadata_accepts_empty_text_unknown_language_and_full_hashtag_topic():
    value = post_metadata(P, "did:plc:author", {"text": "", "tags": ["Untracked"],
                          "createdAt": "2026-11-02T10:00:00.123456+07:00"},
                          compile_topics((TopicRule("tech", "Tech", (), ("untracked",)),)))
    assert value["post_created_at"] == "2026-11-02T03:00:00.123456+00:00"
    assert value["lang"] == "unknown"
    assert value["topic_ids"] == ["tech"]
    assert value["hashtags"] == ["untracked"]
    assert value["text_raw"] == ""


@pytest.mark.parametrize("record", [{}, {"text": "hi"}, {"text": "hi", "createdAt": "bad"},
                                    {"text": "hi", "createdAt": "2026-11-02T10:00:00"}])
def test_incomplete_target_remains_unresolved(record):
    assert post_metadata(P, "did:plc:author", record, []) is None
