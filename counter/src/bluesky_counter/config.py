"""Counter configuration from the repository-root .env file."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import AnyHttpUrl, Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MODULE_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = MODULE_ROOT.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
        validate_default=True,
        populate_by_name=True,
    )

    kafka_bootstrap: str = Field(default="localhost:9094", min_length=1, validation_alias="KAFKA_BOOTSTRAP")
    kafka_topic_live: str = Field(
        default="bsky.raw.jetstream.live",
        pattern=r"^[A-Za-z0-9._-]+$",
        validation_alias="KAFKA_TOPIC_LIVE",
    )
    counter_group_id: str = Field(default="bluesky-counter", min_length=1)
    counter_auto_offset_reset: Literal["earliest", "latest"] = "earliest"
    counter_flush_seconds: float = Field(default=10.0, gt=0)
    counter_poll_timeout_seconds: float = Field(default=1.0, gt=0)

    clickhouse_url: AnyHttpUrl = Field(default="http://localhost:8123", validation_alias="CLICKHOUSE_URL")
    clickhouse_database: str = Field(
        default="bluesky",
        pattern=r"^[A-Za-z_][A-Za-z0-9_]*$",
        validation_alias="CLICKHOUSE_DB",
    )
    clickhouse_user: str = Field(default="bluesky", min_length=1, validation_alias="CLICKHOUSE_USER")
    clickhouse_password: SecretStr = Field(default="bluesky", validation_alias="CLICKHOUSE_PASSWORD")
    clickhouse_timeout_seconds: float = Field(default=30.0, gt=0)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    @model_validator(mode="after")
    def validate_urls(self) -> Settings:
        if self.clickhouse_url.username or self.clickhouse_url.password:
            raise ValueError("Use separate ClickHouse credentials, not URL credentials")
        return self