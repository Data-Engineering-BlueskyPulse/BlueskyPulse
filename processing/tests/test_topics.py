"""Topics use complete normalized content, word boundaries and frozen batch rules."""

import json
import unicodedata
from unittest.mock import Mock

import pytest

from bluesky_processing.topics import (
    TopicRule, TopicSnapshot, compile_topics, match_topics, normalize_keyword,
    topic_snapshot_for_batch, validate_topic_id,
)


def test_words_phrases_unicode_and_literal_punctuation():
    rules = compile_topics((
        TopicRule("spark", "Spark", ("spark",)),
        TopicRule("data", "Data", ("data engineering",)),
        TopicRule("cpp", "C++", ("c++",)),
        TopicRule("vietnamese", "Việt", ("dữ liệu",)),
    ))
    assert match_topics("sparkle sparked sparks", [], rules) == []
    assert match_topics("học spark, data\n engineering và c++ với dữ liệu", [], rules) == [
        "cpp", "data", "spark", "vietnamese"]
    assert match_topics("c++17", [], rules) == []
    assert normalize_keyword(unicodedata.normalize("NFD", " DỮ   LIỆU ")) == "dữ liệu"


def test_full_hashtag_can_classify_even_when_no_tracked_hashtags_are_stored():
    rules = compile_topics((
        TopicRule("tech", "Tech", ("spark",), ("dataengineering",)),
        TopicRule("disabled", "Disabled", (), ("dataengineering",), False),
        TopicRule("other", "Other", (), ("dataengineering",)),
    ))
    assert match_topics(None, ["dataengineering"], rules) == ["other", "tech"]
    assert match_topics("spark spark", ["dataengineering"], rules) == ["other", "tech"]
    assert match_topics("no match", [], rules) == []


@pytest.mark.parametrize("value", ["", "Bad", "bad id", "bad;drop", "1topic"])
def test_invalid_topic_id(value):
    with pytest.raises(ValueError):
        validate_topic_id(value)


def test_invalid_empty_rule_or_name():
    with pytest.raises(ValueError):
        compile_topics((TopicRule("empty", "Empty"),))
    with pytest.raises(ValueError):
        compile_topics((TopicRule("empty", " ", ("spark",)),))


def test_topic_retry_keeps_original_rules_and_new_batch_loads_change(tmp_path):
    old = TopicSnapshot("2026-11-02T10:00:00Z", (TopicRule("tech", "Tech", ("spark",)),))
    new = TopicSnapshot("2026-11-02T11:00:00Z", (TopicRule("tech", "Tech", ("kafka",)),))
    store = Mock()
    store.snapshot.return_value = old
    assert topic_snapshot_for_batch(store, tmp_path, 0) == old
    store.snapshot.return_value = new
    assert topic_snapshot_for_batch(store, tmp_path, 0) == old
    assert topic_snapshot_for_batch(store, tmp_path, 1) == new
    store.snapshot.side_effect = RuntimeError("database unavailable")
    assert topic_snapshot_for_batch(store, tmp_path, 0) == old
    assert store.snapshot.call_count == 2


def test_topic_snapshot_corruption_stops_instead_of_changing_rules(tmp_path):
    store = Mock()
    store.snapshot.return_value = TopicSnapshot("2026-11-02T10:00:00Z", (TopicRule("tech", "Tech", ("spark",)),))
    topic_snapshot_for_batch(store, tmp_path, 0)
    path = next((tmp_path / "topic-snapshots").glob("*.json"))
    payload = json.loads(path.read_text())
    payload["topics"][0]["keywords"] = ["kafka"]
    path.write_text(json.dumps(payload))
    with pytest.raises(RuntimeError, match="checksum"):
        topic_snapshot_for_batch(store, tmp_path, 0)
    assert store.snapshot.call_count == 1
