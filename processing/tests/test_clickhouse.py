"""HTTP failures must not expose passwords, source records or connection details."""

import urllib.error
from unittest.mock import MagicMock

import pytest

from bluesky_processing.clickhouse import ClickHouseClient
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
