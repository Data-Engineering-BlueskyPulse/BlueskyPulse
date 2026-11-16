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
    ingest_time DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (event_time, record_uri)
SETTINGS non_replicated_deduplication_window = 10000;

-- Complete target metadata is attached before this table receives an interaction.
CREATE TABLE IF NOT EXISTS interaction_changes
(
    source_record_uri String,
    operation LowCardinality(String),
    interaction_type LowCardinality(String),
    actor_did String,
    subject_uri String,
    event_time DateTime64(6, 'UTC'),
    subject_author_did String,
    subject_created_at DateTime64(6, 'UTC'),
    subject_text String,
    subject_lang LowCardinality(String),
    subject_hashtags Array(String),
    subject_topic_ids Array(String),
    ingest_time DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (event_time, subject_uri, interaction_type)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS post_watchlist_checks
(
    record_uri String,
    operation LowCardinality(String),
    event_time DateTime64(6, 'UTC'),
    matches Array(Tuple(watchlist_id String, matched_keywords Array(String))),
    ingest_time DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (event_time, record_uri)
SETTINGS non_replicated_deduplication_window = 10000;
