-- Stand-in for the pipeline tables the status API reads: the columns it uses, nothing more.
CREATE TABLE IF NOT EXISTS public.job
(
    id bigint PRIMARY KEY,
    job_type varchar NOT NULL,
    status varchar NOT NULL,
    desired_state varchar NOT NULL DEFAULT 'running',
    lease_expires_at timestamp with time zone,
    last_error varchar,
    updated_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS public.pipeline_heartbeat
(
    component varchar PRIMARY KEY,
    run_id varchar NOT NULL,
    state varchar NOT NULL,
    started_at timestamp with time zone NOT NULL,
    heartbeat_at timestamp with time zone NOT NULL,
    last_batch_id bigint,
    last_batch_at timestamp with time zone,
    last_batch_rows bigint,
    last_error varchar,
    last_error_at timestamp with time zone,
    dropped_since_start bigint NOT NULL DEFAULT 0
);
