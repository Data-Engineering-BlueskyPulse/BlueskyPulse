-- Install before ingesting classified posts. Existing Silver rows are not backfilled.
CREATE TABLE IF NOT EXISTS topic_minute
(
    topic_id String,
    bucket_time DateTime('UTC'),
    post_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (topic_id, bucket_time)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS topic_hour AS topic_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (topic_id, bucket_time)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_topic_hour
TO topic_hour AS
SELECT topic_id, toStartOfHour(bucket_time) AS bucket_time,
       sumMergeState(post_count_state) AS post_count_state
FROM topic_minute
GROUP BY topic_id, bucket_time;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_topic_minute
TO topic_minute AS
SELECT arrayJoin(topic_ids) AS topic_id, toStartOfMinute(event_time) AS bucket_time,
       sumState(toUInt64(1)) AS post_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY topic_id, bucket_time;
