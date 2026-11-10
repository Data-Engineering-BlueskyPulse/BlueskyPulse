"""One enriched interaction per Kafka message; retry belongs to the Kafka client."""

import json
import logging
import threading

log = logging.getLogger(__name__)


class InteractionPublisher:
    def __init__(self, settings, *, producer=None):
        if producer is None:
            from kafka import KafkaProducer

            config = {**settings.kafka_producer_config, "bootstrap_servers": settings.kafka_bootstrap}
            producer = KafkaProducer(**config)
        self.producer = producer
        self.topic = settings.kafka_interaction_topic
        self.lock = threading.RLock()

    def _failed(self, error):
        log.error("Interaction delivery failed after native Kafka retries: %s", error)

    def publish(self, row: dict) -> bool:
        with self.lock:
            try:
                self.producer.send(
                    self.topic, key=row["subject_uri"].encode(),
                    value=json.dumps({"schema_version": 1, "interaction": row}, ensure_ascii=False).encode(),
                ).add_errback(self._failed)
                return True
            except Exception as exc:
                log.error("Kafka producer could not enqueue interaction; dropped: %s", exc)
                return False

    def flush(self):
        with self.lock:
            # Native delivery_timeout_ms / retries determine when delivery fails.
            self.producer.flush()

    def close(self):
        with self.lock:
            self.producer.close()
