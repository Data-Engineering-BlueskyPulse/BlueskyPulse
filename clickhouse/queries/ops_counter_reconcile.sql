-- Compare Kafka counter totals with processing tables (create-only alignment).
-- Parameters: {from:DateTime64(3, 'UTC')}, {to:DateTime64(3, 'UTC')}
WITH
    cc AS
    (
        SELECT
            collection,
            operation,
            interaction_type,
            sumIf(count, metric = 'record') AS records,
            sumIf(count, metric = 'interaction') AS interactions
        FROM counter_counts
        WHERE bucket >= {from:DateTime64(3, 'UTC')}
          AND bucket < {to:DateTime64(3, 'UTC')}
        GROUP BY collection, operation, interaction_type
    ),
    posts AS
    (
        SELECT operation, count() AS total
        FROM post_changes
        WHERE event_time >= {from:DateTime64(3, 'UTC')}
          AND event_time < {to:DateTime64(3, 'UTC')}
        GROUP BY operation
    ),
    ich AS
    (
        SELECT interaction_type, count() AS total
        FROM interaction_changes
        WHERE event_time >= {from:DateTime64(3, 'UTC')}
          AND event_time < {to:DateTime64(3, 'UTC')}
        GROUP BY interaction_type
    )
SELECT check_name, counter_side, processing_side, counter_side - processing_side AS delta
FROM
(
    SELECT
        'post_commits_create' AS check_name,
        (SELECT coalesce(sum(records), 0) FROM cc
         WHERE collection = 'app.bsky.feed.post' AND operation = 'create' AND interaction_type = '') AS counter_side,
        (SELECT coalesce(total, 0) FROM posts WHERE operation = 'create') AS processing_side
    UNION ALL
    SELECT
        'like_interactions',
        (SELECT coalesce(sum(interactions), 0) FROM cc
         WHERE interaction_type = 'like'),
        (SELECT coalesce(total, 0) FROM ich WHERE interaction_type = 'like')
    UNION ALL
    SELECT
        'repost_interactions',
        (SELECT coalesce(sum(interactions), 0) FROM cc
         WHERE interaction_type = 'repost'),
        (SELECT coalesce(total, 0) FROM ich WHERE interaction_type = 'repost')
    UNION ALL
    SELECT
        'reply_interactions',
        (SELECT coalesce(sum(interactions), 0) FROM cc
         WHERE interaction_type = 'reply'),
        (SELECT coalesce(total, 0) FROM ich WHERE interaction_type = 'reply')
    UNION ALL
    SELECT
        'quote_interactions',
        (SELECT coalesce(sum(interactions), 0) FROM cc
         WHERE interaction_type = 'quote'),
        (SELECT coalesce(total, 0) FROM ich WHERE interaction_type = 'quote')
    UNION ALL
    SELECT
        'malformed_payloads',
        (SELECT coalesce(sum(count), 0) FROM counter_counts
         WHERE bucket >= {from:DateTime64(3, 'UTC')} AND bucket < {to:DateTime64(3, 'UTC')} AND metric = 'malformed'),
        toUInt64(0)
)
ORDER BY check_name;