"""HTTP failures must not expose passwords, source records or connection details."""

import urllib.error
from unittest.mock import MagicMock

import pytest

from bluesky_processing.clickhouse import CHECK_COUNTER_COLUMNS, CHECK_COUNTER_VIEWS, ClickHouseClient, INTERACTION_COLUMNS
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


@pytest.mark.parametrize("enabled", [False, True])
def test_writer_only_inserts_normalized_rows_with_ingest_time(monkeypatch, enabled):
    import json

    client = ClickHouseClient(Settings(_env_file=None, clickhouse_check_counters_enabled=enabled))
    execute = MagicMock()
    monkeypatch.setattr(client, "execute", execute)
    row = {name: [] if name in {"subject_hashtags", "subject_topic_ids"} else "value"
           for name in INTERACTION_COLUMNS}
    row["ingest_time"] = "2026-11-16T01:02:03.654321Z"
    for _ in range(2):
        client.insert_interaction_rows([row], "run:2:0")
    first, retry = execute.call_args_list
    assert first == retry
    assert json.loads(first.args[1]) == row
    assert first.kwargs["insert_deduplication_token"] == "run:2:0"
    assert "ingest_time" in first.args[0]
    assert "check_counter" not in first.args[0]


def test_normalized_insert_failure_does_not_issue_another_write(monkeypatch):
    client = ClickHouseClient(Settings(_env_file=None, clickhouse_check_counters_enabled=True))
    execute = MagicMock(side_effect=RuntimeError("unavailable"))
    monkeypatch.setattr(client, "execute", execute)
    row = {"record_uri": "post", "ingest_time": "2026-11-16T01:02:03Z"}
    with pytest.raises(RuntimeError, match="unavailable"):
        client._insert_rows("post_watchlist_checks", [row], ("record_uri", "ingest_time"), "token")
    assert execute.call_count == 1


@pytest.mark.parametrize("enabled,initial,expected", [
    (True, "detached", "ATTACH TABLE"),
    (False, "attached", "DETACH TABLE"),
    (True, "attached", None),
    (False, "detached", None),
])
def test_counter_switch_changes_only_views_and_is_idempotent(monkeypatch, enabled, initial, expected):
    client = ClickHouseClient(Settings(_env_file=None))
    status = MagicMock(return_value=dict.fromkeys(CHECK_COUNTER_VIEWS, initial))
    execute = MagicMock()
    monkeypatch.setattr(client, "check_counter_status", status)
    monkeypatch.setattr(client, "execute", execute)
    client.set_check_counters_enabled(enabled)
    queries = [call.args[0] for call in execute.call_args_list]
    assert len(queries) == (3 if expected else 0)
    for name, query in zip(CHECK_COUNTER_VIEWS, queries):
        assert query == (f"ATTACH TABLE {name}" if enabled else f"DETACH TABLE {name} PERMANENTLY SYNC")


def test_counter_switch_requires_all_views_before_changing_any(monkeypatch):
    client = ClickHouseClient(Settings(_env_file=None))
    monkeypatch.setattr(client, "check_counter_status", MagicMock(return_value={
        **dict.fromkeys(CHECK_COUNTER_VIEWS, "attached"), CHECK_COUNTER_VIEWS[-1]: "missing"}))
    execute = MagicMock()
    monkeypatch.setattr(client, "execute", execute)
    with pytest.raises(RuntimeError, match="init-clickhouse"):
        client.set_check_counters_enabled(False)
    execute.assert_not_called()


def test_counter_status_distinguishes_attached_detached_and_missing(monkeypatch):
    client = ClickHouseClient(Settings(_env_file=None, clickhouse_database="test_db"))
    execute = MagicMock(side_effect=[CHECK_COUNTER_VIEWS[0] + "\n", CHECK_COUNTER_VIEWS[1] + "\n"])
    monkeypatch.setattr(client, "execute", execute)
    assert list(client.check_counter_status().values()) == ["attached", "detached", "missing"]
    assert all(call.kwargs["param_database"] == "test_db" for call in execute.call_args_list)


@pytest.mark.parametrize("enabled", [False, True])
def test_init_creates_only_missing_counter_views_and_preserves_runtime_state(monkeypatch, enabled):
    client = ClickHouseClient(Settings(_env_file=None, clickhouse_check_counters_enabled=enabled))
    states = dict(zip(CHECK_COUNTER_VIEWS, ["attached", "detached", "missing"]))
    monkeypatch.setattr(client, "check_counter_status", MagicMock(return_value=states))
    execute = MagicMock()
    monkeypatch.setattr(client, "execute", execute)
    migration = ";".join(f"CREATE MATERIALIZED VIEW {name}" for name in CHECK_COUNTER_VIEWS)
    client.initialize_check_counter_views(migration)
    assert [call.args[0] for call in execute.call_args_list] == [
        f"CREATE MATERIALIZED VIEW {CHECK_COUNTER_VIEWS[-1]}",
        *([] if enabled else [f"DETACH TABLE {CHECK_COUNTER_VIEWS[-1]} PERMANENTLY SYNC"]),
    ]


def test_disabled_counters_do_not_require_or_check_counter_tables(monkeypatch):
    client = ClickHouseClient(Settings(_env_file=None))
    execute = MagicMock()
    monkeypatch.setattr(client, "execute", execute)
    client.check_target()
    client.check_interaction_target()
    assert all("check_counter" not in call.args[0] for call in execute.call_args_list)
