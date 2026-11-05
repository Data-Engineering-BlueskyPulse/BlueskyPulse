"""Batch-frozen watchlists and Unicode word/phrase matching for BR2."""

import re
from dataclasses import asdict, dataclass
from pathlib import Path

from bluesky_processing.hashtags import timestamp_micros
from bluesky_processing.topics import normalize_keyword, keyword_pattern
from bluesky_processing.snapshots import fingerprint, freeze_snapshot


def validate_watchlist_id(value: str) -> str:
    if not re.fullmatch(r"[a-z][a-z0-9_-]*", value):
        raise ValueError("Watchlist ID must start with a lowercase letter and contain only a-z, 0-9, _ or -")
    return value


@dataclass(frozen=True)
class WatchlistRule:
    watchlist_id: str
    name: str
    keywords: tuple[str, ...] = ()
    enabled: bool = True

    def validate(self) -> None:
        validate_watchlist_id(self.watchlist_id)
        if not self.name.strip() or not self.keywords:
            raise ValueError("Watchlists require a display name and at least one keyword")
        if any(normalize_keyword(word) != word for word in self.keywords):
            raise ValueError("Watchlist snapshot contains a non-normalized keyword")


def compile_watchlists(rules: tuple[WatchlistRule, ...]) -> list:
    compiled = []
    for rule in sorted(rules, key=lambda item: item.watchlist_id):
        rule.validate()
        if rule.enabled:
            patterns = tuple((keyword, keyword_pattern(keyword)) for keyword in rule.keywords)
            compiled.append((rule.watchlist_id, patterns))
    return compiled


def match_watchlists(text_match: str | None, compiled: list) -> list:
    matches = []
    for watchlist_id, patterns in compiled:
        keywords = sorted({keyword for keyword, pattern in patterns if pattern.search(text_match or "")})
        if keywords:
            matches.append((watchlist_id, keywords))
    return matches


@dataclass(frozen=True)
class WatchlistSnapshot:
    captured_at: str
    watchlists: tuple[WatchlistRule, ...]

    def as_dict(self) -> dict:
        return {"version": 1, "captured_at": self.captured_at,
                "watchlists": [asdict(rule) for rule in self.watchlists]}

    @property
    def fingerprint(self) -> str:
        return fingerprint(self.as_dict())

    def compile(self) -> list:
        timestamp_micros(self.captured_at)
        return compile_watchlists(self.watchlists)


class WatchlistStore:
    def __init__(self, settings):
        self.settings = settings

    def _connect(self):
        import psycopg

        return psycopg.connect(self.settings.postgres_dsn.get_secret_value(), connect_timeout=10)

    def initialize(self) -> None:
        import psycopg
        from bluesky_processing.config import MODULE_ROOT

        path = MODULE_ROOT.parent / "backend" / "db" / "003_watchlist_dictionary.sql"
        if not path.is_file():
            raise RuntimeError("Watchlist migration is missing; use the Compose backend/db mount")
        try:
            with self._connect() as conn:
                conn.execute(path.read_text(encoding="utf-8"))
        except psycopg.Error:
            raise RuntimeError("Watchlist initialization failed; inspect PostgreSQL logs") from None

    def upsert(self, watchlist_id: str, name: str, keywords=()) -> None:
        import psycopg

        rule = WatchlistRule(validate_watchlist_id(watchlist_id), name.strip(),
                         tuple(sorted({normalize_keyword(word) for word in keywords})))
        rule.validate()
        try:
            with self._connect() as conn:
                conn.execute("""
                    INSERT INTO watchlist_dictionary (watchlist_id, name, keywords)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (watchlist_id) DO UPDATE SET name = EXCLUDED.name,
                        keywords = EXCLUDED.keywords,
                        updated_at = clock_timestamp()
                """, (rule.watchlist_id, rule.name, list(rule.keywords)))
        except psycopg.Error:
            raise RuntimeError("Watchlist update failed; inspect PostgreSQL logs") from None

    def set_enabled(self, watchlist_id: str, enabled: bool) -> None:
        import psycopg

        validate_watchlist_id(watchlist_id)
        try:
            with self._connect() as conn:
                row = conn.execute("""
                    UPDATE watchlist_dictionary SET enabled = %s, updated_at = clock_timestamp()
                    WHERE watchlist_id = %s RETURNING watchlist_id
                """, (enabled, watchlist_id)).fetchone()
                if row is None:
                    raise ValueError("Unknown watchlist ID")
        except psycopg.Error:
            raise RuntimeError("Watchlist update failed; inspect PostgreSQL logs") from None

    def snapshot(self) -> WatchlistSnapshot:
        import psycopg

        try:
            with self._connect() as conn:
                captured, rows = conn.execute("""
                    SELECT statement_timestamp(), COALESCE(jsonb_agg(jsonb_build_object(
                        'watchlist_id', watchlist_id, 'name', name, 'keywords', keywords,
                        'enabled', enabled) ORDER BY watchlist_id), '[]'::jsonb)
                    FROM watchlist_dictionary
                """).fetchone()
        except psycopg.Error:
            raise RuntimeError("Watchlist read failed; inspect PostgreSQL logs") from None
        snapshot = WatchlistSnapshot(captured.isoformat(), tuple(
            WatchlistRule(row["watchlist_id"], row["name"], tuple(row["keywords"]), row["enabled"])
            for row in rows))
        snapshot.compile()
        return snapshot


def watchlist_snapshot_for_batch(store: WatchlistStore, checkpoint: Path, batch_id: int) -> WatchlistSnapshot:
    path = checkpoint / "watchlist-snapshots" / f"{batch_id:020d}.json"
    payload = freeze_snapshot(path, lambda: store.snapshot().as_dict())
    if payload["version"] != 1:
        raise RuntimeError("Unsupported watchlist snapshot version")
    snapshot = WatchlistSnapshot(payload["captured_at"], tuple(
        WatchlistRule(row["watchlist_id"], row["name"], tuple(row["keywords"]), row["enabled"])
        for row in payload["watchlists"]))
    snapshot.compile()
    return snapshot
