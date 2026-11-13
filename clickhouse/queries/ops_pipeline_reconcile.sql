-- Reconciliation checks across pipeline stages and ClickHouse targets.
WITH
    pc AS
    (
        SELECT stage, collection, interaction_type, reason, sum(count) AS total
        FROM pipeline_counts FINAL
        WHERE window_start >= {from:DateTime64(3, 'UTC')}
          AND window_start < {to:DateTime64(3, 'UTC')}
        GROUP BY stage, collection, interaction_type, reason
    ),
    posts AS (SELECT count() AS total FROM post_changes WHERE event_time >= {from:DateTime64(3, 'UTC')} AND event_time < {to:DateTime64(3, 'UTC')}),
    interactions AS (SELECT count() AS total FROM interaction_changes WHERE event_time >= {from:DateTime64(3, 'UTC')} AND event_time < {to:DateTime64(3, 'UTC')})
SELECT
    check_name,
    lhs,
    rhs,
    lhs - rhs AS delta
FROM
(
    SELECT
        'collector_live_vs_processing' AS check_name,
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage = 'collector.published') AS lhs,
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage = 'processing.received') AS rhs
    UNION ALL
    SELECT
        'processing_posts',
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage = 'processing.received' AND collection = 'app.bsky.feed.post'),
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage = 'processing.posts_submitted')
    UNION ALL
    SELECT
        'interaction_candidates_vs_enrichment',
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage = 'processing.interaction_candidates'),
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage IN ('enrichment.published', 'enrichment.dropped'))
    UNION ALL
    SELECT
        'enrichment_vs_sink',
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage = 'enrichment.published'),
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage IN ('sink.stored', 'sink.malformed', 'sink.insert_failed'))
    UNION ALL
    SELECT
        'posts_submitted_vs_post_changes',
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage = 'processing.posts_submitted'),
        (SELECT total FROM posts)
    UNION ALL
    SELECT
        'sink_stored_vs_interaction_changes',
        (SELECT coalesce(sum(total), 0) FROM pc WHERE stage = 'sink.stored'),
        (SELECT total FROM interactions)
)
ORDER BY check_name;
