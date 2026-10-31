"""Verify environment isolation, persistent paths, and credential handling."""

import json

import pytest
from pydantic import ValidationError

from bluesky_processing.config import MODULE_ROOT, Settings


@pytest.fixture(autouse=True)
def isolated_environment(monkeypatch):
    import os

    for name in list(os.environ):
        if name.startswith("PROCESSING_"):
            monkeypatch.delenv(name)


def test_paths_do_not_depend_on_launch_directory(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    settings = Settings(_env_file=None)
    assert settings.bronze_dir == MODULE_ROOT / "data" / "bronze"
    assert settings.silver_dir == MODULE_ROOT / "data" / "silver"
    assert settings.checkpoint_dir == MODULE_ROOT / "data" / "checkpoints"
    assert settings.cache_dir == MODULE_ROOT / ".cache"


def test_processing_environment_overrides_file_without_using_collector_settings(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text("PROCESSING_KAFKA_BOOTSTRAP=kafka:9092\nKAFKA_TOPIC_LIVE=other-topic\n", encoding="utf-8")
    monkeypatch.setenv("PROCESSING_KAFKA_BOOTSTRAP", "localhost:9094")
    settings = Settings(_env_file=env_file)
    assert settings.kafka_bootstrap == "localhost:9094"
    assert settings.kafka_topic == "bsky.raw.jetstream.live"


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


def test_silver_checkpoint_cannot_be_inside_silver_output(tmp_path):
    with pytest.raises(ValidationError, match="Silver"):
        Settings(_env_file=None, data_dir=tmp_path, checkpoint_dir=tmp_path / "silver" / "checkpoints")


def test_password_is_not_exposed_in_configuration_output():
    settings = Settings(_env_file=None, clickhouse_password="test-secret")
    assert "test-secret" not in repr(settings)
    assert "test-secret" not in json.dumps(settings.model_dump(mode="json"))


def test_url_cannot_embed_credentials():
    with pytest.raises(ValidationError, match="separate ClickHouse credentials"):
        Settings(_env_file=None, clickhouse_url="http://user:password@localhost:8123")
