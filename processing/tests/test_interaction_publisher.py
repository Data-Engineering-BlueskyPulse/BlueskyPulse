"""Kafka native producer settings and delivery callbacks; no application retry loop."""

import json
from unittest.mock import Mock
from bluesky_processing.config import Settings
from bluesky_processing.interaction_publisher import InteractionPublisher


def test_one_interaction_per_message_and_no_application_retry(caplog):
    producer = Mock()
    settings = Settings(_env_file=None)
    publisher = InteractionPublisher(settings, producer=producer)
    row = {"subject_uri": "uri", "subject_text": "Tiếng Việt"}
    assert publisher.publish(row)
    call = producer.send.call_args
    assert call.args == (settings.kafka_interaction_topic,)
    assert json.loads(call.kwargs["value"]) == {"schema_version": 1, "interaction": row}
    assert call.kwargs["key"] == b"uri"
    producer.send.return_value.add_errback.call_args.args[0](RuntimeError("delivery expired"))
    assert "native Kafka retries" in caplog.text
    producer.send.side_effect = BufferError("full")
    assert not publisher.publish(row)
    assert producer.send.call_count == 2


def test_native_retry_settings_are_passed_through(monkeypatch):
    import kafka
    factory = Mock()
    monkeypatch.setattr(kafka, "KafkaProducer", factory)
    monkeypatch.setenv("KAFKA_BOOTSTRAP", "environment-broker:9092")
    config = {"retries": 7, "retry_backoff_ms": 123, "delivery_timeout_ms": 90000}
    publisher = InteractionPublisher(Settings(
        _env_file=None, kafka_bootstrap="configured-broker:9092", kafka_producer_config=config))
    factory.assert_called_once_with(bootstrap_servers="configured-broker:9092", **config)
    publisher.flush()
    factory.return_value.flush.assert_called_once_with()
    publisher.close()
    factory.return_value.close.assert_called_once_with()
