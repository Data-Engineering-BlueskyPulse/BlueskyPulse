ALTER TABLE post_changes ADD INDEX IF NOT EXISTS idx_hashtags hashtags TYPE bloom_filter(0.01) GRANULARITY 1;
ALTER TABLE post_changes ADD INDEX IF NOT EXISTS idx_topic_ids topic_ids TYPE bloom_filter(0.01) GRANULARITY 1;
