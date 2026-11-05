-- Application-owned classification rules, independent of tracked hashtag labels.
CREATE TABLE IF NOT EXISTS topic_dictionary
(
    topic_id text PRIMARY KEY CHECK (topic_id ~ '^[a-z][a-z0-9_-]*$'),
    name text NOT NULL CHECK (btrim(name) <> ''),
    keywords text[] NOT NULL DEFAULT '{}',
    hashtags text[] NOT NULL DEFAULT '{}',
    enabled boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (cardinality(keywords) + cardinality(hashtags) > 0)
);
