SELECT
    bucket_time,
    lang,
    sumMerge(new_post_count_state) AS new_post_count,
    sumMerge(interaction_count_state) AS interaction_count
FROM language_topic_hour
WHERE topic_id = {topic_id:String}
    AND bucket_time >= {date_from:DateTime('UTC')}
    AND bucket_time < {date_to:DateTime('UTC')}
GROUP BY bucket_time, lang
ORDER BY bucket_time, lang
