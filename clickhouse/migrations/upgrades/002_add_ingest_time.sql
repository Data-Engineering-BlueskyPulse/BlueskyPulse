-- Historical rows have the type default (Unix epoch), not a fabricated ingestion timestamp.
ALTER TABLE post_changes ADD COLUMN IF NOT EXISTS ingest_time DateTime64(6, 'UTC');
ALTER TABLE interaction_changes ADD COLUMN IF NOT EXISTS ingest_time DateTime64(6, 'UTC');
ALTER TABLE post_watchlist_checks ADD COLUMN IF NOT EXISTS ingest_time DateTime64(6, 'UTC');
