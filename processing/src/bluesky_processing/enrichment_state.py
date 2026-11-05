"""Local single-host recovery state; canonical full metadata and a durable outbox."""

import json
import sqlite3
import time
from contextlib import contextmanager
from uuid import uuid4

from bluesky_processing.snapshots import fingerprint


class EnrichmentState:
    def __init__(self, settings):
        self.settings = settings
        self.directory = settings.data_dir / "enrichment"
        self.directory.mkdir(parents=True, exist_ok=True)
        self.path = self.directory / "state.sqlite3"
        binding = fingerprint({"version": 1, "kafka_bootstrap": settings.kafka_bootstrap,
                               "kafka_topic": settings.kafka_topic, "clickhouse_url": str(settings.clickhouse_url),
                               "clickhouse_database": settings.clickhouse_database,
                               "postgres_dsn": settings.postgres_dsn.get_secret_value()})
        with self.connect() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS binding (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS metadata (uri TEXT PRIMARY KEY, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS staged_batches (id TEXT PRIMARY KEY);
                CREATE TABLE IF NOT EXISTS pending (
                    id TEXT PRIMARY KEY, subject_uri TEXT NOT NULL, payload TEXT NOT NULL,
                    tracking TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
                    attempted_at REAL NOT NULL DEFAULT 0, queued_at REAL NOT NULL);
                CREATE INDEX IF NOT EXISTS pending_subject ON pending(status, subject_uri);
                CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS control (key TEXT PRIMARY KEY, value REAL NOT NULL);
            """)
            conn.execute("INSERT OR IGNORE INTO binding VALUES (1, ?)", (binding,))
            if conn.execute("SELECT value FROM binding").fetchone()[0] != binding:
                raise RuntimeError("Enrichment state belongs to a different source, target or configuration database")

    @contextmanager
    def connect(self):
        conn = sqlite3.connect(self.path, timeout=30)
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=FULL")
            with conn:
                yield conn
        finally:
            conn.close()

    def remember(self, values: list[dict]) -> dict:
        result = {}
        with self.connect() as conn:
            for value in values:
                uri = value["record_uri"]
                conn.execute("INSERT OR IGNORE INTO metadata VALUES (?, ?)", (uri, json.dumps(value)))
                result[uri] = json.loads(conn.execute("SELECT payload FROM metadata WHERE uri=?", (uri,)).fetchone()[0])
        return result

    def lookup(self, uris: list[str]) -> dict:
        with self.connect() as conn:
            return {uri: json.loads(row[0]) for uri in uris
                    if (row := conn.execute("SELECT payload FROM metadata WHERE uri=?", (uri,)).fetchone())}

    def stage(self, batch_key: str, rows: list[dict], tracking: dict) -> None:
        with self.connect() as conn:
            if conn.execute("SELECT 1 FROM staged_batches WHERE id=?", (batch_key,)).fetchone():
                return
            for row in rows:
                key = fingerprint({"batch": batch_key, "topic": row["kafka_topic"],
                                   "partition": row["kafka_partition"], "offset": row["kafka_offset"],
                                   "type": row["interaction_type"]})
                conn.execute("INSERT INTO pending(id,subject_uri,payload,tracking,queued_at) VALUES (?,?,?,?,?)",
                             (key, row["subject_uri"], json.dumps(row), json.dumps(tracking), time.time()))
            conn.execute("INSERT INTO staged_batches VALUES (?)", (batch_key,))

    def work_due(self, interval: float) -> bool:
        cutoff = time.time() - interval
        with self.connect() as conn:
            if conn.execute("SELECT 1 FROM outbox LIMIT 1").fetchone():
                return True
            ready, missing, oldest = conn.execute("""
                SELECT count(DISTINCT CASE WHEN m.uri IS NOT NULL THEN p.subject_uri END),
                       count(DISTINCT CASE WHEN m.uri IS NULL THEN p.subject_uri END), min(p.queued_at)
                FROM pending p LEFT JOIN metadata m ON p.subject_uri=m.uri
                WHERE p.status='pending' AND (m.uri IS NOT NULL OR p.attempted_at <= ?)
            """, (cutoff,)).fetchone()
            return bool(ready or missing >= 25 or (oldest is not None and oldest <= cutoff))

    def waiting_uris(self, limit: int, *, force: bool = True) -> list[str]:
        # Rotate unresolved URIs so a large missing set cannot starve later arrivals.
        with self.connect() as conn:
            cutoff = time.time() if force else time.time() - self.settings.enrichment_interval_seconds
            rows = conn.execute("SELECT p.subject_uri FROM pending p LEFT JOIN metadata m ON p.subject_uri=m.uri "
                                "WHERE p.status='pending' AND (m.uri IS NOT NULL OR p.attempted_at<=?) "
                                "GROUP BY p.subject_uri ORDER BY min(p.attempted_at), min(p.rowid) LIMIT ?",
                                (cutoff, limit)).fetchall()
            conn.executemany("UPDATE pending SET attempted_at=? WHERE subject_uri=? AND status='pending'",
                             [(time.time(), uri) for (uri,) in rows])
            return [row[0] for row in rows]

    def pending_rows(self, uris: list[str], limit: int) -> list:
        if not uris:
            return []
        with self.connect() as conn:
            rows = conn.execute(f"SELECT id,payload,tracking FROM pending WHERE status='pending' "
                                f"AND subject_uri IN ({','.join('?' for _ in uris)}) ORDER BY id LIMIT ?",
                                (*uris, limit)).fetchall()
        return [(key, json.loads(payload), json.loads(tracking)) for key, payload, tracking in rows]

    def save_outbox(self, entries: list, chunk_size: int) -> None:
        with self.connect() as conn:
            for start in range(0, len(entries), chunk_size):
                chunk = entries[start:start + chunk_size]
                conn.execute("INSERT INTO outbox VALUES (?,?)", (uuid4().hex, json.dumps(chunk)))
                conn.executemany("UPDATE pending SET status='ready' WHERE id=?", [(key,) for key, _ in chunk])

    def outboxes(self) -> list:
        with self.connect() as conn:
            return [(key, json.loads(payload)) for key, payload in conn.execute("SELECT id,payload FROM outbox ORDER BY rowid")]

    def acknowledge(self, outbox_id: str, entries: list) -> None:
        with self.connect() as conn:
            conn.executemany("DELETE FROM pending WHERE id=?", [(key,) for key, _ in entries])
            conn.execute("DELETE FROM outbox WHERE id=?", (outbox_id,))

    def counts(self) -> dict:
        with self.connect() as conn:
            return {"pending_interactions": conn.execute("SELECT count(*) FROM pending").fetchone()[0],
                    "pending_uris": conn.execute("SELECT count(DISTINCT subject_uri) FROM pending").fetchone()[0],
                    "cached_posts": conn.execute("SELECT count(*) FROM metadata").fetchone()[0],
                    "outbox_chunks": conn.execute("SELECT count(*) FROM outbox").fetchone()[0]}

    def retry_after(self) -> float:
        with self.connect() as conn:
            row = conn.execute("SELECT value FROM control WHERE key='retry_after'").fetchone()
            return row[0] if row else 0

    def defer_until(self, instant: float) -> None:
        with self.connect() as conn:
            conn.execute("INSERT INTO control VALUES ('retry_after',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                         (instant,))


    def reserve_request(self) -> float:
        with self.connect() as conn:
            row = conn.execute("SELECT value FROM control WHERE key='last_request'").fetchone()
            now = time.time()
            reserved = max(now, (row[0] if row else 0) + self.settings.appview_min_request_interval_seconds)
            conn.execute("INSERT INTO control VALUES ('last_request',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                         (reserved,))
            return max(0, reserved - now)
