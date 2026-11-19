-- Count stored audit rows in the collector ingestion interval [from, to), UTC.
SELECT 'post_changes' AS dataset, count() AS row_count,
       uniqExact(record_uri) AS distinct_activity_count
FROM post_changes_check_counter
WHERE ingest_time >= {from:DateTime64(6, 'UTC')}
  AND ingest_time < {to:DateTime64(6, 'UTC')}
UNION ALL
SELECT 'interaction_changes' AS dataset, count() AS row_count,
       uniqExact(tuple(source_record_uri, interaction_type)) AS distinct_activity_count
FROM interaction_changes_check_counter
WHERE ingest_time >= {from:DateTime64(6, 'UTC')}
  AND ingest_time < {to:DateTime64(6, 'UTC')}
UNION ALL
SELECT 'post_watchlist_checks' AS dataset, count() AS row_count,
       uniqExact(record_uri) AS distinct_activity_count
FROM post_watchlist_checks_check_counter
WHERE ingest_time >= {from:DateTime64(6, 'UTC')}
  AND ingest_time < {to:DateTime64(6, 'UTC')};
