from unittest.mock import MagicMock, patch

from bluesky_counter.classify import CountKey
from bluesky_counter.consumer import CounterConsumer


def _consumer(settings):
    with patch("bluesky_counter.consumer.Consumer"):
        return CounterConsumer(settings)


def test_flush_commits_only_after_insert():
    from bluesky_counter.config import Settings

    cfg = Settings()
    consumer = _consumer(cfg)
    consumer._writer.insert_counter_rows = MagicMock()
    consumer._consumer.commit = MagicMock()
    key = CountKey("2024-01-01 00:00:00", "live", "app.bsky.feed.post", "create", "record", "")
    consumer._accumulator.record_keys([key])
    consumer._flush(commit=True)
    consumer._writer.insert_counter_rows.assert_called_once()
    consumer._consumer.commit.assert_called_once_with(asynchronous=False)
    assert not consumer._accumulator.pending()


def test_flush_skips_commit_on_insert_failure():
    from bluesky_counter.config import Settings

    cfg = Settings()
    consumer = _consumer(cfg)
    consumer._writer.insert_counter_rows = MagicMock(side_effect=RuntimeError("down"))
    consumer._consumer.commit = MagicMock()
    key = CountKey("2024-01-01 00:00:00", "live", "app.bsky.feed.post", "create", "record", "")
    consumer._accumulator.record_keys([key])
    consumer._flush(commit=True)
    consumer._consumer.commit.assert_not_called()
    assert consumer._accumulator.pending()


def test_run_stops_and_final_flush():
    from bluesky_counter.config import Settings

    cfg = Settings()
    consumer = _consumer(cfg)
    consumer._stop = True
    consumer._flush = MagicMock()
    consumer._consumer.close = MagicMock()
    consumer.run()
    consumer._flush.assert_called_once_with(commit=True)
    consumer._consumer.close.assert_called_once()