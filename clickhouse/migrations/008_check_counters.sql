-- Optional ingestion-time audit rows. Writers control whether these tables receive data.
CREATE TABLE IF NOT EXISTS post_changes_check_counter
(
    record_uri String,
    operation LowCardinality(String),
    ingest_time DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (ingest_time, record_uri)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS interaction_changes_check_counter
(
    source_record_uri String,
    operation LowCardinality(String),
    interaction_type LowCardinality(String),
    ingest_time DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (source_record_uri, interaction_type, ingest_time)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS post_watchlist_checks_check_counter
(
    record_uri String,
    ingest_time DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (ingest_time, record_uri)
SETTINGS non_replicated_deduplication_window = 10000;
