"""Sink chunking and deliberately lossy failure handling, independent of Spark retries."""

import json
from types import SimpleNamespace
from unittest.mock import Mock
import pytest
from bluesky_processing.clickhouse import INTERACTION_COLUMNS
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
