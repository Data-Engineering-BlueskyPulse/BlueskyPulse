"""Topic dictionary snapshots and Unicode word/phrase or exact hashtag matching."""

import re
import unicodedata
from dataclasses import asdict, dataclass
from pathlib import Path

from bluesky_processing.hashtags import normalize_hashtag, timestamp_micros
from bluesky_processing.snapshots import fingerprint, freeze_snapshot


def validate_topic_id(value: str) -> str:
    if not re.fullmatch(r"[a-z][a-z0-9_-]*", value):
        raise ValueError("Topic ID must start with a lowercase letter and contain only a-z, 0-9, _ or -")
    return value


def normalize_keyword(value: str) -> str:
    keyword = " ".join(unicodedata.normalize("NFC", value.lower()).split())
    if not keyword:
        raise ValueError("Topic keywords must not be empty")
    return keyword


@dataclass(frozen=True)
class TopicRule:
    topic_id: str
    name: str
    keywords: tuple[str, ...] = ()
    hashtags: tuple[str, ...] = ()
    enabled: bool = True

    def validate(self) -> None:
        validate_topic_id(self.topic_id)
        if not self.name.strip() or not (self.keywords or self.hashtags):
            raise ValueError("Topics require a display name and at least one keyword or hashtag")
        if any(normalize_keyword(word) != word for word in self.keywords):
            raise ValueError("Topic snapshot contains a non-normalized keyword")
        if any(normalize_hashtag(tag) != tag for tag in self.hashtags):
            raise ValueError("Topic snapshot contains a non-normalized hashtag")


def keyword_pattern(keyword: str):
    return re.compile(r"(?<!\w)" + r"\s+".join(
        re.escape(token) for token in keyword.split()
    ) + r"(?!\w)")


def compile_topics(rules: tuple[TopicRule, ...]) -> list:
    compiled = []
    for rule in sorted(rules, key=lambda item: item.topic_id):
        rule.validate()
        if rule.enabled:
            patterns = tuple(keyword_pattern(keyword) for keyword in rule.keywords)
            compiled.append((rule.topic_id, patterns, frozenset(rule.hashtags)))
    return compiled


def match_topics(text_match: str | None, full_hashtags: list[str], compiled: list) -> list[str]:
    tags = set(full_hashtags)
    return [topic_id for topic_id, patterns, rule_tags in compiled
            if tags.intersection(rule_tags) or any(pattern.search(text_match or "") for pattern in patterns)]


@dataclass(frozen=True)
class TopicSnapshot:
    captured_at: str
    topics: tuple[TopicRule, ...]

    def as_dict(self) -> dict:
        return {"version": 1, "captured_at": self.captured_at,
                "topics": [asdict(rule) for rule in self.topics]}

    @property
    def fingerprint(self) -> str:
        return fingerprint(self.as_dict())

    def compile(self) -> list:
        timestamp_micros(self.captured_at)
        return compile_topics(self.topics)


class TopicStore:
    def __init__(self, settings):
        self.settings = settings

    def _connect(self):
        import psycopg

        return psycopg.connect(self.settings.postgres_dsn.get_secret_value(), connect_timeout=10)

    def initialize(self) -> None:
        import psycopg
        from bluesky_processing.config import MODULE_ROOT

        path = MODULE_ROOT.parent / "backend" / "db" / "002_topic_dictionary.sql"
        if not path.is_file():
            raise RuntimeError("Topic migration is missing; use the Compose backend/db mount")
        try:
            with self._connect() as conn:
                conn.execute(path.read_text(encoding="utf-8"))
        except psycopg.Error:
            raise RuntimeError("Topic initialization failed; inspect PostgreSQL logs") from None

    def upsert(self, topic_id: str, name: str, keywords=(), hashtags=()) -> None:
        import psycopg

        rule = TopicRule(validate_topic_id(topic_id), name.strip(),
                         tuple(sorted({normalize_keyword(word) for word in keywords})),
                         tuple(sorted({normalize_hashtag(tag) for tag in hashtags})))
        rule.validate()
        try:
            with self._connect() as conn:
                conn.execute("""
                    INSERT INTO topic_dictionary (topic_id, name, keywords, hashtags)
                    VALUES (%s, %s, %s, %s)
                    ON CONFLICT (topic_id) DO UPDATE SET name = EXCLUDED.name,
                        keywords = EXCLUDED.keywords, hashtags = EXCLUDED.hashtags,
                        updated_at = clock_timestamp()
                """, (rule.topic_id, rule.name, list(rule.keywords), list(rule.hashtags)))
        except psycopg.Error:
            raise RuntimeError("Topic update failed; inspect PostgreSQL logs") from None

    def set_enabled(self, topic_id: str, enabled: bool) -> None:
        import psycopg

        validate_topic_id(topic_id)
        try:
            with self._connect() as conn:
                row = conn.execute("""
                    UPDATE topic_dictionary SET enabled = %s, updated_at = clock_timestamp()
                    WHERE topic_id = %s RETURNING topic_id
                """, (enabled, topic_id)).fetchone()
                if row is None:
                    raise ValueError("Unknown topic ID")
        except psycopg.Error:
            raise RuntimeError("Topic update failed; inspect PostgreSQL logs") from None

    def snapshot(self) -> TopicSnapshot:
        import psycopg

        try:
            with self._connect() as conn:
                captured, rows = conn.execute("""
                    SELECT statement_timestamp(), COALESCE(jsonb_agg(jsonb_build_object(
                        'topic_id', topic_id, 'name', name, 'keywords', keywords,
                        'hashtags', hashtags, 'enabled', enabled) ORDER BY topic_id), '[]'::jsonb)
                    FROM topic_dictionary
                """).fetchone()
        except psycopg.Error:
            raise RuntimeError("Topic read failed; inspect PostgreSQL logs") from None
        snapshot = TopicSnapshot(captured.isoformat(), tuple(
            TopicRule(row["topic_id"], row["name"], tuple(row["keywords"]), tuple(row["hashtags"]), row["enabled"])
            for row in rows))
        snapshot.compile()
        return snapshot


def topic_snapshot_for_batch(store: TopicStore, checkpoint: Path, batch_id: int) -> TopicSnapshot:
    path = checkpoint / "topic-snapshots" / f"{batch_id:020d}.json"
    payload = freeze_snapshot(path, lambda: store.snapshot().as_dict())
    if payload["version"] != 1:
        raise RuntimeError("Unsupported topic snapshot version")
    snapshot = TopicSnapshot(payload["captured_at"], tuple(
        TopicRule(row["topic_id"], row["name"], tuple(row["keywords"]), tuple(row["hashtags"]), row["enabled"])
        for row in payload["topics"]))
    snapshot.compile()
    return snapshot
