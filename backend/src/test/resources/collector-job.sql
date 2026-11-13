-- Stand-in for the collector's job table (collector/migrations/001_collector_jobs.sql): only the
-- columns the pipeline status API reads. The pipeline's own tables come from backend/db.
CREATE TABLE IF NOT EXISTS job
(
    id bigint PRIMARY KEY,
    job_type text NOT NULL,
    status text NOT NULL,
    desired_state text NOT NULL DEFAULT 'running',
    lease_expires_at timestamp with time zone,
    last_error text,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);
