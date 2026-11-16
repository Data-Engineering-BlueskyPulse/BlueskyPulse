"""HTTP failures must not expose passwords, source records or connection details."""

import urllib.error
from unittest.mock import MagicMock

import pytest

from bluesky_processing.clickhouse import CHECK_COUNTER_COLUMNS, ClickHouseClient, CounterInsertError
from bluesky_processing.clickhouse import INTERACTION_COLUMNS
from bluesky_processing.config import Settings


def test_http_request_uses_headers_for_credentials(monkeypatch):
    response = MagicMock()
    response.__enter__.return_value.read.return_value = b"1\n"
    request = MagicMock(return_value=response)
    monkeypatch.setattr("urllib.request.urlopen", request)
    client = ClickHouseClient(Settings(_env_file=None, clickhouse_password="test-secret"))
    assert client.execute("SELECT 1") == "1\n"
    sent = request.call_args.args[0]
    assert "test-secret" not in sent.full_url
    assert "test-secret" in sent.headers.values()


@pytest.mark.parametrize("error", [
    urllib.error.HTTPError("http://private-host", 500, "secret-content", {}, None),
    urllib.error.URLError("private-password"),
])
def test_http_failures_are_sanitized(monkeypatch, error):
    monkeypatch.setattr("urllib.request.urlopen", MagicMock(side_effect=error))
    with pytest.raises(RuntimeError) as result:
        ClickHouseClient(Settings(_env_file=None)).execute("SELECT 1")
    assert "secret-content" not in str(result.value)
    assert "private" not in str(result.value)


def test_legacy_interaction_outbox_projects_business_fields_and_keeps_retry_token(monkeypatch):
    import json

    client = ClickHouseClient(Settings(_env_file=None))
    execute = MagicMock()
    monkeypatch.setattr(client, "execute", execute)
    row = {name: [] if name in {"subject_hashtags", "subject_topic_ids"} else "value"
           for name in INTERACTION_COLUMNS}
    legacy = {**row, "kafka_topic": "test", "kafka_partition": 0, "kafka_offset": 42}
    for record in (legacy, row):
        client.insert_interaction_rows([record], "enrichment:persisted-token")
    first, second = execute.call_args_list
    assert first == second
    assert json.loads(first.args[1]) == row
    assert first.kwargs["insert_deduplication_token"] == "enrichment:persisted-token"
    assert legacy["kafka_offset"] == 42


@pytest.mark.parametrize("table", CHECK_COUNTER_COLUMNS)
def test_optional_counter_projects_only_audit_fields_and_keeps_retry_token(monkeypatch, table):
    import json

    client = ClickHouseClient(Settings(_env_file=None, clickhouse_check_counters_enabled=True))
    execute = MagicMock()
    monkeypatch.setattr(client, "execute", execute)
    row = {"record_uri": "post", "source_record_uri": "like", "operation": "create",
           "interaction_type": "like", "ingest_time": "2026-11-16T01:02:03.654321Z", "text_raw": "private text"}
    for _ in range(2):
        client._insert_with_counter(table, [row], ("operation",), "run:2:0")
    business, counter, business_retry, counter_retry = execute.call_args_list
    assert business == business_retry and counter == counter_retry
    assert json.loads(business.args[1]) == {"operation": "create"}
    assert json.loads(counter.args[1]) == {name: row[name] for name in CHECK_COUNTER_COLUMNS[table]}
    assert "private text" not in counter.args[1].decode()
    assert counter.kwargs["insert_deduplication_token"] == "run:2:0:counter"
    assert f"INSERT INTO {table}_check_counter" in counter.args[0]


def test_counter_is_not_written_when_normalized_insert_fails(monkeypatch):
    client = ClickHouseClient(Settings(_env_file=None, clickhouse_check_counters_enabled=True))
    execute = MagicMock(side_effect=RuntimeError("unavailable"))
    monkeypatch.setattr(client, "execute", execute)
    row = {"record_uri": "post", "ingest_time": "2026-11-16T01:02:03Z"}
    with pytest.raises(RuntimeError, match="unavailable"):
        client._insert_with_counter("post_watchlist_checks", [row], ("record_uri",), "token")
    assert execute.call_count == 1


def test_missing_ingest_time_fails_before_normalized_write_and_counter_failure_is_distinct(monkeypatch):
    client = ClickHouseClient(Settings(_env_file=None, clickhouse_check_counters_enabled=True))
    execute = MagicMock()
    monkeypatch.setattr(client, "execute", execute)
    with pytest.raises(ValueError, match="collector ingest_time"):
        client._insert_with_counter("post_watchlist_checks", [{"record_uri": "post"}], ("record_uri",), "token")
    execute.assert_not_called()
    execute.side_effect = ["", RuntimeError("unavailable")]
    with pytest.raises(CounterInsertError, match="after writing post_watchlist_checks"):
        client._insert_with_counter("post_watchlist_checks", [{"record_uri": "post", "ingest_time": "2026-11-16T00:00:00Z"}],
                                   ("record_uri",), "token")


def test_disabled_counters_do_not_require_or_check_counter_tables(monkeypatch):
    client = ClickHouseClient(Settings(_env_file=None))
    execute = MagicMock()
    monkeypatch.setattr(client, "execute", execute)
    client.check_target()
    client.check_interaction_target()
    assert all("check_counter" not in call.args[0] for call in execute.call_args_list)
