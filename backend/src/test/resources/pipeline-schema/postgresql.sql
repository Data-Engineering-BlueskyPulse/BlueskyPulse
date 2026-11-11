-- PostgreSQL stand-in (the collector owns job and worker) for the pipeline tables the status API reads: the columns it uses, nothing more.
CREATE TABLE IF NOT EXISTS public.job
(
    id bigint PRIMARY KEY,
    job_type text NOT NULL,
    status text NOT NULL,
    desired_state text NOT NULL DEFAULT 'running',
    lease_expires_at timestamp with time zone,
    last_error text,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS public.pipeline_heartbeat
(
    component text PRIMARY KEY,
    run_id text NOT NULL,
    state text NOT NULL,
    started_at timestamp with time zone NOT NULL,
    heartbeat_at timestamp with time zone NOT NULL,
    last_batch_id bigint,
    last_batch_at timestamp with time zone,
    last_batch_rows bigint,
    last_error text,
    last_error_at timestamp with time zone,
    dropped_since_start bigint NOT NULL DEFAULT 0
);
