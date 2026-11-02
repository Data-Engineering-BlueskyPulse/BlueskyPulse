-- Application-owned BR2 watchlists. Editing rules affects new batches only.
CREATE TABLE IF NOT EXISTS watchlist_dictionary
(
    watchlist_id text PRIMARY KEY CHECK (watchlist_id ~ '^[a-z][a-z0-9_-]*$'),
    name text NOT NULL CHECK (btrim(name) <> ''),
    keywords text[] NOT NULL CHECK (cardinality(keywords) > 0),
    enabled boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
