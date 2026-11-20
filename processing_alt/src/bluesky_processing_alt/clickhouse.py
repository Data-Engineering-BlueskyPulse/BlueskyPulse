"""Record-based ClickHouse writes for the Flink operators."""

from bluesky_processing.clickhouse import ClickHouseClient, POST_COLUMNS

WATCHLIST_COLUMNS = ("record_uri", "operation", "event_time", "matches", "ingest_time")


class ClickHouseWriter(ClickHouseClient):
    def insert_post_rows(self, rows: list[dict], token: str) -> None:
        self._insert_rows("post_changes", rows, POST_COLUMNS, token)

    def insert_watchlist_rows(self, rows: list[dict], token: str) -> None:
        self._insert_rows("post_watchlist_checks", rows, WATCHLIST_COLUMNS, token)
