"""
Application configuration read from environment variables (and .env if present).
All settings can also be overridden via constructor kwargs for tests.
"""
from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

# Repo-root .env, so the CLI works when launched from collector/.
_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(_ENV_FILE) if _ENV_FILE.exists() else ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ── Jetstream ──────────────────────────────────────────────────────────────
    jetstream_api_key: str = ""
    jetstream_host: str = "jetstream.us-west.bsky.network"

    # ── Kafka ──────────────────────────────────────────────────────────────────
    kafka_bootstrap: str = "localhost:9092"
    kafka_topic_live: str = "bsky.raw.jetstream.live"
    kafka_topic_backfill: str = "bsky.raw.jetstream.backfill"
    kafka_topic_dlq: str = "bsky.raw.jetstream.dlq"

    # ── PostgreSQL ─────────────────────────────────────────────────────────────
    postgres_dsn: str = "postgresql://bluesky:bluesky@localhost:5432/bluesky"

    # ── Worker ─────────────────────────────────────────────────────────────────
    worker_types: str = "backfill,realtime"
    worker_concurrency: int = 4
    worker_lease_seconds: int = 60
    worker_poll_interval: float = 2.0  # seconds between job-poll cycles

    # ── Staging ────────────────────────────────────────────────────────────────
    # Partial download files are kept here for Range-resume.
    staging_dir: Path = Path("data/staging")

    # ── ClickHouse (pipeline_counts) ───────────────────────────────────────────
    clickhouse_url: str = ""
    clickhouse_database: str = "bluesky"
    clickhouse_user: str = "bluesky"
    clickhouse_password: SecretStr = SecretStr("bluesky")
    clickhouse_timeout_seconds: float = 30.0
    counts_flush_seconds: float = 60.0

    # ── Logging ────────────────────────────────────────────────────────────────
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    @property
    def worker_type_list(self) -> list[str]:
        return [t.strip() for t in self.worker_types.split(",") if t.strip()]


# Module-level singleton; import this everywhere.
settings = Settings()
