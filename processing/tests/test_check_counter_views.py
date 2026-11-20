"""Real ClickHouse counter lifecycle, projections, retry and existing-data upgrade."""

import json
import os
from uuid import uuid4

import pytest

from bluesky_processing.clickhouse import CHECK_COUNTER_COLUMNS, CHECK_COUNTER_VIEWS, ClickHouseClient
from bluesky_processing.config import Settings

pytestmark = pytest.mark.skipif(os.environ.get("PROCESSING_STORAGE_TESTS") != "1",
                               reason="Set PROCESSING_STORAGE_TESTS=1 with ClickHouse available")


def test_counter_views_attach_detach_without_backfill_and_match_each_normalized_row(monkeypatch):
    from bluesky_processing import __main__ as cli

    base = Settings()
    database = "acceptance_counter_mv_" + uuid4().hex[:12]
    admin = ClickHouseClient(base)
    admin.execute(f"CREATE DATABASE {database}")
    settings = base.model_copy(update={"clickhouse_database": database, "clickhouse_check_counters_enabled": False})
    client = ClickHouseClient(settings)
    monkeypatch.setattr(cli, "Settings", lambda: settings)

    def command(name):
        monkeypatch.setattr("sys.argv", ["bluesky-processing", name])
        cli.main()

    ingest = "2026-11-16T03:05:00.654321Z"

    def insert_batch(suffix):
        for table in CHECK_COUNTER_COLUMNS:
            if table == "interaction_changes":
                rows = [{"source_record_uri": suffix, "operation": "create", "interaction_type": kind,
                         "subject_uri": "target", "event_time": "2020-01-01T00:00:00Z",
                         "subject_created_at": "2020-01-01T00:00:00Z", "ingest_time": ingest}
                        for kind in ("reply", "quote")]
            else:
                rows = [{"record_uri": suffix, "operation": "create", "event_time": "2020-01-01T00:00:00Z",
                         "ingest_time": ingest}]
                if table == "post_watchlist_checks":
                    rows[0]["matches"] = [{"watchlist_id": name, "matched_keywords": ["spark"]}
                                          for name in ("one", "two")]
            client._insert_rows(table, rows, tuple(rows[0]), f"{table}:{suffix}")

    def counts(counter=False):
        return {table: int(client.execute(f"SELECT count() FROM {table}" + ("_check_counter" if counter else "")))
                for table in CHECK_COUNTER_COLUMNS}

    def expected(n):
        return {table: n * (2 if table == "interaction_changes" else 1) for table in CHECK_COUNTER_COLUMNS}

    try:
        command("init-clickhouse")
        assert client.check_counter_status() == dict.fromkeys(CHECK_COUNTER_VIEWS, "detached")
        command("init-clickhouse")
        insert_batch("disabled")
        assert counts() == expected(1)
        assert counts(counter=True) == expected(0)

        for _ in range(2):
            client.set_check_counters_enabled(True)
        # Reinitializing with the default-off environment must preserve runtime state.
        command("init-clickhouse")
        assert set(client.check_counter_status().values()) == {"attached"}
        insert_batch("enabled")
        insert_batch("enabled")
        assert counts() == expected(2)
        assert counts(counter=True) == expected(1)
        for table, fields in CHECK_COUNTER_COLUMNS.items():
            projection = ", ".join(fields)
            key = "source_record_uri" if table == "interaction_changes" else "record_uri"
            normalized = client.execute(
                f"SELECT {projection} FROM {table} WHERE {key} = 'enabled' ORDER BY {projection} FORMAT JSONEachRow")
            counter = client.execute(
                f"SELECT {projection} FROM {table}_check_counter ORDER BY {projection} FORMAT JSONEachRow")
            assert counter == normalized
            assert all(row["ingest_time"] == "2026-11-16 03:05:00.654321"
                       for row in map(json.loads, counter.splitlines()))

        for _ in range(2):
            client.set_check_counters_enabled(False)
        command("init-clickhouse")
        command("migrate-clickhouse")
        assert set(client.check_counter_status().values()) == {"detached"}
        insert_batch("gap")
        assert counts() == expected(3)
        assert counts(counter=True) == expected(1)
        client.set_check_counters_enabled(True)
        assert counts(counter=True) == expected(1)
        insert_batch("reenabled")
        assert counts() == expected(4)
        assert counts(counter=True) == expected(2)
    finally:
        admin.execute(f"DROP DATABASE {database} SYNC")


def test_existing_rows_gain_unknown_ingest_time_without_counter_backfill(monkeypatch):
    from bluesky_processing import __main__ as cli

    base = Settings()
    database = "acceptance_counter_upgrade_" + uuid4().hex[:12]
    admin = ClickHouseClient(base)
    admin.execute(f"CREATE DATABASE {database}")
    settings = base.model_copy(update={"clickhouse_database": database, "clickhouse_check_counters_enabled": False})
    client = ClickHouseClient(settings)
    monkeypatch.setattr(cli, "Settings", lambda: settings)
    monkeypatch.setattr("sys.argv", ["bluesky-processing", "init-clickhouse"])
    try:
        cli.main()
        # Simulate a deployed schema from before ingestion timestamps were stored.
        client.set_check_counters_enabled(True)
        for name in CHECK_COUNTER_VIEWS:
            client.execute(f"DROP VIEW {name} SYNC")
        for table in CHECK_COUNTER_COLUMNS:
            client.execute(f"ALTER TABLE {table} DROP COLUMN ingest_time")
        client.execute("INSERT INTO post_changes (record_uri, operation, event_time) "
                       "VALUES ('old', 'create', '2020-01-01 00:00:00')")
        monkeypatch.setattr("sys.argv", ["bluesky-processing", "migrate-clickhouse"])
        cli.main()
        cli.main()
        assert client.execute("SELECT record_uri FROM post_changes").strip() == "old"
        assert client.execute("SELECT toString(ingest_time) FROM post_changes").strip() == "1970-01-01 00:00:00.000000"
        assert int(client.execute("SELECT count() FROM post_changes_check_counter")) == 0
        assert set(client.check_counter_status().values()) == {"detached"}
    finally:
        admin.execute(f"DROP DATABASE {database} SYNC")
