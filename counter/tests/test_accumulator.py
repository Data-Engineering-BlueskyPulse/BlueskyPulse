from bluesky_counter.accumulator import CounterAccumulator
from bluesky_counter.classify import CountKey


def test_accumulator_groups_and_clears():
    acc = CounterAccumulator()
    key = CountKey("2024-01-01 00:00:00", "live", "app.bsky.feed.post", "create", "record", "")
    acc.record_keys([key, key])
    assert acc.pending()
    rows = acc.rows_for_flush("flush-1")
    assert rows == [
        {
            "bucket": key.bucket,
            "kafka_topic": key.kafka_topic,
            "collection": key.collection,
            "operation": key.operation,
            "metric": key.metric,
            "interaction_type": key.interaction_type,
            "flush_id": "flush-1",
            "count": 2,
        }
    ]
    acc.clear()
    assert not acc.pending()