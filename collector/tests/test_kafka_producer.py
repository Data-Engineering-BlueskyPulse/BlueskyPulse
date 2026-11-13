"""Unit tests for KafkaPublisher delivery guarantees and DLQ routing."""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest
from confluent_kafka import KafkaException

from bluesky_collector.kafka.envelope import build_realtime_envelope
from bluesky_collector.counts import ClickHouseCountWriter, CountAccumulator
from bluesky_collector.kafka.producer import (
    MAX_MESSAGE_BYTES,
    KafkaDeliveryError,
    KafkaPublisher,
)


def _sample_envelope() -> dict:
    return build_realtime_envelope(
        v2_message={
            "$type": "message",
            "payload": {
                "$type": "network.bsky.jetstream.subscribeEvents#commit",
                "seq": 1,
                "did": "did:plc:test",
                "time": "2026-01-01T00:00:00Z",
                "operation": "create",
                "collection": "app.bsky.feed.post",
                "rkey": "abc",
            },
        },
        host="jetstream.test",
        job_id=1,
    )


@pytest.fixture
def mock_producer_cls():
    with patch("bluesky_collector.kafka.producer.Producer") as cls:
        instance = MagicMock()
        cls.return_value = instance
        yield cls, instance


@pytest.mark.asyncio
async def test_producer_config_includes_max_bytes(mock_producer_cls):
    cls, _ = mock_producer_cls
    KafkaPublisher("localhost:9094", "main", "dlq")
    config = cls.call_args[0][0]
    assert config["message.max.bytes"] == MAX_MESSAGE_BYTES


@pytest.mark.asyncio
async def test_flush_raises_when_messages_remain(mock_producer_cls):
    _, instance = mock_producer_cls
    instance.flush.return_value = 3

    pub = KafkaPublisher("localhost:9094", "main", "dlq")
    with pytest.raises(KafkaDeliveryError, match="3 message"):
        await pub.flush()


@pytest.mark.asyncio
async def test_flush_raises_on_delivery_error(mock_producer_cls):
    _, instance = mock_producer_cls
    callbacks: list = []

    def capture_produce(*args, **kwargs):
        if kwargs.get("on_delivery"):
            callbacks.append(kwargs["on_delivery"])

    instance.produce.side_effect = capture_produce

    def flush_invoke_callbacks(_timeout):
        for cb in callbacks:
            cb(KafkaException("broker down"), None)
        return 0

    instance.flush.side_effect = flush_invoke_callbacks

    pub = KafkaPublisher("localhost:9094", "main", "dlq")
    await pub.publish(_sample_envelope())
    with pytest.raises(KafkaDeliveryError, match="broker down"):
        await pub.flush()


@pytest.mark.asyncio
async def test_produce_kafka_exception_routes_to_dlq(mock_producer_cls):
    _, instance = mock_producer_cls
    dlq_topic = "bsky.raw.jetstream.dlq"
    main_calls = {"n": 0}

    def produce_side_effect(topic, *args, **kwargs):
        if topic == "main":
            main_calls["n"] += 1
            if main_calls["n"] == 1:
                raise KafkaException("MSG_SIZE_TOO_LARGE")
        return None

    instance.produce.side_effect = produce_side_effect
    instance.flush.return_value = 0

    pub = KafkaPublisher("localhost:9094", "main", dlq_topic)
    await pub.publish(_sample_envelope())
    await pub.flush()

    topics = [c.args[0] for c in instance.produce.call_args_list]
    assert topics[0] == "main"
    assert dlq_topic in topics


@pytest.mark.asyncio
async def test_publish_batch_counts_after_flush(mock_producer_cls):
    _, instance = mock_producer_cls
    instance.flush.return_value = 0

    cfg = MagicMock(
        clickhouse_url="",
        clickhouse_database="bluesky",
        clickhouse_user="bluesky",
        clickhouse_password=MagicMock(get_secret_value=lambda: ""),
        clickhouse_timeout_seconds=5.0,
    )
    writer = ClickHouseCountWriter(cfg)
    counts = CountAccumulator("collector", "w:1", 3600, writer)
    pub = KafkaPublisher("localhost:9094", "main", "dlq", counts=counts)
    env = _sample_envelope()
    await pub.publish_batch_and_flush([env])
    assert counts._counts
    assert counts._counts[next(iter(counts._counts))] == 1
