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
    kafka_topic String,
    kafka_partition Int32,
    kafka_offset Int64
)
ENGINE = MergeTree
ORDER BY (source_record_uri, interaction_type, event_time)
SETTINGS non_replicated_deduplication_window = 10000;
