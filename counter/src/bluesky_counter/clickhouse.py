"""ClickHouse HTTP client for counter_counts."""

from __future__ import annotations

import json
from pathlib import Path

import httpx

from bluesky_counter.accumulator import COUNTER_COLUMNS
from bluesky_counter.config import Settings


class ClickHouseClient:
    def __init__(self, cfg: Settings) -> None:
        self._url = str(cfg.clickhouse_url).rstrip("/")
        self._database = cfg.clickhouse_database
        self._user = cfg.clickhouse_user
        self._password = cfg.clickhouse_password.get_secret_value()
        self._timeout = cfg.clickhouse_timeout_seconds

    def execute(self, statement: str, content: bytes | None = None, **query_params: str) -> str:
        params = {"database": self._database, "query": statement, **query_params}
        headers = {
            "X-ClickHouse-User": self._user,
            "X-ClickHouse-Key": self._password,
        }
        with httpx.Client(timeout=self._timeout) as client:
            response = client.post(self._url, params=params, headers=headers, content=content or b"")
            response.raise_for_status()
            return response.text

    def apply_migrations(self, directory: Path) -> list[str]:
        applied: list[str] = []
        for path in sorted(directory.glob("*.sql")):
            text = path.read_text(encoding="utf-8")
            for statement in text.split(";"):
                if statement.strip():
                    self.execute(statement)
            applied.append(path.name)
        return applied

    def insert_counter_rows(self, rows: list[dict]) -> None:
        if not rows:
            return
        payload = "\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n"
        self.execute(
            f"INSERT INTO counter_counts ({', '.join(COUNTER_COLUMNS)}) FORMAT JSONEachRow",
            payload.encode("utf-8"),
            date_time_input_format="best_effort",
            session_timezone="UTC",
        )