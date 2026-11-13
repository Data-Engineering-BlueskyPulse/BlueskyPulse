-- Parameterized summary of pipeline_counts for a time window.
-- Usage:
--   clickhouse-client --param_from='2026-01-01T00:00:00' --param_to='2026-01-02T00:00:00' \
--     --queries-file clickhouse/queries/ops_pipeline_counts.sql
SELECT
    stage,
    collection,
    operation,
    interaction_type,
    reason,
    sum(count) AS total
FROM pipeline_counts FINAL
WHERE window_start >= {from:DateTime64(3, 'UTC')}
  AND window_start < {to:DateTime64(3, 'UTC')}
GROUP BY ALL
ORDER BY stage, collection, operation, interaction_type, reason;
