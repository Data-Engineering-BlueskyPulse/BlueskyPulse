-- Use the corresponding _minute tables when local hour boundaries do not align with UTC hours.
SELECT
    bucket_time,
    sumMerge(new_post_count_state) AS new_post_count,
    sumMerge(interaction_count_state) AS interaction_count
FROM language_hour
WHERE lang = {lang:String}
    AND bucket_time >= {date_from:DateTime('UTC')}
    AND bucket_time < {date_to:DateTime('UTC')}
GROUP BY bucket_time
ORDER BY bucket_time
