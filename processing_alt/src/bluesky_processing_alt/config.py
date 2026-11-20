"""Settings for the Flink jobs and their isolated output paths."""

from pathlib import Path

from pydantic import Field
from pydantic_settings import SettingsConfigDict

from bluesky_processing.config import Settings as ProcessingSettings

MODULE_ROOT = Path(__file__).resolve().parents[2]


class Settings(ProcessingSettings):
    model_config = SettingsConfigDict(env_prefix="PROCESSING_ALT_")
    data_dir: Path = Path("data")
    checkpoint_dir: Path = Path("data/checkpoints")
    kafka_interaction_topic: str = Field(
        default="bsky.enriched.interactions.flink", pattern=r"^[A-Za-z0-9._-]+$"
    )
    hazelcast_map_name: str = "post-metadata-flink"
    clickhouse_database: str = Field(
        default="bluesky_alt", pattern=r"^[A-Za-z_][A-Za-z0-9_]*$",
        validation_alias="CLICKHOUSE_ALT_DB",
    )
    flink_source_parallelism: int = Field(default=2, gt=0)
    flink_checkpoint_interval_ms: int = Field(default=5000, gt=0)
    flink_flush_interval_ms: int = Field(default=1000, gt=0)
    flink_connector_dir: Path = Path("/opt/flink-connectors")

    @classmethod
    def resolve_path(cls, value: Path) -> Path:
        path = value.expanduser()
        return (path if path.is_absolute() else MODULE_ROOT / path).resolve()
