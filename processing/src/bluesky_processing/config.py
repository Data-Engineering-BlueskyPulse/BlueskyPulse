"""Processing configuration, independent of the collector's environment file."""

from pathlib import Path
from typing import Literal

from pydantic import AnyHttpUrl, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MODULE_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=MODULE_ROOT / ".env",
        env_file_encoding="utf-8",
        env_prefix="PROCESSING_",
        extra="ignore",
        validate_default=True,
    )

    kafka_bootstrap: str = Field(default="localhost:9094", min_length=1)
    kafka_topic: str = Field(
        default="bsky.raw.jetstream.live", pattern=r"^[A-Za-z0-9._-]+$"
    )
    kafka_starting_offsets: Literal["latest", "earliest"] = "latest"
    kafka_max_offsets_per_trigger: int = Field(default=10000, gt=0)

    data_dir: Path = Path("data")
    checkpoint_dir: Path = Path("data/checkpoints")
    cache_dir: Path = Path(".cache")

    spark_master: str = "local[2]"
    spark_app_name: str = "blueskypulse-processing"
    spark_shuffle_partitions: int = Field(default=2, gt=0)

    clickhouse_url: AnyHttpUrl = AnyHttpUrl("http://localhost:8123")
    clickhouse_database: str = Field(default="bluesky", min_length=1)
    clickhouse_user: str = Field(default="bluesky", min_length=1)
    clickhouse_password: SecretStr = SecretStr("")

    @field_validator("data_dir", "checkpoint_dir", "cache_dir")
    @classmethod
    def resolve_path(cls, value: Path) -> Path:
        path = value.expanduser()
        return (path if path.is_absolute() else MODULE_ROOT / path).resolve()

    @model_validator(mode="after")
    def validate_locations(self) -> "Settings":
        if self.data_dir == self.checkpoint_dir or self.checkpoint_dir in self.data_dir.parents:
            raise ValueError("data_dir must not be inside checkpoint_dir")
        output = self.bronze_raw_dir
        checkpoint = self.bronze_checkpoint_dir
        if output == checkpoint or output in checkpoint.parents or checkpoint in output.parents:
            raise ValueError("Bronze output and checkpoint paths must not overlap")
        silver_output = self.silver_post_dir
        silver_checkpoint = self.silver_post_checkpoint_dir
        if (
            silver_output == silver_checkpoint
            or silver_output in silver_checkpoint.parents
            or silver_checkpoint in silver_output.parents
        ):
            raise ValueError("Silver output and checkpoint paths must not overlap")
        if self.silver_dir == self.checkpoint_dir or self.silver_dir in self.checkpoint_dir.parents:
            raise ValueError("checkpoint_dir must not be inside Silver output")
        if self.clickhouse_url.username or self.clickhouse_url.password:
            raise ValueError("Use separate ClickHouse credentials, not URL credentials")
        return self

    @property
    def bronze_dir(self) -> Path:
        return self.data_dir / "bronze"

    @property
    def silver_dir(self) -> Path:
        return self.data_dir / "silver"

    @property
    def bronze_raw_dir(self) -> Path:
        return self.bronze_dir / "jetstream"

    @property
    def bronze_checkpoint_dir(self) -> Path:
        return self.checkpoint_dir / "bronze-jetstream"

    @property
    def silver_post_dir(self) -> Path:
        return self.silver_dir / "post_changes"

    @property
    def silver_post_checkpoint_dir(self) -> Path:
        return self.checkpoint_dir / "silver-post-changes"

    def kafka_options(self) -> dict[str, str]:
        return {
            "kafka.bootstrap.servers": self.kafka_bootstrap,
            "subscribe": self.kafka_topic,
            "startingOffsets": self.kafka_starting_offsets,
            "failOnDataLoss": "true",
            "includeHeaders": "true",
            "maxOffsetsPerTrigger": str(self.kafka_max_offsets_per_trigger),
        }
