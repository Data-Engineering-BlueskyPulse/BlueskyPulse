"""Verify environment isolation, persistent paths, and credential handling."""

import json

import pytest
from pydantic import ValidationError

from bluesky_processing.config import ENV_FILE, MODULE_ROOT, Settings


@pytest.fixture(autouse=True)
def isolated_environment(monkeypatch):
    import os

    for name in list(os.environ):
        if name.startswith(("PROCESSING_", "KAFKA_", "CLICKHOUSE_", "POSTGRES_")):
            monkeypatch.delenv(name)


def test_paths_do_not_depend_on_launch_directory(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    settings = Settings(_env_file=None)
    assert settings.bronze_dir == MODULE_ROOT / "data" / "bronze"
    assert settings.processing_checkpoint_dir == MODULE_ROOT / "data" / "checkpoints" / "processing-live"
    assert settings.checkpoint_dir == MODULE_ROOT / "data" / "checkpoints"
    assert settings.cache_dir == MODULE_ROOT / ".cache"


def test_shared_environment_overrides_root_file_values(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "KAFKA_BOOTSTRAP=kafka:9092\nKAFKA_TOPIC_LIVE=other-topic\n"
        "CLICKHOUSE_URL=http://localhost:8123\nCLICKHOUSE_DB=shared\n"
        "CLICKHOUSE_USER=shared_user\nCLICKHOUSE_PASSWORD=test-password\n"
        "WORKER_TYPES=realtime\nPROCESSING_SPARK_SHUFFLE_PARTITIONS=3\n", encoding="utf-8",
    )
    monkeypatch.setenv("KAFKA_BOOTSTRAP", "localhost:9094")
    settings = Settings(_env_file=env_file)
    assert settings.kafka_bootstrap == "localhost:9094"
    assert settings.kafka_topic == "other-topic"
    assert settings.clickhouse_database == "shared"
    assert settings.clickhouse_user == "shared_user"
    assert settings.clickhouse_password.get_secret_value() == "test-password"
    assert settings.spark_shuffle_partitions == 3


def test_default_environment_file_is_repository_root():
    assert ENV_FILE == MODULE_ROOT.parent / ".env"
    assert Settings.model_config["env_file"] == ENV_FILE


def test_constructor_overrides_shared_environment(monkeypatch):
    monkeypatch.setenv("KAFKA_TOPIC_LIVE", "from-env")
    settings = Settings(_env_file=None, kafka_topic="from-constructor")
    assert settings.kafka_topic == "from-constructor"


def test_absolute_storage_location_is_preserved(tmp_path):
    settings = Settings(_env_file=None, data_dir=tmp_path)
    assert settings.data_dir == tmp_path.resolve()


@pytest.mark.parametrize("topic", ["", "topic-a,topic-b", "bsky.*"])
def test_subscription_is_one_topic_not_a_pattern(topic):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, kafka_topic=topic)


def test_checkpoint_cannot_contain_data_files(tmp_path):
    with pytest.raises(ValidationError, match="data_dir must not be inside checkpoint_dir"):
        Settings(_env_file=None, checkpoint_dir=tmp_path, data_dir=tmp_path / "bronze")


def test_new_queries_always_start_latest():
    assert Settings(_env_file=None).kafka_options()["startingOffsets"] == "latest"


def test_clickhouse_database_identifier_is_validated():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, clickhouse_database="bad; DROP TABLE post_changes")


def test_password_is_not_exposed_in_configuration_output():
    settings = Settings(_env_file=None, clickhouse_password="test-secret")
    assert "test-secret" not in repr(settings)
    assert "test-secret" not in json.dumps(settings.model_dump(mode="json"))


def test_url_cannot_embed_credentials():
    with pytest.raises(ValidationError, match="separate ClickHouse credentials"):
        Settings(_env_file=None, clickhouse_url="http://user:password@localhost:8123")


def test_postgres_dsn_is_secret_and_can_be_configured():
    settings = Settings(_env_file=None, postgres_dsn="postgresql://user:private-test@localhost/config")
    assert "private-test" not in repr(settings)
    assert "private-test" not in json.dumps(settings.model_dump(mode="json"))
    assert settings.postgres_dsn.get_secret_value().endswith("/config")


def test_enriched_stream_defaults_and_native_producer_environment(monkeypatch):
    monkeypatch.setenv("PROCESSING_KAFKA_PRODUCER_CONFIG", '{"retries":3,"retry_backoff_ms":250}')
    settings = Settings(_env_file=None)
    assert settings.kafka_producer_config == {"retries": 3, "retry_backoff_ms": 250}
    options = settings.kafka_options(interactions=True)
    assert options["subscribe"] == "bsky.enriched.interactions"
    assert options["maxOffsetsPerTrigger"] == "1000" and options["startingOffsets"] == "earliest"
    assert settings.kafka_options()["maxOffsetsPerTrigger"] == "10000"
    assert settings.interaction_checkpoint_dir != settings.processing_checkpoint_dir


def test_raw_and_enriched_topics_cannot_be_identical():
    with pytest.raises(ValidationError, match="must be different"):
        Settings(_env_file=None, kafka_interaction_topic="bsky.raw.jetstream.live")


def test_check_counters_default_off_and_follow_environment(monkeypatch):
    assert not Settings(_env_file=None).clickhouse_check_counters_enabled
    monkeypatch.setenv("PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED", "true")
    assert Settings(_env_file=None).clickhouse_check_counters_enabled
    monkeypatch.setenv("PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED", "false")
    assert not Settings(_env_file=None).clickhouse_check_counters_enabled
