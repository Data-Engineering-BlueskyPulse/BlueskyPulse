"""BR2 counts one mention per matched watchlist, retaining all matched keywords."""

import json
from unittest.mock import Mock

import pytest

from bluesky_processing.watchlists import (
    WatchlistRule, WatchlistSnapshot, compile_watchlists, match_watchlists,
    watchlist_snapshot_for_batch,
)


def test_each_watchlist_once_with_unique_matched_keywords():
    rules = compile_watchlists((
        WatchlistRule("spark", "Spark", ("spark", "apache spark", "spark")),
        WatchlistRule("tech", "Tech", ("spark", "data engineering")),
        WatchlistRule("off", "Off", ("spark",), False),
    ))
    assert match_watchlists("apache spark spark và data\nengineering", rules) == [
        ("spark", ["apache spark", "spark"]), ("tech", ["data engineering", "spark"])]
    assert match_watchlists("sparkle sparked", rules) == []
    assert match_watchlists(None, rules) == []
    assert match_watchlists("spark", []) == []


@pytest.mark.parametrize("rule", [
    WatchlistRule("bad id", "Bad", ("spark",)),
    WatchlistRule("empty", "Empty"),
    WatchlistRule("empty", " ", ("spark",)),
    WatchlistRule("empty", "Empty", ("SPARK",)),
])
def test_invalid_watchlist_rules(rule):
    with pytest.raises(ValueError):
        compile_watchlists((rule,))


def test_watchlist_snapshot_retry_and_corruption(tmp_path):
    old = WatchlistSnapshot("2026-11-02T10:00:00Z", (WatchlistRule("tech", "Tech", ("spark",)),))
    new = WatchlistSnapshot("2026-11-02T11:00:00Z", (WatchlistRule("tech", "Tech", ("kafka",)),))
    store = Mock()
    store.snapshot.return_value = old
    assert watchlist_snapshot_for_batch(store, tmp_path, 0) == old
    store.snapshot.return_value = new
    assert watchlist_snapshot_for_batch(store, tmp_path, 0) == old
    assert watchlist_snapshot_for_batch(store, tmp_path, 1) == new
    store.snapshot.side_effect = RuntimeError("offline")
    assert watchlist_snapshot_for_batch(store, tmp_path, 0) == old
    path = next((tmp_path / "watchlist-snapshots").glob("00000000000000000000.json"))
    payload = json.loads(path.read_text())
    payload["watchlists"][0]["keywords"] = ["changed"]
    path.write_text(json.dumps(payload))
    with pytest.raises(RuntimeError, match="checksum"):
        watchlist_snapshot_for_batch(store, tmp_path, 0)
