SELECT
    author_did,
    sumMerge(new_post_count_state) AS new_post_count,
    sumMerge(interaction_count_state) AS interaction_count,
    uniqExactMerge(engager_count_state) AS distinct_engagers
FROM author_topic_minute
WHERE topic_id = {topic_id:String}
    AND bucket_time >= {date_from:DateTime('UTC')}
    AND bucket_time < {date_to:DateTime('UTC')}
GROUP BY author_did
ORDER BY distinct_engagers DESC, author_did ASC
LIMIT {top_n:UInt32}
