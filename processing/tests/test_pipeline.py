"""Streaming always saves a checkpoint without adding a fixed trigger delay."""

from unittest.mock import MagicMock

from bluesky_processing.config import Settings
from bluesky_processing.pipeline import prepare_run, start_processing


def test_stream_uses_latest_source_and_saved_checkpoint(tmp_path, monkeypatch):
    monkeypatch.setattr("bluesky_processing.pipeline.ClickHouseClient", MagicMock())
    monkeypatch.setattr("bluesky_processing.pipeline.EnrichmentRuntime", MagicMock())
    settings = Settings(_env_file=None, data_dir=tmp_path / "data", checkpoint_dir=tmp_path / "checkpoints")
    run = prepare_run(settings)
    spark = MagicMock()
    source = spark.readStream.format.return_value.options.return_value.load.return_value
    writer = source.writeStream.queryName.return_value
    writer.foreachBatch.return_value = writer
    writer.option.return_value = writer
    writer.trigger.return_value = writer
    start_processing(spark, settings, run)
    spark.readStream.format.return_value.options.assert_called_once_with(**settings.kafka_options())
    writer.option.assert_called_once_with("checkpointLocation", run.checkpoint.as_uri())
    writer.trigger.assert_not_called()
    start_processing(spark, settings, run, available_now=True)
    writer.trigger.assert_called_once_with(availableNow=True)


def test_stream_start_failure_closes_runtime(tmp_path, monkeypatch):
    import pytest
    monkeypatch.setattr("bluesky_processing.pipeline.ClickHouseClient", MagicMock())
    settings = Settings(_env_file=None, data_dir=tmp_path/"data", checkpoint_dir=tmp_path/"checkpoints")
    runtime, spark = MagicMock(), MagicMock()
    spark.readStream.format.side_effect = RuntimeError("cannot create Kafka source")
    with pytest.raises(RuntimeError):
        start_processing(spark, settings, prepare_run(settings), runtime=runtime)
    runtime.close.assert_called_once()
