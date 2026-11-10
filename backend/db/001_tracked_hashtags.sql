-- Current processing allowlist; no event-time activation history.
CREATE TABLE IF NOT EXISTS tracked_hashtags
(
    hashtag text PRIMARY KEY CHECK (hashtag <> '' AND hashtag !~ '^#'),
    enabled boolean NOT NULL DEFAULT true
);
