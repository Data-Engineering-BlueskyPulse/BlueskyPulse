-- Raw Jetstream counters written by the bluesky-counter consumer (independent consumer group).
-- bucket = UTC minute of collector ingest.ingest_time (same axis as *_check_counter.ingest_time).
CREATE TABLE IF NOT EXISTS counter_counts
(
    bucket DateTime('UTC'),
    kafka_topic LowCardinality(String),
    collection LowCardinality(String),
    operation LowCardinality(String),
    metric LowCardinality(String),
    interaction_type LowCardinality(String),
    flush_id UUID,
    count UInt64,
    flushed_at DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(bucket)
ORDER BY (bucket, kafka_topic, collection, operation, metric, interaction_type, flush_id);