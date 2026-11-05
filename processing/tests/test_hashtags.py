"""Tracking uses event-time intervals and durable per-batch snapshots."""

import json
from unittest.mock import Mock

import pytest

from bluesky_processing.hashtags import (
    HashtagSnapshot, filter_hashtags, normalize_hashtag, snapshot_for_batch, timestamp_micros,
)


def test_tag_normalization_and_event_time_boundaries():
    assert normalize_hashtag(" #SPARK ") == "spark"
    bounds = HashtagSnapshot("2026-11-02T12:00:00Z", (
        ("spark", "2026-11-02T10:00:00Z", "2026-11-02T11:00:00Z"),
        ("spark", "2026-11-02T12:00:00Z", None),
    )).bounds()
    for instant, expected in [
        ("09:59:59.999999", []), ("10:00:00", ["spark"]),
        ("10:59:59.999999", ["spark"]), ("11:00:00", []),
        ("11:30:00", []), ("12:00:00", ["spark"]),
    ]:
        assert filter_hashtags(["spark", "other"], timestamp_micros(f"2026-11-02T{instant}Z"), bounds) == expected
    assert filter_hashtags(["spark"], None, bounds) == []
    assert filter_hashtags(["spark"], timestamp_micros("2026-11-02T17:00:00+07:00"), bounds) == ["spark"]


@pytest.mark.parametrize("value", ["", "#", "two tags", "##spark"])
def test_invalid_tags_are_rejected(value):
    with pytest.raises(ValueError):
        normalize_hashtag(value)


def test_retry_uses_saved_snapshot_even_if_database_is_unavailable(tmp_path):
    original = HashtagSnapshot("2026-11-02T10:00:00Z", (("spark", "2026-11-02T10:00:00Z", None),))
    store = Mock()
    store.snapshot.return_value = original
    assert snapshot_for_batch(store, tmp_path, 1) == original
    store.snapshot.side_effect = RuntimeError("database unavailable")
    assert snapshot_for_batch(store, tmp_path, 1) == original
    assert store.snapshot.call_count == 1
    with pytest.raises(RuntimeError, match="database unavailable"):
        snapshot_for_batch(store, tmp_path, 2)


def test_snapshot_corruption_stops_retry_instead_of_reloading_configuration(tmp_path):
    store = Mock()
    store.snapshot.return_value = HashtagSnapshot("2026-11-02T10:00:00Z", ())
    snapshot_for_batch(store, tmp_path, 3)
    path = next((tmp_path / "hashtag-snapshots").glob("*.json"))
    saved = json.loads(path.read_text())
    saved["intervals"] = [["spark", "2026-11-02T10:00:00Z", None]]
    path.write_text(json.dumps(saved))
    with pytest.raises(RuntimeError, match="checksum"):
        snapshot_for_batch(store, tmp_path, 3)
    assert store.snapshot.call_count == 1
