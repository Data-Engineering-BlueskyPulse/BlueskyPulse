SELECT hashtag, uniqExactMerge(active_post_count_state) AS active_post_count
FROM language_hashtag_minute
WHERE lang = {lang:String}
    AND bucket_time >= {date_from:DateTime('UTC')}
    AND bucket_time < {date_to:DateTime('UTC')}
GROUP BY hashtag
ORDER BY active_post_count DESC, hashtag ASC
LIMIT {top_n:UInt32}
