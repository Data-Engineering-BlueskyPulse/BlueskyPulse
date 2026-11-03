-- Use the corresponding _hour table for windows aligned to full UTC hours.
SELECT
    subject_uri,
    sumMergeIf(interaction_count_state, interaction_type = 'like') AS likes,
    sumMergeIf(interaction_count_state, interaction_type = 'repost') AS reposts,
    sumMergeIf(interaction_count_state, interaction_type = 'reply') AS replies,
    sumMergeIf(interaction_count_state, interaction_type = 'quote') AS quotes,
    likes + reposts + replies + quotes AS score
FROM post_interaction_by_topic_minute
WHERE bucket_time >= {date_from:DateTime('UTC')}
    AND bucket_time < {date_to:DateTime('UTC')}
    AND topic_id = {topic_id:String}
GROUP BY subject_uri
ORDER BY score DESC, subject_uri ASC
LIMIT {top_n:UInt32}
