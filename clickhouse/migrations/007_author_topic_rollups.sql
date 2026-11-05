-- Install before post/enrichment writes. BR6 excludes self-engagement. No historical backfill.

CREATE TABLE IF NOT EXISTS author_topic_minute
(
    topic_id String,
    author_did String,
    bucket_time DateTime('UTC'),
    new_post_count_state AggregateFunction(sum, UInt64),
    interaction_count_state AggregateFunction(sum, UInt64),
    engager_count_state AggregateFunction(uniqExact, Nullable(String))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, author_did)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS author_topic_hour AS author_topic_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, author_did)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_author_topic_hour
TO author_topic_hour AS
SELECT
    topic_id, author_did,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.new_post_count_state) AS new_post_count_state,
    sumMergeState(m.interaction_count_state) AS interaction_count_state,
    uniqExactMergeState(m.engager_count_state) AS engager_count_state
FROM author_topic_minute AS m
GROUP BY bucket_time, topic_id, author_did;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_author_topic_posts_minute
TO author_topic_minute AS
SELECT
    arrayJoin(topic_ids) AS topic_id,
    author_did,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS new_post_count_state,
    sumState(toUInt64(0)) AS interaction_count_state,
    uniqExactState(CAST(NULL AS Nullable(String))) AS engager_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY bucket_time, topic_id, author_did;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_author_topic_interactions_minute
TO author_topic_minute AS
SELECT
    arrayJoin(subject_topic_ids) AS topic_id,
    subject_author_did AS author_did,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(0)) AS new_post_count_state,
    sumState(toUInt64(1)) AS interaction_count_state,
    uniqExactState(CAST(actor_did AS Nullable(String))) AS engager_count_state
FROM interaction_changes
WHERE operation = 'create' AND actor_did != subject_author_did
GROUP BY bucket_time, topic_id, author_did;
