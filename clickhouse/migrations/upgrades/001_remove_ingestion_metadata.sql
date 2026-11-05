-- Stop stream and enrichment writers before applying this upgrade.
-- Business rows, sorting keys, dedup settings and rollup tables stay in place.
ALTER TABLE post_changes
    DROP COLUMN IF EXISTS source,
    DROP COLUMN IF EXISTS ingest_mode,
    DROP COLUMN IF EXISTS job_id,
    DROP COLUMN IF EXISTS source_seq,
    DROP COLUMN IF EXISTS source_time,
    DROP COLUMN IF EXISTS source_witnessed_at,
    DROP COLUMN IF EXISTS collector_ingest_time,
    DROP COLUMN IF EXISTS kafka_topic,
    DROP COLUMN IF EXISTS kafka_partition,
    DROP COLUMN IF EXISTS kafka_offset,
    DROP COLUMN IF EXISTS kafka_timestamp,
    DROP COLUMN IF EXISTS ingested_at;

ALTER TABLE interaction_changes
    DROP COLUMN IF EXISTS kafka_topic,
    DROP COLUMN IF EXISTS kafka_partition,
    DROP COLUMN IF EXISTS kafka_offset;
