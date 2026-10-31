"""HTTP failures must not expose passwords, source records or connection details."""

import urllib.error
from unittest.mock import MagicMock

import pytest

from bluesky_processing.clickhouse import ClickHouseClient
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
