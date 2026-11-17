"""Verify setup commands handle missing dependencies and protect credentials."""

import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from bluesky_processing.config import Settings
from bluesky_processing.spark import create_session

MODULE_ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("option,enabled", [(None, None), ("--enable", True), ("--disable", False)])
def test_check_counters_cli_controls_runtime_views_without_spark(monkeypatch, capsys, option, enabled):
    from bluesky_processing import __main__ as cli

    client = MagicMock()
    states = {"mv_post_changes_check_counter": "attached" if enabled else "detached"}
    client.check_counter_status.return_value = states
    client.set_check_counters_enabled.return_value = states
    monkeypatch.setattr("bluesky_processing.clickhouse.ClickHouseClient", MagicMock(return_value=client))
    spark = MagicMock(side_effect=AssertionError("Spark must not start"))
    monkeypatch.setattr("bluesky_processing.spark.create_session", spark)
    monkeypatch.setattr(sys, "argv", ["bluesky-processing", "check-counters", *([option] if option else [])])
    cli.main()
    assert json.loads(capsys.readouterr().out)["views"] == states
    if enabled is None:
        client.check_counter_status.assert_called_once_with()
    else:
        client.set_check_counters_enabled.assert_called_once_with(enabled)
    spark.assert_not_called()


@pytest.mark.parametrize("arguments", [["config", "--enable"], ["check-counters", "--enable", "--disable"]])
def test_counter_options_are_mutually_exclusive_and_scoped(monkeypatch, arguments):
    from bluesky_processing import __main__ as cli

    monkeypatch.setattr(sys, "argv", ["bluesky-processing", *arguments])
    with pytest.raises(SystemExit) as result:
        cli.main()
    assert result.value.code == 2


def test_missing_spark_fails_before_creating_runtime_paths(tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "pyspark", None)
    cache_dir = tmp_path / "spark-cache"
    settings = Settings(_env_file=None, cache_dir=cache_dir)
    with pytest.raises(RuntimeError, match="PySpark is not installed"):
        create_session(settings)
    assert not cache_dir.exists()


def test_local_session_uses_project_python_and_loopback(tmp_path, monkeypatch):
    from pyspark.sql import SparkSession

    builder = MagicMock()
    builder.master.return_value = builder
    builder.appName.return_value = builder
    builder.config.return_value = builder
    monkeypatch.setattr(SparkSession, "builder", builder)
    monkeypatch.setenv("PYSPARK_PYTHON", "other-python")
    monkeypatch.setenv("PYSPARK_DRIVER_PYTHON", "other-python")
    create_session(Settings(_env_file=None, cache_dir=tmp_path))

    builder.config.assert_any_call("spark.driver.host", "127.0.0.1")
    builder.config.assert_any_call("spark.driver.bindAddress", "127.0.0.1")
    builder.config.assert_any_call("spark.ui.enabled", "false")
    assert os.environ["PYSPARK_PYTHON"] == sys.executable
    assert os.environ["PYSPARK_DRIVER_PYTHON"] == sys.executable
    builder.getOrCreate.assert_called_once()


def test_config_command_redacts_password_without_requiring_spark(tmp_path):
    environment = {key: value for key, value in os.environ.items() if not key.startswith(("PROCESSING_", "KAFKA_", "CLICKHOUSE_"))}
    environment["CLICKHOUSE_PASSWORD"] = "cli-test-secret"
    result = subprocess.run(
        [sys.executable, "-m", "bluesky_processing", "config"],
        cwd=tmp_path, env=environment, capture_output=True, text=True, check=True,
    )
    configuration = json.loads(result.stdout)
    assert configuration["kafka_topic"] == "bsky.raw.jetstream.live"
    assert "clickhouse_password" not in configuration
    assert "cli-test-secret" not in result.stdout + result.stderr


def test_invalid_configuration_does_not_echo_url_credentials(tmp_path):
    environment = {key: value for key, value in os.environ.items() if not key.startswith(("PROCESSING_", "KAFKA_", "CLICKHOUSE_"))}
    environment["CLICKHOUSE_URL"] = "http://user:cli-secret@localhost:8123"
    result = subprocess.run(
        [sys.executable, "-m", "bluesky_processing", "config"],
        cwd=tmp_path, env=environment, capture_output=True, text=True,
    )
    assert result.returncode == 2
    assert "cli-secret" not in result.stdout + result.stderr


def test_invalid_spark_archive_cannot_generate_a_passing_audit(tmp_path):
    output = tmp_path / "audit.json"
    result = subprocess.run(
        [sys.executable, str(MODULE_ROOT / "scripts" / "audit_spark_archive.py"),
         str(tmp_path / "invalid.tar.gz"), "--output", str(output)],
        cwd=tmp_path, capture_output=True, text=True,
    )
    assert result.returncode == 1
    assert json.loads(output.read_text(encoding="utf-8"))["status"] == "error"


def test_stream_requires_prepared_connector_before_starting_jvm(tmp_path):
    environment = {key: value for key, value in os.environ.items() if not key.startswith(("PROCESSING_", "KAFKA_", "CLICKHOUSE_"))}
    environment["PROCESSING_CACHE_DIR"] = str(tmp_path / "unprepared")
    result = subprocess.run(
        [sys.executable, "-m", "bluesky_processing", "stream"],
        cwd=tmp_path, env=environment, capture_output=True, text=True,
    )
    assert result.returncode == 2
    assert "prepare-kafka first" in result.stderr
    assert not (tmp_path / "unprepared").exists()


def test_available_now_cannot_be_used_with_other_commands(tmp_path):
    result = subprocess.run(
        [sys.executable, "-m", "bluesky_processing", "config", "--available-now"],
        cwd=tmp_path, capture_output=True, text=True,
    )
    assert result.returncode == 2
    assert "only supported with stream" in result.stderr


def test_checkpoint_option_is_only_supported_for_stream():
    result = subprocess.run(
        [sys.executable, "-m", "bluesky_processing", "config", "--checkpoint"],
        capture_output=True, text=True,
    )
    assert result.returncode == 2
    assert "only supported with stream" in result.stderr


@pytest.mark.parametrize("mode", ["fresh", "default", "custom"])
def test_checkpoint_cli_supports_default_and_optional_override(tmp_path, monkeypatch, mode):
    import importlib

    from bluesky_processing.pipeline import prepare_run

    cli = importlib.import_module("bluesky_processing.__main__")
    settings = Settings(_env_file=None, data_dir=tmp_path / "data", checkpoint_dir=tmp_path / "checkpoints")
    previous = prepare_run(settings)
    args = []
    if mode == "default":
        args = ["--checkpoint"]
    elif mode == "custom":
        custom = tmp_path / "custom"
        previous = prepare_run(settings, resume=True, checkpoint=custom)
        args = ["--checkpoint", str(custom)]
    monkeypatch.setattr(cli, "Settings", lambda: settings)
    monkeypatch.setattr("bluesky_processing.spark.create_session", MagicMock())
    start = MagicMock()
    start.return_value.isActive = False
    monkeypatch.setattr("bluesky_processing.pipeline.start_processing", start)
    monkeypatch.setattr("bluesky_processing.heartbeat.Heartbeat", MagicMock())
    monkeypatch.setattr("signal.signal", MagicMock())
    monkeypatch.setattr(sys, "argv", ["bluesky-processing", "stream", *args])
    cli.main()
    selected = start.call_args.args[2]
    assert (selected == previous) == (mode != "fresh")
    assert (selected.checkpoint / "blueskypulse-source.json").exists()
