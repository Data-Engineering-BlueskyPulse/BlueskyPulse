CREATE MATERIALIZED VIEW IF NOT EXISTS mv_post_changes_check_counter
TO post_changes_check_counter AS
SELECT record_uri, operation, ingest_time
FROM post_changes;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_interaction_changes_check_counter
TO interaction_changes_check_counter AS
SELECT source_record_uri, operation, interaction_type, ingest_time
FROM interaction_changes;

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_post_watchlist_checks_check_counter
TO post_watchlist_checks_check_counter AS
SELECT record_uri, ingest_time
FROM post_watchlist_checks;
