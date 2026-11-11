-- One liveness row per processing stream; written by processing, read by the app.
CREATE TABLE IF NOT EXISTS pipeline_heartbeat
(
    component text PRIMARY KEY CHECK (component IN ('processing-source', 'processing-sink')),
    run_id text NOT NULL,
    state text NOT NULL CHECK (state IN ('running', 'stopped', 'failed')),
    started_at timestamptz NOT NULL,
    heartbeat_at timestamptz NOT NULL,
    last_batch_id bigint,
    last_batch_at timestamptz,
    last_batch_rows bigint,
    last_error text,
    last_error_at timestamptz,
    dropped_since_start bigint NOT NULL DEFAULT 0
);
