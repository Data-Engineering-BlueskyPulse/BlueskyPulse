"""Current allowlist applies independently of source event time; snapshots freeze a batch."""

import json
from unittest.mock import Mock
import pytest
from bluesky_processing.hashtags import HashtagSnapshot, filter_hashtags, normalize_hashtag, snapshot_for_batch


def test_normalization_and_allowlist():
    assert normalize_hashtag(" #SPARK ") == "spark"
    labels = HashtagSnapshot("2026-11-10T12:00:00Z", ("spark",)).labels()
    assert filter_hashtags(["spark", "other"], labels) == ["spark"]
    assert filter_hashtags(["spark"], frozenset()) == []


@pytest.mark.parametrize("value", ["", "#", "two tags", "##spark"])
def test_invalid_tags_are_rejected(value):
    with pytest.raises(ValueError):
        normalize_hashtag(value)


def test_retry_keeps_saved_allowlist_and_next_batch_loads_change(tmp_path):
    store = Mock()
    original = HashtagSnapshot("2026-11-10T12:00:00Z", ("spark",))
    store.snapshot.return_value = original
    assert snapshot_for_batch(store, tmp_path, 1) == original
    store.snapshot.return_value = HashtagSnapshot("2026-11-10T13:00:00Z", ())
    assert snapshot_for_batch(store, tmp_path, 1) == original
    assert snapshot_for_batch(store, tmp_path, 2).hashtags == ()
    assert store.snapshot.call_count == 2


def test_snapshot_corruption_stops_retry(tmp_path):
    store = Mock()
    store.snapshot.return_value = HashtagSnapshot("2026-11-10T12:00:00Z", ())
    snapshot_for_batch(store, tmp_path, 3)
    path = next((tmp_path / "hashtag-snapshots").glob('*.json'))
    saved = json.loads(path.read_text())
    saved["hashtags"] = ["spark"]
    path.write_text(json.dumps(saved))
    with pytest.raises(RuntimeError, match="checksum"):
        snapshot_for_batch(store, tmp_path, 3)
