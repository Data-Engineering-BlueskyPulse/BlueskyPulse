"""Checkpoint identity must survive restarts and reject incompatible reuse."""

import json

import pytest
from pydantic import ValidationError

from bluesky_processing.bronze import bind_checkpoint
from bluesky_processing.config import Settings


def settings_at(tmp_path, **changes):
    return Settings(_env_file=None, data_dir=tmp_path / "data", checkpoint_dir=tmp_path / "checkpoint", **changes)


def test_restart_keeps_binding_and_ignores_initial_offsets(tmp_path):
    settings = settings_at(tmp_path, kafka_starting_offsets="earliest")
    bind_checkpoint(settings)
    manifest = settings.bronze_checkpoint_dir / "blueskypulse-source.json"
    original = manifest.read_bytes()
    bind_checkpoint(settings_at(tmp_path, kafka_starting_offsets="latest"))
    assert manifest.read_bytes() == original


@pytest.mark.parametrize("change", [
    {"kafka_topic": "other-topic"}, {"kafka_bootstrap": "other-broker:9092"},
])
def test_checkpoint_rejects_different_source(tmp_path, change):
    bind_checkpoint(settings_at(tmp_path))
    with pytest.raises(RuntimeError, match="different Kafka source"):
        bind_checkpoint(settings_at(tmp_path, **change))


def test_checkpoint_rejects_changed_output_or_corrupt_manifest(tmp_path):
    settings = settings_at(tmp_path)
    bind_checkpoint(settings)
    manifest = settings.bronze_checkpoint_dir / "blueskypulse-source.json"
    content = json.loads(manifest.read_text())
    content["output"] = str(tmp_path / "other-output")
    manifest.write_text(json.dumps(content))
    with pytest.raises(RuntimeError, match="different Kafka source"):
        bind_checkpoint(settings)
    manifest.write_text("broken")
    with pytest.raises(ValueError):
        bind_checkpoint(settings)


def test_checkpoint_cannot_be_inside_bronze_output(tmp_path):
    with pytest.raises(ValidationError, match="must not overlap"):
        Settings(_env_file=None, data_dir=tmp_path, checkpoint_dir=tmp_path / "bronze" / "jetstream")


@pytest.mark.parametrize("field", ["kafka_max_offsets_per_trigger", "bronze_trigger_seconds"])
def test_stream_limits_must_be_positive(field):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **{field: 0})
