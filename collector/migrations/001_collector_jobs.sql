-- ============================================================================
-- BlueskyPulse Collector — job/task control-plane schema
-- Migration 001: initial tables
-- ============================================================================

BEGIN;

-- ── job ──────────────────────────────────────────────────────────────────────
-- One row per collection job (backfill or realtime).
CREATE TABLE IF NOT EXISTS job (
    id                  BIGSERIAL PRIMARY KEY,
    name                TEXT NOT NULL,
    job_type            TEXT NOT NULL CHECK (job_type IN ('backfill', 'realtime')),

    -- Flexible parameters: host, topic, collections, dids, kinds, after_seq, …
    params              JSONB NOT NULL DEFAULT '{}',

    -- Lifecycle state written by the worker.
    status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','planning','running','paused',
                                          'completed','failed','cancelled')),
    -- Desired state written by the CLI / UI (triggers pause/cancel).
    desired_state       TEXT NOT NULL DEFAULT 'running'
                        CHECK (desired_state IN ('running','paused','cancelled')),

    -- Backfill-specific planning progress.
    sealed_tip_seq      BIGINT,
    planned_through_seq BIGINT,

    -- Realtime resume cursor (last successfully published seq).
    cursor_seq          BIGINT,

    -- Aggregate counters (events, bytes, errors).
    stats               JSONB NOT NULL DEFAULT '{}',

    -- Error tracking.
    last_error          TEXT,
    attempts            INT  NOT NULL DEFAULT 0,
    max_attempts        INT  NOT NULL DEFAULT 8,

    -- Distributed lease (worker_id + expiry).
    lease_owner         TEXT,
    lease_expires_at    TIMESTAMPTZ,

    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS job_status_idx         ON job (status);
CREATE INDEX IF NOT EXISTS job_type_status_idx    ON job (job_type, status);
CREATE INDEX IF NOT EXISTS job_desired_state_idx  ON job (desired_state);

-- ── task ─────────────────────────────────────────────────────────────────────
-- One row per segment or block-range within a backfill job.
-- Realtime jobs have no tasks.
CREATE TABLE IF NOT EXISTS task (
    id              BIGSERIAL PRIMARY KEY,
    job_id          BIGINT NOT NULL REFERENCES job (id) ON DELETE CASCADE,

    -- Segment identity
    segment_name    TEXT     NOT NULL,
    segment_index   INT      NOT NULL,
    checksum        TEXT     NOT NULL,   -- 16-hex xxh3; used as ETag

    -- Download mode ('segment' = whole file, 'blocks' = block range)
    mode            TEXT     NOT NULL CHECK (mode IN ('segment', 'blocks')),
    block_first     INT,                -- NULL for mode='segment'
    block_last      INT,

    -- Seq bounds for exact filtering
    min_seq         BIGINT   NOT NULL,
    max_seq         BIGINT   NOT NULL,

    -- Lifecycle
    status          TEXT     NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','running','retry_wait','done','failed')),
    attempts        INT      NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ,
    last_error      TEXT,

    -- Lease
    lease_owner     TEXT,
    lease_expires_at TIMESTAMPTZ,

    -- Resume points
    bytes_downloaded BIGINT  NOT NULL DEFAULT 0,  -- for Range header
    last_published_seq BIGINT,                     -- skip rows already published

    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT task_unique_segment_block
        UNIQUE (job_id, segment_name, block_first)
);

CREATE INDEX IF NOT EXISTS task_job_status_idx ON task (job_id, status);
CREATE INDEX IF NOT EXISTS task_retry_idx      ON task (status, next_attempt_at)
    WHERE status = 'retry_wait';

-- ── job_log ───────────────────────────────────────────────────────────────────
-- Append-only audit log: state transitions, 429s, errors.
CREATE TABLE IF NOT EXISTS job_log (
    id          BIGSERIAL PRIMARY KEY,
    job_id      BIGINT NOT NULL REFERENCES job (id) ON DELETE CASCADE,
    task_id     BIGINT REFERENCES task (id) ON DELETE SET NULL,
    event_type  TEXT NOT NULL,  -- 'state_change','rate_limited','error','info'
    detail      JSONB NOT NULL DEFAULT '{}',
    logged_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS job_log_job_idx ON job_log (job_id, logged_at DESC);

-- ── rate_limit ────────────────────────────────────────────────────────────────
-- Per-host+key byte-quota state shared across all workers.
CREATE TABLE IF NOT EXISTS rate_limit (
    id                  BIGSERIAL PRIMARY KEY,
    host                TEXT NOT NULL,
    -- Null api_key_hash = no-auth host; otherwise sha256 prefix of key.
    api_key_hash        TEXT,
    blocked_until       TIMESTAMPTZ,
    burst_bytes         BIGINT NOT NULL DEFAULT 1000000000,   -- 1 GB
    refill_bytes_per_s  BIGINT NOT NULL DEFAULT 2000000,      -- 2 MB/s
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT rate_limit_host_key UNIQUE (host, api_key_hash)
);

-- ── worker ────────────────────────────────────────────────────────────────────
-- Heartbeat table so the UI can show live worker status.
CREATE TABLE IF NOT EXISTS worker (
    id              TEXT PRIMARY KEY,       -- e.g. hostname:pid
    capabilities    TEXT[] NOT NULL DEFAULT '{}',  -- ['backfill','realtime']
    heartbeat_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── updated_at triggers ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['job','task'] LOOP
        EXECUTE format(
            'CREATE OR REPLACE TRIGGER trg_%I_updated_at
             BEFORE UPDATE ON %I
             FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
    END LOOP;
END;
$$;

COMMIT;
