-- Install all views before post/enrichment writes. No historical backfill.

CREATE TABLE IF NOT EXISTS language_minute
(
    lang LowCardinality(String),
    bucket_time DateTime('UTC'),
    new_post_count_state AggregateFunction(sum, UInt64),
    active_post_count_state AggregateFunction(uniqExact, String),
    author_count_state AggregateFunction(uniqExact, String),
    interaction_count_state AggregateFunction(sum, UInt64),
    responded_post_count_state AggregateFunction(uniqExact, Nullable(String))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, lang)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS language_hour AS language_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, lang)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS language_hashtag_minute
(
    lang LowCardinality(String),
    hashtag String,
    bucket_time DateTime('UTC'),
    active_post_count_state AggregateFunction(uniqExact, String)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, lang, hashtag)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS language_hashtag_hour AS language_hashtag_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, lang, hashtag)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS language_topic_minute
(
    topic_id String,
    lang LowCardinality(String),
    bucket_time DateTime('UTC'),
    new_post_count_state AggregateFunction(sum, UInt64),
    active_post_count_state AggregateFunction(uniqExact, String),
    author_count_state AggregateFunction(uniqExact, String),
    interaction_count_state AggregateFunction(sum, UInt64),
    responded_post_count_state AggregateFunction(uniqExact, Nullable(String))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, lang)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE TABLE IF NOT EXISTS language_topic_hour AS language_topic_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, lang)
SETTINGS non_replicated_deduplication_window = 10000;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_language_hour
TO language_hour AS
SELECT
    lang,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.new_post_count_state) AS new_post_count_state,
    uniqExactMergeState(m.active_post_count_state) AS active_post_count_state,
    uniqExactMergeState(m.author_count_state) AS author_count_state,
    sumMergeState(m.interaction_count_state) AS interaction_count_state,
    uniqExactMergeState(m.responded_post_count_state) AS responded_post_count_state
FROM language_minute AS m
GROUP BY bucket_time, lang;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_language_hashtag_hour
TO language_hashtag_hour AS
SELECT
    lang, hashtag,
    toStartOfHour(m.bucket_time) AS bucket_time,
    uniqExactMergeState(m.active_post_count_state) AS active_post_count_state
FROM language_hashtag_minute AS m
GROUP BY bucket_time, lang, hashtag;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_language_topic_hour
TO language_topic_hour AS
SELECT
    topic_id, lang,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.new_post_count_state) AS new_post_count_state,
    uniqExactMergeState(m.active_post_count_state) AS active_post_count_state,
    uniqExactMergeState(m.author_count_state) AS author_count_state,
    sumMergeState(m.interaction_count_state) AS interaction_count_state,
    uniqExactMergeState(m.responded_post_count_state) AS responded_post_count_state
FROM language_topic_minute AS m
GROUP BY bucket_time, topic_id, lang;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_language_posts_minute
TO language_minute AS
SELECT
    ifNull(nullIf(lang, ''), 'unknown') AS lang,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS new_post_count_state,
    uniqExactState(record_uri) AS active_post_count_state,
    uniqExactState(author_did) AS author_count_state,
    sumState(toUInt64(0)) AS interaction_count_state,
    uniqExactState(CAST(NULL AS Nullable(String))) AS responded_post_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY bucket_time, lang;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_language_interactions_minute
TO language_minute AS
SELECT
    subject_lang AS lang,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(0)) AS new_post_count_state,
    uniqExactState(subject_uri) AS active_post_count_state,
    uniqExactState(subject_author_did) AS author_count_state,
    sumState(toUInt64(1)) AS interaction_count_state,
    uniqExactState(if(
        interaction_type IN ('reply', 'quote'),
        CAST(subject_uri AS Nullable(String)),
        CAST(NULL AS Nullable(String))
    )) AS responded_post_count_state
FROM interaction_changes
WHERE operation = 'create'
GROUP BY bucket_time, lang;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_language_hashtag_posts_minute
TO language_hashtag_minute AS
SELECT
    ifNull(nullIf(lang, ''), 'unknown') AS lang,
    arrayJoin(hashtags) AS hashtag,
    toStartOfMinute(event_time) AS bucket_time,
    uniqExactState(record_uri) AS active_post_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY bucket_time, lang, hashtag;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_language_hashtag_interactions_minute
TO language_hashtag_minute AS
SELECT
    subject_lang AS lang,
    arrayJoin(subject_hashtags) AS hashtag,
    toStartOfMinute(event_time) AS bucket_time,
    uniqExactState(subject_uri) AS active_post_count_state
FROM interaction_changes
WHERE operation = 'create'
GROUP BY bucket_time, lang, hashtag;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_language_topic_posts_minute
TO language_topic_minute AS
SELECT
    arrayJoin(topic_ids) AS topic_id,
    ifNull(nullIf(lang, ''), 'unknown') AS lang,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS new_post_count_state,
    uniqExactState(record_uri) AS active_post_count_state,
    uniqExactState(author_did) AS author_count_state,
    sumState(toUInt64(0)) AS interaction_count_state,
    uniqExactState(CAST(NULL AS Nullable(String))) AS responded_post_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY bucket_time, topic_id, lang;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_language_topic_interactions_minute
TO language_topic_minute AS
SELECT
    arrayJoin(subject_topic_ids) AS topic_id,
    subject_lang AS lang,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(0)) AS new_post_count_state,
    uniqExactState(subject_uri) AS active_post_count_state,
    uniqExactState(subject_author_did) AS author_count_state,
    sumState(toUInt64(1)) AS interaction_count_state,
    uniqExactState(if(
        interaction_type IN ('reply', 'quote'),
        CAST(subject_uri AS Nullable(String)),
        CAST(NULL AS Nullable(String))
    )) AS responded_post_count_state
FROM interaction_changes
WHERE operation = 'create'
GROUP BY bucket_time, topic_id, lang;
