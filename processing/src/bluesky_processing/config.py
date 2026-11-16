"""Processing configuration from the shared repository-root environment file."""

from pathlib import Path

from pydantic import AnyHttpUrl, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

MODULE_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = MODULE_ROOT.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        env_prefix="PROCESSING_",
        extra="ignore",
        validate_default=True,
        populate_by_name=True,
    )

    kafka_bootstrap: str = Field(default="localhost:9094", min_length=1, validation_alias="KAFKA_BOOTSTRAP")
    kafka_topic: str = Field(
        default="bsky.raw.jetstream.live", pattern=r"^[A-Za-z0-9._-]+$", validation_alias="KAFKA_TOPIC_LIVE"
    )
    kafka_max_offsets_per_trigger: int = Field(default=10000, gt=0)
    kafka_interaction_topic: str = Field(default="bsky.enriched.interactions", pattern=r"^[A-Za-z0-9._-]+$")
    interaction_max_offsets_per_trigger: int = Field(default=1000, gt=0)
    kafka_producer_config: dict = Field(default_factory=dict, repr=False)
    hazelcast_members: list[str] = Field(default_factory=lambda: ["localhost:5701"])
    hazelcast_cluster_name: str = "blueskypulse"
    hazelcast_map_name: str = "post-metadata"
    hazelcast_timeout_seconds: float = Field(default=10, gt=0)
    postgres_dsn: SecretStr = Field(
        default="postgresql://bluesky:bluesky@localhost:5432/bluesky",
        validation_alias="POSTGRES_DSN",
    )

    data_dir: Path = Path("data")
    checkpoint_dir: Path = Path("data/checkpoints")
    cache_dir: Path = Path(".cache")

    spark_master: str = "local[2]"
    spark_app_name: str = "blueskypulse-processing"
    spark_shuffle_partitions: int = Field(default=2, gt=0)

    clickhouse_url: AnyHttpUrl = Field(default="http://localhost:8123", validation_alias="CLICKHOUSE_URL")
    clickhouse_database: str = Field(
        default="bluesky", pattern=r"^[A-Za-z_][A-Za-z0-9_]*$", validation_alias="CLICKHOUSE_DB"
    )
    clickhouse_user: str = Field(default="bluesky", min_length=1, validation_alias="CLICKHOUSE_USER")
    clickhouse_password: SecretStr = Field(default="", validation_alias="CLICKHOUSE_PASSWORD")
    clickhouse_timeout_seconds: int = Field(default=30, gt=0)
    clickhouse_batch_rows: int = Field(default=1000, gt=0)
    # Initial state for newly installed counter views; runtime state lives in ClickHouse.
    clickhouse_check_counters_enabled: bool = False

    appview_url: AnyHttpUrl = "https://public.api.bsky.app"
    appview_min_request_interval_seconds: float = Field(default=1.0, gt=0)
    appview_timeout_seconds: int = Field(default=15, gt=0)
    enrichment_interval_seconds: int = Field(default=60, ge=60)
    enrichment_max_uris: int = Field(default=25, gt=0, le=25)
    enrichment_max_rows: int = Field(default=1000, gt=0)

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
        checkpoint = self.checkpoint_dir
        if output == checkpoint or output in checkpoint.parents or checkpoint in output.parents:
            raise ValueError("Bronze output and checkpoint paths must not overlap")
        if self.appview_url.username or self.appview_url.password:
            raise ValueError("AppView URL must not embed credentials")
        if self.clickhouse_url.username or self.clickhouse_url.password:
            raise ValueError("Use separate ClickHouse credentials, not URL credentials")
        if self.kafka_interaction_topic == self.kafka_topic:
            raise ValueError("Raw and enriched Kafka topics must be different")
        if not self.hazelcast_members or any(not member.strip() for member in self.hazelcast_members):
            raise ValueError("Hazelcast requires at least one member address")
        return self

    @property
    def bronze_dir(self) -> Path:
        return self.data_dir / "bronze"

    @property
    def bronze_raw_dir(self) -> Path:
        return self.bronze_dir / "jetstream"

    @property
    def processing_checkpoint_dir(self) -> Path:
        return self.checkpoint_dir / "processing-live"

    @property
    def interaction_checkpoint_dir(self) -> Path:
        return self.checkpoint_dir / "interaction-sink"

    def kafka_options(self, *, interactions: bool = False) -> dict[str, str]:
        return {
            "kafka.bootstrap.servers": self.kafka_bootstrap,
            "subscribe": self.kafka_interaction_topic if interactions else self.kafka_topic,
            "startingOffsets": "earliest" if interactions else "latest",
            "failOnDataLoss": "true",
            "includeHeaders": "true",
            "maxOffsetsPerTrigger": str(self.interaction_max_offsets_per_trigger if interactions
                                         else self.kafka_max_offsets_per_trigger),
        }
