-- Counter jetstream summary for a time window (Grafana / CLI).
-- Parameters: {from:DateTime64(3, 'UTC')}, {to:DateTime64(3, 'UTC')}
SELECT
    collection,
    operation,
    sumIf(count, metric = 'record') AS jetstream_commits,
    sumIf(count, metric = 'interaction' AND interaction_type = 'like') AS interactions_like,
    sumIf(count, metric = 'interaction' AND interaction_type = 'repost') AS interactions_repost,
    sumIf(count, metric = 'interaction' AND interaction_type = 'reply') AS interactions_reply,
    sumIf(count, metric = 'interaction' AND interaction_type = 'quote') AS interactions_quote,
    sumIf(count, metric = 'interaction') AS interactions_total
FROM counter_counts
WHERE bucket >= {from:DateTime64(3, 'UTC')}
  AND bucket < {to:DateTime64(3, 'UTC')}
  AND collection IN ('app.bsky.feed.post', 'app.bsky.feed.like', 'app.bsky.feed.repost')
GROUP BY collection, operation
ORDER BY collection, operation;