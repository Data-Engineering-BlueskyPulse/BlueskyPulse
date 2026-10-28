"""
PostgreSQL data-access layer for jobs, tasks, rate-limits, and workers.
All async; uses psycopg3 connection pool.
"""
from __future__ import annotations

import hashlib
import os
import socket
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

# collector/src/bluesky_collector/jobs/repository.py → collector/migrations
_MIGRATIONS_DIR = Path(__file__).resolve().parents[3] / "migrations"


class JobRepository:
    """Thin DAO around the collector schema."""

    def __init__(self, pool: AsyncConnectionPool) -> None:
        self._pool = pool

    # ── factory ───────────────────────────────────────────────────────────────

    @classmethod
    async def connect(cls, dsn: str, min_size: int = 1, max_size: int = 10) -> "JobRepository":
        pool = AsyncConnectionPool(dsn, min_size=min_size, max_size=max_size, open=False)
        await pool.open()
        return cls(pool)

    async def close(self) -> None:
        await self._pool.close()

    # ── migrations ────────────────────────────────────────────────────────────

    @staticmethod
    async def run_migrations(dsn: str) -> None:
        """Apply all *.sql files in migrations/ in filename order."""
        import structlog
        log = structlog.get_logger()

        async with await psycopg.AsyncConnection.connect(dsn) as conn:
            await conn.execute("""
                CREATE TABLE IF NOT EXISTS _migration (
                    filename TEXT PRIMARY KEY,
                    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
                )
            """)
            await conn.commit()

            sql_files = sorted(_MIGRATIONS_DIR.glob("*.sql"))
            if not sql_files:
                log.warning(
                    "no migration files found",
                    directory=str(_MIGRATIONS_DIR),
                )
            for sql_file in sql_files:
                async with conn.cursor() as cur:
                    await cur.execute(
                        "SELECT 1 FROM _migration WHERE filename = %s", (sql_file.name,)
                    )
                    if await cur.fetchone():
                        log.debug("migration already applied", file=sql_file.name)
                        continue
                sql = sql_file.read_text()
                await conn.execute(sql)
                await conn.execute(
                    "INSERT INTO _migration (filename) VALUES (%s)", (sql_file.name,)
                )
                await conn.commit()
                log.info("applied migration", file=sql_file.name)

    # ── jobs ──────────────────────────────────────────────────────────────────

    async def create_job(self, *, name: str, job_type: str, params: dict) -> int:
        async with self._pool.connection() as conn:
            async with conn.cursor() as cur:
                await cur.execute(
                    """
                    INSERT INTO job (name, job_type, params)
                    VALUES (%s, %s, %s)
                    RETURNING id
                    """,
                    (name, job_type, psycopg.types.json.Jsonb(params)),
                )
                row = await cur.fetchone()
                assert row
                await conn.commit()
                return row[0]

    async def list_jobs(self) -> list[dict]:
        async with self._pool.connection() as conn:
            async with conn.cursor(row_factory=dict_row) as cur:
                await cur.execute(
                    "SELECT * FROM job ORDER BY id DESC LIMIT 200"
                )
                return await cur.fetchall()

    async def get_job(self, job_id: int) -> dict | None:
        async with self._pool.connection() as conn:
            async with conn.cursor(row_factory=dict_row) as cur:
                await cur.execute("SELECT * FROM job WHERE id = %s", (job_id,))
                return await cur.fetchone()

    async def set_desired_state(self, job_id: int, desired: str) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                "UPDATE job SET desired_state = %s WHERE id = %s",
                (desired, job_id),
            )
            await conn.commit()

    async def retry_job(self, job_id: int) -> None:
        """Reset failed tasks and set desired_state=running."""
        async with self._pool.connection() as conn:
            await conn.execute(
                """
                UPDATE task
                SET status = 'pending', attempts = 0, last_error = NULL,
                    next_attempt_at = NULL, bytes_downloaded = 0,
                    last_published_seq = NULL, lease_owner = NULL,
                    lease_expires_at = NULL
                WHERE job_id = %s AND status = 'failed'
                """,
                (job_id,),
            )
            await conn.execute(
                """
                UPDATE job
                SET status = 'running', desired_state = 'running',
                    last_error = NULL, attempts = 0
                WHERE id = %s
                """,
                (job_id,),
            )
            await conn.commit()

    async def update_job_status(
        self,
        job_id: int,
        *,
        status: str,
        last_error: str | None = None,
        cursor_seq: int | None = None,
        sealed_tip_seq: int | None = None,
        planned_through_seq: int | None = None,
        stats: dict | None = None,
    ) -> None:
        sets: list[str] = ["status = %(status)s"]
        params: dict[str, Any] = {"job_id": job_id, "status": status}

        if last_error is not None:
            sets.append("last_error = %(last_error)s")
            params["last_error"] = last_error
        if cursor_seq is not None:
            sets.append("cursor_seq = %(cursor_seq)s")
            params["cursor_seq"] = cursor_seq
        if sealed_tip_seq is not None:
            sets.append("sealed_tip_seq = %(sealed_tip_seq)s")
            params["sealed_tip_seq"] = sealed_tip_seq
        if planned_through_seq is not None:
            sets.append("planned_through_seq = %(planned_through_seq)s")
            params["planned_through_seq"] = planned_through_seq
        if stats is not None:
            sets.append("stats = %(stats)s")
            params["stats"] = psycopg.types.json.Jsonb(stats)

        sql = f"UPDATE job SET {', '.join(sets)} WHERE id = %(job_id)s"
        async with self._pool.connection() as conn:
            await conn.execute(sql, params)
            await conn.commit()

    async def claim_job(
        self,
        worker_id: str,
        job_types: list[str],
        lease_seconds: int,
    ) -> dict | None:
        """
        Atomically claim the oldest pending job of any requested type.
        Returns the claimed row or None.
        """
        async with self._pool.connection() as conn:
            async with conn.cursor(row_factory=dict_row) as cur:
                await cur.execute(
                    """
                    SELECT * FROM job
                    WHERE status IN ('pending', 'planning', 'running', 'paused')
                      AND desired_state = 'running'
                      AND job_type = ANY(%s)
                      AND (lease_owner IS NULL
                           OR lease_expires_at < now())
                    ORDER BY id
                    LIMIT 1
                    FOR UPDATE SKIP LOCKED
                    """,
                    (job_types,),
                )
                row = await cur.fetchone()
                if not row:
                    return None
                await cur.execute(
                    """
                    UPDATE job
                    SET lease_owner = %s,
                        lease_expires_at = now() + make_interval(secs => %s),
                        status = CASE WHEN status = 'pending' THEN 'running'
                                      WHEN status = 'paused'  THEN 'running'
                                      ELSE status END
                    WHERE id = %s
                    """,
                    (worker_id, lease_seconds, row["id"]),
                )
                await conn.commit()
                row["status"] = "running"
                return row

    async def heartbeat_job(
        self, job_id: int, worker_id: str, lease_seconds: int
    ) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                """
                UPDATE job
                SET lease_expires_at = now() + make_interval(secs => %s)
                WHERE id = %s AND lease_owner = %s
                """,
                (lease_seconds, job_id, worker_id),
            )
            await conn.commit()

    async def get_desired_state(self, job_id: int) -> str | None:
        async with self._pool.connection() as conn:
            async with conn.cursor() as cur:
                await cur.execute(
                    "SELECT desired_state FROM job WHERE id = %s", (job_id,)
                )
                row = await cur.fetchone()
                return row[0] if row else None

    # ── tasks ─────────────────────────────────────────────────────────────────

    async def insert_tasks(self, tasks: list[dict]) -> None:
        """Bulk-insert tasks (ON CONFLICT DO NOTHING for idempotency)."""
        async with self._pool.connection() as conn:
            async with conn.cursor() as cur:
                await cur.executemany(
                    """
                    INSERT INTO task
                        (job_id, segment_name, segment_index, checksum, mode,
                         block_first, block_last, min_seq, max_seq)
                    VALUES
                        (%(job_id)s, %(segment_name)s, %(segment_index)s,
                         %(checksum)s, %(mode)s, %(block_first)s, %(block_last)s,
                         %(min_seq)s, %(max_seq)s)
                    ON CONFLICT (job_id, segment_name, block_first) DO NOTHING
                    """,
                    tasks,
                )
            await conn.commit()

    async def list_tasks(self, job_id: int) -> list[dict]:
        async with self._pool.connection() as conn:
            async with conn.cursor(row_factory=dict_row) as cur:
                await cur.execute(
                    "SELECT * FROM task WHERE job_id = %s ORDER BY id",
                    (job_id,),
                )
                return await cur.fetchall()

    async def claim_task(
        self, job_id: int, worker_id: str, lease_seconds: int
    ) -> dict | None:
        """Claim the next pending/retry-ready task for a job."""
        async with self._pool.connection() as conn:
            async with conn.cursor(row_factory=dict_row) as cur:
                await cur.execute(
                    """
                    SELECT * FROM task
                    WHERE job_id = %s
                      AND status IN ('pending', 'retry_wait')
                      AND (status = 'pending'
                           OR next_attempt_at <= now())
                      AND (lease_owner IS NULL
                           OR lease_expires_at < now())
                    ORDER BY id
                    LIMIT 1
                    FOR UPDATE SKIP LOCKED
                    """,
                    (job_id,),
                )
                row = await cur.fetchone()
                if not row:
                    return None
                await cur.execute(
                    """
                    UPDATE task
                    SET status = 'running',
                        attempts = attempts + 1,
                        lease_owner = %s,
                        lease_expires_at = now() + make_interval(secs => %s)
                    WHERE id = %s
                    """,
                    (worker_id, lease_seconds, row["id"]),
                )
                await conn.commit()
                row["attempts"] += 1
                row["status"] = "running"
                return row

    async def complete_task(self, task_id: int, *, last_published_seq: int | None) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                """
                UPDATE task
                SET status = 'done',
                    last_published_seq = COALESCE(%s, last_published_seq),
                    lease_owner = NULL, lease_expires_at = NULL
                WHERE id = %s
                """,
                (last_published_seq, task_id),
            )
            await conn.commit()

    async def fail_task(
        self,
        task_id: int,
        *,
        error: str,
        retry_after_seconds: float | None = None,
        max_attempts: int = 8,
    ) -> None:
        """
        Mark task as failed or schedule it for retry.
        If attempts < max_attempts and retry_after_seconds is given, set retry_wait.
        """
        async with self._pool.connection() as conn:
            async with conn.cursor(row_factory=dict_row) as cur:
                await cur.execute(
                    "SELECT attempts FROM task WHERE id = %s", (task_id,)
                )
                row = await cur.fetchone()
                attempts = row["attempts"] if row else max_attempts

            if retry_after_seconds is not None and attempts < max_attempts:
                await conn.execute(
                    """
                    UPDATE task
                    SET status = 'retry_wait',
                        last_error = %s,
                        next_attempt_at = now() + make_interval(secs => %s),
                        lease_owner = NULL, lease_expires_at = NULL
                    WHERE id = %s
                    """,
                    (error, retry_after_seconds, task_id),
                )
            else:
                await conn.execute(
                    """
                    UPDATE task
                    SET status = 'failed',
                        last_error = %s,
                        lease_owner = NULL, lease_expires_at = NULL
                    WHERE id = %s
                    """,
                    (error, task_id),
                )
            await conn.commit()

    async def update_task_bytes(self, task_id: int, bytes_downloaded: int) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                "UPDATE task SET bytes_downloaded = %s WHERE id = %s",
                (bytes_downloaded, task_id),
            )
            await conn.commit()

    async def update_task_checksum(self, task_id: int, new_checksum: str) -> None:
        """Called when a segment was re-planned after compaction."""
        async with self._pool.connection() as conn:
            await conn.execute(
                "UPDATE task SET checksum = %s WHERE id = %s",
                (new_checksum, task_id),
            )
            await conn.commit()

    async def count_pending_tasks(self, job_id: int) -> int:
        async with self._pool.connection() as conn:
            async with conn.cursor() as cur:
                await cur.execute(
                    """
                    SELECT COUNT(*) FROM task
                    WHERE job_id = %s AND status NOT IN ('done', 'failed')
                    """,
                    (job_id,),
                )
                row = await cur.fetchone()
                return row[0] if row else 0

    # ── rate_limit ────────────────────────────────────────────────────────────

    async def set_blocked_until(
        self, host: str, api_key: str | None, blocked_until: datetime
    ) -> None:
        key_hash = (
            hashlib.sha256(api_key.encode()).hexdigest()[:16] if api_key else None
        )
        async with self._pool.connection() as conn:
            await conn.execute(
                """
                INSERT INTO rate_limit (host, api_key_hash, blocked_until)
                VALUES (%s, %s, %s)
                ON CONFLICT (host, api_key_hash)
                DO UPDATE SET blocked_until = EXCLUDED.blocked_until, updated_at = now()
                """,
                (host, key_hash, blocked_until),
            )
            await conn.commit()

    async def get_blocked_until(
        self, host: str, api_key: str | None
    ) -> datetime | None:
        key_hash = (
            hashlib.sha256(api_key.encode()).hexdigest()[:16] if api_key else None
        )
        async with self._pool.connection() as conn:
            async with conn.cursor() as cur:
                await cur.execute(
                    """
                    SELECT blocked_until FROM rate_limit
                    WHERE host = %s
                      AND (api_key_hash IS NOT DISTINCT FROM %s)
                      AND blocked_until > now()
                    """,
                    (host, key_hash),
                )
                row = await cur.fetchone()
                return row[0] if row else None

    # ── worker heartbeat ──────────────────────────────────────────────────────

    async def upsert_worker(self, worker_id: str, capabilities: list[str]) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                """
                INSERT INTO worker (id, capabilities)
                VALUES (%s, %s)
                ON CONFLICT (id) DO UPDATE
                SET capabilities = EXCLUDED.capabilities,
                    heartbeat_at = now()
                """,
                (worker_id, capabilities),
            )
            await conn.commit()

    async def heartbeat_worker(self, worker_id: str) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                "UPDATE worker SET heartbeat_at = now() WHERE id = %s", (worker_id,)
            )
            await conn.commit()

    # ── job_log ───────────────────────────────────────────────────────────────

    async def log_event(
        self,
        job_id: int,
        event_type: str,
        detail: dict,
        task_id: int | None = None,
    ) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                """
                INSERT INTO job_log (job_id, task_id, event_type, detail)
                VALUES (%s, %s, %s, %s)
                """,
                (job_id, task_id, event_type, psycopg.types.json.Jsonb(detail)),
            )
            await conn.commit()


# Module-level helper used by CLI's `db migrate` command.
async def run_migrations(dsn: str) -> None:
    await JobRepository.run_migrations(dsn)
