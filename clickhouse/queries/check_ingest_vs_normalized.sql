-- Compare row counts in [from, to) by collector ingest_time between normalized tables
-- and their optional MV projections (*_check_counter). Delta should be 0 when all three
-- counter MVs are attached for the whole window; if MVs were detached, audit_rows lag.
SELECT 'post_changes' AS dataset,
       (SELECT count() FROM post_changes
        WHERE ingest_time >= {from:DateTime64(6, 'UTC')} AND ingest_time < {to:DateTime64(6, 'UTC')}) AS normalized_rows,
       (SELECT count() FROM post_changes_check_counter
        WHERE ingest_time >= {from:DateTime64(6, 'UTC')} AND ingest_time < {to:DateTime64(6, 'UTC')}) AS audit_rows
UNION ALL
SELECT 'interaction_changes',
       (SELECT count() FROM interaction_changes
        WHERE ingest_time >= {from:DateTime64(6, 'UTC')} AND ingest_time < {to:DateTime64(6, 'UTC')}),
       (SELECT count() FROM interaction_changes_check_counter
        WHERE ingest_time >= {from:DateTime64(6, 'UTC')} AND ingest_time < {to:DateTime64(6, 'UTC')})
UNION ALL
SELECT 'post_watchlist_checks',
       (SELECT count() FROM post_watchlist_checks
        WHERE ingest_time >= {from:DateTime64(6, 'UTC')} AND ingest_time < {to:DateTime64(6, 'UTC')}),
       (SELECT count() FROM post_watchlist_checks_check_counter
        WHERE ingest_time >= {from:DateTime64(6, 'UTC')} AND ingest_time < {to:DateTime64(6, 'UTC')});