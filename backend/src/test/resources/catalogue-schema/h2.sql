-- H2 stand-in for backend/db/001-003: same columns, without the PostgreSQL-only checks.
CREATE TABLE IF NOT EXISTS public.tracked_hashtags
(
    hashtag varchar PRIMARY KEY,
    enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS public.topic_dictionary
(
    topic_id varchar PRIMARY KEY,
    name varchar NOT NULL,
    keywords varchar ARRAY NOT NULL DEFAULT ARRAY[],
    hashtags varchar ARRAY NOT NULL DEFAULT ARRAY[],
    enabled boolean NOT NULL DEFAULT true,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS public.watchlist_dictionary
(
    watchlist_id varchar PRIMARY KEY,
    name varchar NOT NULL,
    keywords varchar ARRAY NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);
