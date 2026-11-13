-- Per-stage Jetstream / pipeline record counters for reconciliation reports.
CREATE TABLE IF NOT EXISTS pipeline_counts
(
    service LowCardinality(String),
    stage LowCardinality(String),
    source_key String,
    window_start DateTime64(3, 'UTC'),
    window_end DateTime64(3, 'UTC'),
    kafka_topic LowCardinality(String),
    ingest_mode LowCardinality(String),
    kind LowCardinality(String),
    collection LowCardinality(String),
    operation LowCardinality(String),
    interaction_type LowCardinality(String),
    reason LowCardinality(String),
    count UInt64,
    recorded_at DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(recorded_at)
ORDER BY (stage, source_key, kafka_topic, ingest_mode, kind, collection, operation, interaction_type, reason);
