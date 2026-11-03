SELECT
    lang,
    sumMerge(new_post_count_state) AS new_post_count,
    uniqExactMerge(active_post_count_state) AS active_post_count,
    uniqExactMerge(author_count_state) AS active_authors,
    sumMerge(interaction_count_state) AS interaction_count,
    uniqExactMerge(responded_post_count_state) AS posts_with_response,
    toFloat64(interaction_count) / nullIf(active_post_count, 0) AS avg_interaction_per_active_post,
    toFloat64(posts_with_response) / nullIf(active_post_count, 0) AS response_rate
FROM language_topic_minute
WHERE topic_id = {topic_id:String}
    AND bucket_time >= {date_from:DateTime('UTC')}
    AND bucket_time < {date_to:DateTime('UTC')}
GROUP BY lang
ORDER BY interaction_count DESC, lang ASC
