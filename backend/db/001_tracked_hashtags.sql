-- Each enable opens a new interval; disabling never removes history.
CREATE TABLE IF NOT EXISTS tracked_hashtag_intervals
(
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    hashtag text NOT NULL CHECK (hashtag <> '' AND hashtag !~ '^#'),
    effective_from timestamptz NOT NULL DEFAULT clock_timestamp(),
    effective_to timestamptz,
    CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE UNIQUE INDEX IF NOT EXISTS tracked_hashtag_one_open_interval
    ON tracked_hashtag_intervals (hashtag) WHERE effective_to IS NULL;
