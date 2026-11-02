-- Install before ingesting watchlist checks. No historical backfill.
CREATE TABLE IF NOT EXISTS post_watchlist_checks
(
    record_uri String,
    operation LowCardinality(String),
    event_time DateTime64(6, 'UTC'),
    matches Array(Tuple(watchlist_id String, matched_keywords Array(String)))
)
ENGINE = MergeTree
ORDER BY (record_uri, event_time)
SETTINGS non_replicated_deduplication_window = 10000;

-- Install before ingesting classified posts. Existing Silver rows are not backfilled.
CREATE TABLE IF NOT EXISTS watchlist_minute
(
    watchlist_id String,
    bucket_time DateTime('UTC'),
    mention_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (watchlist_id, bucket_time)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS watchlist_hour AS watchlist_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (watchlist_id, bucket_time)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_watchlist_hour
TO watchlist_hour AS
SELECT watchlist_id, toStartOfHour(bucket_time) AS bucket_time,
       sumMergeState(mention_count_state) AS mention_count_state
FROM watchlist_minute
GROUP BY watchlist_id, bucket_time;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_watchlist_minute
TO watchlist_minute AS
SELECT matched.watchlist_id AS watchlist_id, toStartOfMinute(event_time) AS bucket_time,
       sumState(toUInt64(1)) AS mention_count_state
FROM post_watchlist_checks ARRAY JOIN matches AS matched
WHERE operation = 'create'
GROUP BY watchlist_id, bucket_time;
