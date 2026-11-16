"""Sink chunking and deliberately lossy failure handling, independent of Spark retries."""

import json
from types import SimpleNamespace
from unittest.mock import Mock
import pytest
from bluesky_processing.clickhouse import CounterInsertError, INTERACTION_COLUMNS
from bluesky_processing.config import Settings
from bluesky_processing.interaction_sink import decode_interaction, insert_interaction_batch


def interaction():
    row = {key: [] if key in {"subject_hashtags", "subject_topic_ids"} else "value" for key in INTERACTION_COLUMNS}
    row.update(operation="create", interaction_type="like", event_time="2026-11-10T10:00:00+07:00",
               subject_created_at="2020-01-01T00:00:00Z")
    return row


def encoded(row):
    return json.dumps({"schema_version": 1, "interaction": row}).encode()


def test_decoder_preserves_utc_and_rejects_missing_metadata():
    result = decode_interaction(encoded(interaction()))
    assert result["event_time"] == "2026-11-10T03:00:00.000000+00:00"
    with pytest.raises(KeyError):
        decode_interaction(encoded({}))
    with pytest.raises(ValueError):
        decode_interaction(encoded({**interaction(), "subject_hashtags": None}))


def test_counter_decoder_requires_source_ingest_time_only_when_enabled():
    row = interaction()
    assert "ingest_time" not in decode_interaction(encoded(row))
    with pytest.raises(ValueError, match="collector ingest_time"):
        decode_interaction(encoded(row), require_ingest_time=True)
    row["ingest_time"] = "2026-11-10T10:05:00.654321+07:00"
    assert decode_interaction(encoded(row), require_ingest_time=True)["ingest_time"] == (
        "2026-11-10T03:05:00.654321+00:00")
    row["ingest_time"] = "2026-11-10T10:05:00"
    with pytest.raises(ValueError, match="timezone"):
        decode_interaction(encoded(row), require_ingest_time=True)


def test_1000_rows_per_request_and_failed_insert_does_not_raise(caplog):
    records = Mock()
    records.orderBy.return_value.select.return_value.toLocalIterator.return_value = iter(
        [SimpleNamespace(value=encoded(interaction())) for _ in range(2300)]
    )
    client = Mock()
    client.insert_interaction_rows.side_effect = [RuntimeError("CH down"), None, None]
    insert_interaction_batch(records, 2, Settings(_env_file=None), SimpleNamespace(run_id="run"), client=client)
    assert [len(call.args[0]) for call in client.insert_interaction_rows.call_args_list] == [1000, 1000, 300]
    assert "dropped 1000" in caplog.text
    assert client.insert_interaction_rows.call_count == 3


def test_counter_failure_keeps_normalized_success_in_heartbeat(caplog):
    records = Mock()
    row = {**interaction(), "ingest_time": "2026-11-10T03:05:00Z"}
    records.orderBy.return_value.select.return_value.toLocalIterator.return_value = iter(
        [SimpleNamespace(value=encoded(row))])
    client, heartbeat = Mock(), Mock()
    client.insert_interaction_rows.side_effect = CounterInsertError("counter unavailable")
    insert_interaction_batch(records, 2, Settings(_env_file=None, clickhouse_check_counters_enabled=True),
                             SimpleNamespace(run_id="run"), client=client, heartbeat=heartbeat)
    heartbeat.batch_done.assert_called_once_with(2, 1)
    heartbeat.dropped.assert_not_called()
    assert "Counter insert failed for 1 stored interactions" in caplog.text
