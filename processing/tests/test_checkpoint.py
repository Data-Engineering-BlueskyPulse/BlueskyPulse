"""Fresh runs save independent checkpoints; resume is always an explicit choice."""

import json

import pytest

from bluesky_processing.config import Settings
from bluesky_processing.pipeline import prepare_run


def settings_at(tmp_path, **changes):
    return Settings(_env_file=None, data_dir=tmp_path / "data", checkpoint_dir=tmp_path / "checkpoints", **changes)


def test_default_runs_save_distinct_checkpoints_and_keep_history(tmp_path):
    settings = settings_at(tmp_path)
    first = prepare_run(settings)
    second = prepare_run(settings)
    assert first.run_id != second.run_id
    assert (first.checkpoint / "blueskypulse-source.json").is_file()
    assert (second.checkpoint / "blueskypulse-source.json").is_file()
    assert prepare_run(settings, resume=True) == second
    assert settings.kafka_options()["startingOffsets"] == "latest"


def test_resume_without_history_initializes_and_then_reuses_checkpoint(tmp_path):
    settings = settings_at(tmp_path)
    first = prepare_run(settings, resume=True)
    assert prepare_run(settings, resume=True) == first


def test_custom_checkpoint_is_separate_from_default(tmp_path):
    settings = settings_at(tmp_path)
    default = prepare_run(settings)
    override = tmp_path / "custom"
    custom = prepare_run(settings, resume=True, checkpoint=override)
    assert custom.checkpoint.parent == override
    assert prepare_run(settings, resume=True, checkpoint=override) == custom
    assert prepare_run(settings, resume=True) == default


@pytest.mark.parametrize("change", [
    {"kafka_topic": "other-topic"}, {"kafka_bootstrap": "other:9092"},
    {"clickhouse_database": "other"}, {"clickhouse_batch_rows": 5},
    {"postgres_dsn": "postgresql://other:other@localhost/other"},
])
def test_resume_rejects_incompatible_source_or_target(tmp_path, change):
    prepare_run(settings_at(tmp_path))
    with pytest.raises(RuntimeError, match="different source, target or pipeline version"):
        prepare_run(settings_at(tmp_path, **change), resume=True)


def test_resume_rejects_missing_or_corrupt_manifest(tmp_path):
    settings = settings_at(tmp_path)
    run = prepare_run(settings)
    manifest = run.checkpoint / "blueskypulse-source.json"
    saved = json.loads(manifest.read_text())
    saved["run_id"] = "bad"
    manifest.write_text(json.dumps(saved))
    with pytest.raises(RuntimeError, match="invalid processing run ID"):
        prepare_run(settings, resume=True)
    manifest.unlink()
    with pytest.raises(RuntimeError, match="missing its manifest"):
        prepare_run(settings, resume=True)


def test_resume_rejects_legacy_checkpoint_and_bronze_path(tmp_path):
    settings = settings_at(tmp_path)
    legacy = tmp_path / "legacy"
    legacy.mkdir()
    (legacy / "blueskypulse-source.json").write_text("{}")
    with pytest.raises(RuntimeError, match="legacy checkpoint"):
        prepare_run(settings, resume=True, checkpoint=legacy)
    with pytest.raises(RuntimeError, match="must not overlap"):
        prepare_run(settings, resume=True, checkpoint=settings.bronze_raw_dir)


@pytest.mark.parametrize("version", [1, 2, 3, 4])
def test_resume_rejects_old_unfiltered_pipeline_checkpoint(tmp_path, version):
    settings = settings_at(tmp_path)
    run = prepare_run(settings)
    manifest = run.checkpoint / "blueskypulse-source.json"
    saved = json.loads(manifest.read_text())
    saved["pipeline_version"] = version
    manifest.write_text(json.dumps(saved))
    with pytest.raises(RuntimeError, match="different source, target or pipeline version"):
        prepare_run(settings, resume=True)


def test_sink_has_independent_checkpoint_and_cannot_resume_source_run(tmp_path):
    settings = settings_at(tmp_path)
    source = prepare_run(settings)
    sink = prepare_run(settings, interactions=True)
    assert source.checkpoint.parent != sink.checkpoint.parent
    assert prepare_run(settings, interactions=True, resume=True) == sink
    with pytest.raises(RuntimeError, match="different source, target or pipeline version"):
        prepare_run(settings, checkpoint=source.checkpoint.parent, interactions=True, resume=True)
