-- Install before ingesting tracked posts. Existing Silver rows are not backfilled.
CREATE TABLE IF NOT EXISTS tag_minute
(
    tag String,
    bucket_time DateTime('UTC'),
    post_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (tag, bucket_time)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS tag_hour AS tag_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (tag, bucket_time)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_tag_hour
TO tag_hour AS
SELECT tag, toStartOfHour(bucket_time) AS bucket_time,
       sumMergeState(post_count_state) AS post_count_state
FROM tag_minute
GROUP BY tag, bucket_time;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_tag_minute
TO tag_minute AS
SELECT arrayJoin(hashtags) AS tag, toStartOfMinute(event_time) AS bucket_time,
       sumState(toUInt64(1)) AS post_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY tag, bucket_time;
