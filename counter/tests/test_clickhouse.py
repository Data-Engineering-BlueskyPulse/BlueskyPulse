import json

import httpx

from bluesky_counter.clickhouse import ClickHouseClient
from bluesky_counter.config import Settings


def test_insert_counter_rows(httpx_mock):
    settings = Settings(
        clickhouse_url="http://ch:8123",
        clickhouse_database="bluesky",
        clickhouse_user="u",
        clickhouse_password="p",
    )
    client = ClickHouseClient(settings)
    rows = [
        {
            "bucket": "2024-01-01 00:00:00",
            "kafka_topic": "live",
            "collection": "app.bsky.feed.post",
            "operation": "create",
            "metric": "record",
            "interaction_type": "",
            "flush_id": "f1",
            "count": 3,
        }
    ]
    httpx_mock.add_response()
    client.insert_counter_rows(rows)
    request = httpx_mock.get_request()
    assert request is not None
    assert "INSERT INTO counter_counts" in request.url.params.get("query", "")
    assert json.loads(request.content.decode().strip()) == rows[0]