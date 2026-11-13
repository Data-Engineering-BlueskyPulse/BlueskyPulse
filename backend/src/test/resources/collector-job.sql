-- Stand-in for the collector's job table (collector/migrations/001_collector_jobs.sql).
CREATE TABLE IF NOT EXISTS job
(
    id                  BIGSERIAL PRIMARY KEY,
    name                TEXT NOT NULL,
    job_type            TEXT NOT NULL,
    params              JSONB NOT NULL DEFAULT '{}',
    status              TEXT NOT NULL DEFAULT 'pending',
    desired_state       TEXT NOT NULL DEFAULT 'running',
    cursor_seq          BIGINT,
    last_error          TEXT,
    lease_owner         TEXT,
    lease_expires_at    TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS task
(
    id                  BIGSERIAL PRIMARY KEY,
    job_id              BIGINT NOT NULL REFERENCES job (id) ON DELETE CASCADE,
    segment_name        TEXT,
    status              TEXT NOT NULL DEFAULT 'pending',
    last_error          TEXT,
    attempts            INT NOT NULL DEFAULT 0,
    next_attempt_at     TIMESTAMPTZ,
    bytes_downloaded    BIGINT NOT NULL DEFAULT 0,
    last_published_seq  BIGINT,
    lease_owner         TEXT,
    lease_expires_at    TIMESTAMPTZ,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
