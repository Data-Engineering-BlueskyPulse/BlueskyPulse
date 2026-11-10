"""Load the current hashtag allowlist and freeze it for each processing batch."""

import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from bluesky_processing.snapshots import fingerprint, freeze_snapshot


def normalize_hashtag(value: str) -> str:
    tag = unicodedata.normalize("NFC", value.strip().removeprefix("#").lower())
    if not tag or tag.startswith("#") or any(char.isspace() for char in tag):
        raise ValueError("Hashtag must be a nonempty label without whitespace or a leading #")
    return tag


def timestamp_micros(value: str) -> int:
    instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if instant.tzinfo is None:
        raise ValueError("Tracking timestamps must include a timezone")
    delta = instant.astimezone(timezone.utc) - datetime(1970, 1, 1, tzinfo=timezone.utc)
    return (delta.days * 86400 + delta.seconds) * 1_000_000 + delta.microseconds


@dataclass(frozen=True)
class HashtagSnapshot:
    captured_at: str
    hashtags: tuple[str, ...]

    def as_dict(self) -> dict:
        return {"version": 2, "captured_at": self.captured_at, "hashtags": self.hashtags}

    @property
    def fingerprint(self) -> str:
        return fingerprint(self.as_dict())

    def labels(self) -> frozenset[str]:
        timestamp_micros(self.captured_at)
        if any(normalize_hashtag(tag) != tag for tag in self.hashtags):
            raise ValueError("Tracking snapshot contains a non-normalized hashtag")
        return frozenset(self.hashtags)


def filter_hashtags(tags: list[str], labels: frozenset[str]) -> list[str]:
    return [tag for tag in tags if tag in labels]


class HashtagStore:
    def __init__(self, settings):
        self.settings = settings

    def _connect(self):
        import psycopg

        return psycopg.connect(self.settings.postgres_dsn.get_secret_value(), connect_timeout=10)

    def initialize(self) -> None:
        from bluesky_processing.config import MODULE_ROOT

        migration = MODULE_ROOT.parent / "backend" / "db" / "001_tracked_hashtags.sql"
        if not migration.is_file():
            raise RuntimeError("Hashtag migration is missing; use the Compose backend/db mount")
        self._execute_migration(migration)

    def _execute_migration(self, migration: Path) -> None:
        import psycopg

        try:
            with self._connect() as conn:
                conn.execute(migration.read_text(encoding="utf-8"))
        except psycopg.Error:
            raise RuntimeError("Hashtag configuration initialization failed; inspect PostgreSQL logs") from None

    def set_enabled(self, value: str, enabled: bool) -> str:
        import psycopg

        tag = normalize_hashtag(value)
        try:
            with self._connect() as conn:
                conn.execute("""
                    INSERT INTO tracked_hashtags (hashtag, enabled) VALUES (%s, %s)
                    ON CONFLICT (hashtag) DO UPDATE SET enabled = EXCLUDED.enabled
                """, (tag, enabled))
        except psycopg.Error:
            raise RuntimeError("Hashtag configuration update failed; inspect PostgreSQL logs") from None
        return tag

    def snapshot(self) -> HashtagSnapshot:
        import psycopg

        try:
            with self._connect() as conn:
                # One statement gives both the timestamp and rows a consistent view.
                captured, rows = conn.execute("""
                    SELECT statement_timestamp(), COALESCE(
                        jsonb_agg(hashtag ORDER BY hashtag), '[]'::jsonb)
                    FROM tracked_hashtags WHERE enabled
                """).fetchone()
        except psycopg.Error:
            raise RuntimeError("Hashtag configuration read failed; inspect PostgreSQL logs") from None
        snapshot = HashtagSnapshot(captured.isoformat(), tuple(rows))
        snapshot.labels()
        return snapshot


def snapshot_for_batch(store: HashtagStore, checkpoint: Path, batch_id: int) -> HashtagSnapshot:
    path = checkpoint / "hashtag-snapshots" / f"{batch_id:020d}.json"
    saved = freeze_snapshot(path, lambda: store.snapshot().as_dict())
    if saved["version"] != 2:
        raise RuntimeError("Unsupported hashtag snapshot version")
    snapshot = HashtagSnapshot(saved["captured_at"], tuple(saved["hashtags"]))
    snapshot.labels()
    return snapshot
