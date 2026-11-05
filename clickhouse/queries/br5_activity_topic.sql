-- Use the corresponding _minute tables when local hour boundaries do not align with UTC hours.
SELECT
    bucket_time,
    sum(new_post_count) AS new_post_count,
    sum(interaction_count) AS interaction_count
FROM
(
    SELECT
        bucket_time,
        sumMerge(post_count_state) AS new_post_count,
        toUInt64(0) AS interaction_count
    FROM topic_hour
    WHERE topic_id = {topic_id:String}
        AND bucket_time >= {date_from:DateTime('UTC')}
        AND bucket_time < {date_to:DateTime('UTC')}
    GROUP BY bucket_time

    UNION ALL

    SELECT
        bucket_time,
        toUInt64(0) AS new_post_count,
        sumMerge(interaction_count_state) AS interaction_count
    FROM post_interaction_by_topic_hour
    WHERE topic_id = {topic_id:String}
        AND bucket_time >= {date_from:DateTime('UTC')}
        AND bucket_time < {date_to:DateTime('UTC')}
    GROUP BY bucket_time
)
GROUP BY bucket_time
ORDER BY bucket_time
