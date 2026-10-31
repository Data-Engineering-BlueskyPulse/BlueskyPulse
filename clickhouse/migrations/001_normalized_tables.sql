-- Normalized source tables from docs/03_processing_vi.md.
-- Rollups and materialized views belong in subsequent migrations.
CREATE TABLE IF NOT EXISTS post_changes
(
    record_uri String,
    operation LowCardinality(String),
    author_did String,
    event_time DateTime64(6, 'UTC'),
    post_created_at Nullable(DateTime64(6, 'UTC')),
    text_raw Nullable(String),
    text_match Nullable(String),
    lang Nullable(String),
    hashtags Array(String),
    topic_ids Array(String),
    source LowCardinality(String),
    ingest_mode LowCardinality(String),
    job_id Nullable(UInt64),
    source_seq UInt64,
    source_time Nullable(DateTime64(6, 'UTC')),
    source_witnessed_at Nullable(DateTime64(6, 'UTC')),
    collector_ingest_time DateTime64(6, 'UTC'),
    kafka_topic String,
    kafka_partition Int32,
    kafka_offset Int64,
    kafka_timestamp DateTime64(6, 'UTC'),
    ingested_at DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (record_uri, event_time)
SETTINGS non_replicated_deduplication_window = 10000;
