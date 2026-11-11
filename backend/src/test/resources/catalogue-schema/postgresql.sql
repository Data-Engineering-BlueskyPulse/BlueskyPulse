-- Test copy of backend/db/001-003, qualified with the public schema the pipeline uses.
CREATE TABLE IF NOT EXISTS public.tracked_hashtags
(
    hashtag text PRIMARY KEY CHECK (hashtag <> '' AND hashtag !~ '^#'),
    enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS public.topic_dictionary
(
    topic_id text PRIMARY KEY CHECK (topic_id ~ '^[a-z][a-z0-9_-]*$'),
    name text NOT NULL CHECK (btrim(name) <> ''),
    keywords text[] NOT NULL DEFAULT '{}',
    hashtags text[] NOT NULL DEFAULT '{}',
    enabled boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (cardinality(keywords) + cardinality(hashtags) > 0)
);
CREATE TABLE IF NOT EXISTS public.watchlist_dictionary
(
    watchlist_id text PRIMARY KEY CHECK (watchlist_id ~ '^[a-z][a-z0-9_-]*$'),
    name text NOT NULL CHECK (btrim(name) <> ''),
    keywords text[] NOT NULL CHECK (cardinality(keywords) > 0),
    enabled boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
