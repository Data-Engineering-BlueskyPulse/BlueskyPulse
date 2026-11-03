-- Install before enriched interaction writes. No historical backfill.

CREATE TABLE IF NOT EXISTS post_interaction_minute
(
    subject_uri String,
    interaction_type LowCardinality(String),
    bucket_time DateTime('UTC'),
    interaction_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, subject_uri, interaction_type)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS post_interaction_hour AS post_interaction_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, subject_uri, interaction_type)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_post_interaction_hour
TO post_interaction_hour AS
SELECT subject_uri, interaction_type,
       toStartOfHour(bucket_time) AS bucket_time,
       sumMergeState(interaction_count_state) AS interaction_count_state
FROM post_interaction_minute
GROUP BY bucket_time, subject_uri, interaction_type;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_post_interaction_minute
TO post_interaction_minute AS
SELECT subject_uri, interaction_type,
       toStartOfMinute(event_time) AS bucket_time,
       sumState(toUInt64(1)) AS interaction_count_state
FROM interaction_changes
WHERE operation = 'create'
GROUP BY bucket_time, subject_uri, interaction_type;

CREATE TABLE IF NOT EXISTS post_interaction_by_hashtag_minute
(
    hashtag String,
    subject_uri String,
    interaction_type LowCardinality(String),
    bucket_time DateTime('UTC'),
    interaction_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, hashtag, subject_uri, interaction_type)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS post_interaction_by_hashtag_hour AS post_interaction_by_hashtag_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, hashtag, subject_uri, interaction_type)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_post_interaction_by_hashtag_hour
TO post_interaction_by_hashtag_hour AS
SELECT hashtag, subject_uri, interaction_type,
       toStartOfHour(bucket_time) AS bucket_time,
       sumMergeState(interaction_count_state) AS interaction_count_state
FROM post_interaction_by_hashtag_minute
GROUP BY bucket_time, hashtag, subject_uri, interaction_type;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_post_interaction_by_hashtag_minute
TO post_interaction_by_hashtag_minute AS
SELECT arrayJoin(subject_hashtags) AS hashtag, subject_uri, interaction_type,
       toStartOfMinute(event_time) AS bucket_time,
       sumState(toUInt64(1)) AS interaction_count_state
FROM interaction_changes
WHERE operation = 'create'
GROUP BY bucket_time, hashtag, subject_uri, interaction_type;

CREATE TABLE IF NOT EXISTS post_interaction_by_topic_minute
(
    topic_id String,
    subject_uri String,
    interaction_type LowCardinality(String),
    bucket_time DateTime('UTC'),
    interaction_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, subject_uri, interaction_type)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS post_interaction_by_topic_hour AS post_interaction_by_topic_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, subject_uri, interaction_type)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_post_interaction_by_topic_hour
TO post_interaction_by_topic_hour AS
SELECT topic_id, subject_uri, interaction_type,
       toStartOfHour(bucket_time) AS bucket_time,
       sumMergeState(interaction_count_state) AS interaction_count_state
FROM post_interaction_by_topic_minute
GROUP BY bucket_time, topic_id, subject_uri, interaction_type;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_post_interaction_by_topic_minute
TO post_interaction_by_topic_minute AS
SELECT arrayJoin(subject_topic_ids) AS topic_id, subject_uri, interaction_type,
       toStartOfMinute(event_time) AS bucket_time,
       sumState(toUInt64(1)) AS interaction_count_state
FROM interaction_changes
WHERE operation = 'create'
GROUP BY bucket_time, topic_id, subject_uri, interaction_type;
