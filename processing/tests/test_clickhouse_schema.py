"""Exercise normalized schema upgrades against a disposable ClickHouse database."""

import json
import os
from uuid import uuid4

import pytest

from bluesky_processing.clickhouse import CHECK_COUNTER_COLUMNS, ClickHouseClient, INTERACTION_COLUMNS, POST_COLUMNS
from bluesky_processing.config import Settings

pytestmark = pytest.mark.skipif(
    os.environ.get("PROCESSING_STORAGE_TESTS") != "1",
    reason="Set PROCESSING_STORAGE_TESTS=1 with ClickHouse available",
)


def test_upgrade_preserves_business_rows_rollups_and_insert_retry(monkeypatch):
    from bluesky_processing import __main__ as cli

    base = Settings()
    database = "acceptance_schema_" + uuid4().hex[:12]
    admin = ClickHouseClient(base)
    admin.execute(f"CREATE DATABASE {database}")
    settings = base.model_copy(update={"clickhouse_database": database})
    client = ClickHouseClient(settings)
    monkeypatch.setattr(cli, "Settings", lambda: settings)

    def command(name):
        monkeypatch.setattr("sys.argv", ["bluesky-processing", name])
        cli.main()

    def columns(table):
        return [row["name"] for row in map(json.loads, client.execute(
            f"DESCRIBE TABLE {table} FORMAT JSONEachRow").splitlines())]

    def indexes(table):
        return client.execute("SELECT name FROM system.data_skipping_indices WHERE database = "
                              f"'{database}' AND table = '{table}' ORDER BY name FORMAT TSV").split()

    def totals():
        return {table: int(client.execute(f"SELECT sumMerge(post_count_state) FROM {table}"))
                for table in ("tag_minute", "tag_hour", "topic_minute", "topic_hour")}

    post = dict(record_uri="at://did:plc:author/app.bsky.feed.post/p", operation="create",
                author_did="did:plc:author", event_time="2026-11-02T03:00:00.123456Z",
                post_created_at="2026-11-02T03:00:00.123456Z", text_raw="Spark",
                text_match="spark", lang="en", hashtags=["spark"], topic_ids=["tech"])
    post["ingest_time"] = "2026-11-03T03:00:00.654321Z"
    interaction = dict(source_record_uri="at://did:plc:actor/app.bsky.feed.like/l", operation="create",
                       interaction_type="like", actor_did="did:plc:actor", subject_uri=post["record_uri"],
                       event_time="2026-11-02T04:00:00.654321Z", subject_author_did=post["author_did"],
                       subject_created_at=post["post_created_at"], subject_text=post["text_raw"],
                       subject_lang="en", subject_hashtags=["spark"], subject_topic_ids=["tech"],
                       ingest_time=post["ingest_time"])

    def insert_post(row=None):
        row = row or post
        client.execute(f"INSERT INTO post_changes ({', '.join(row)}) FORMAT JSONEachRow",
                       (json.dumps(row) + "\n").encode(), date_time_input_format="best_effort",
                       deduplicate_insert="enable", deduplicate_blocks_in_dependent_materialized_views="1",
                       insert_deduplication_token="schema:post")

    try:
        command("init-clickhouse")
        command("init-clickhouse")
        assert indexes("post_changes") == ["idx_hashtags", "idx_topic_ids"]
        assert columns("post_changes") == list(POST_COLUMNS)
        assert columns("interaction_changes") == list(INTERACTION_COLUMNS)
        assert columns("post_watchlist_checks") == ["record_uri", "operation", "event_time", "matches", "ingest_time"]
        for table, fields in CHECK_COUNTER_COLUMNS.items():
            assert columns(f"{table}_check_counter") == list(fields)
        sorting_keys = {row["name"]: row["sorting_key"] for row in map(json.loads, client.execute(
            f"SELECT name, sorting_key FROM system.tables WHERE database = '{database}' FORMAT JSONEachRow").splitlines())}
        assert sorting_keys["post_changes"] == "event_time, record_uri"
        assert sorting_keys["post_watchlist_checks"] == "event_time, record_uri"
        assert sorting_keys["interaction_changes"] == "event_time, subject_uri, interaction_type"
        assert sorting_keys["post_changes_check_counter"] == "ingest_time, record_uri"
        assert sorting_keys["post_watchlist_checks_check_counter"] == "ingest_time, record_uri"
        assert sorting_keys["interaction_changes_check_counter"] == "source_record_uri, interaction_type, ingest_time"
        # Reproduce the old schema without resetting tables, data or materialized views.
        legacy = {"source": "LowCardinality(String)", "ingest_mode": "LowCardinality(String)",
                  "job_id": "Nullable(UInt64)", "source_seq": "UInt64",
                  "source_time": "Nullable(DateTime64(6, 'UTC'))",
                  "source_witnessed_at": "Nullable(DateTime64(6, 'UTC'))",
                  "collector_ingest_time": "DateTime64(6, 'UTC')", "kafka_topic": "String",
                  "kafka_partition": "Int32", "kafka_offset": "Int64",
                  "kafka_timestamp": "DateTime64(6, 'UTC')", "ingested_at": "DateTime64(6, 'UTC')"}
        for table, fields in (("post_changes", legacy), ("interaction_changes", {
                name: kind for name, kind in legacy.items() if name in {"kafka_topic", "kafka_partition", "kafka_offset"}})):
            client.execute(f"ALTER TABLE {table} " + ", ".join(
                f"ADD COLUMN {name} {kind}" for name, kind in fields.items()))
        legacy_values = {name: None if "Nullable" in kind else post["event_time"] if kind.startswith("DateTime")
                         else "test" if "String" in kind else 0 for name, kind in legacy.items()}
        insert_post({**post, **legacy_values})
        old_outbox = {**interaction, "kafka_topic": "test", "kafka_partition": 0, "kafka_offset": 42}
        client.execute(f"INSERT INTO interaction_changes ({', '.join(old_outbox)}) FORMAT JSONEachRow",
                       (json.dumps(old_outbox) + "\n").encode(), date_time_input_format="best_effort",
                       deduplicate_insert="enable", insert_deduplication_token="schema:interaction")
        before_posts = client.execute(f"SELECT {', '.join(POST_COLUMNS)} FROM post_changes FORMAT JSONEachRow")
        before_interactions = client.execute(
            f"SELECT {', '.join(INTERACTION_COLUMNS)} FROM interaction_changes FORMAT JSONEachRow")
        assert totals() == {name: 1 for name in totals()}
        for _ in range(2):
            command("migrate-clickhouse")
        assert columns("post_changes") == list(POST_COLUMNS)
        assert columns("interaction_changes") == list(INTERACTION_COLUMNS)
        insert_post()
        client.insert_interaction_rows([old_outbox], "schema:interaction")
        assert client.execute("SELECT * FROM post_changes FORMAT JSONEachRow") == before_posts
        assert client.execute("SELECT * FROM interaction_changes FORMAT JSONEachRow") == before_interactions
        assert totals() == {name: 1 for name in totals()}
        # New writes still feed both minute and hour rollups after upgrading.
        post["record_uri"] += "-new"
        client.execute(f"INSERT INTO post_changes ({', '.join(POST_COLUMNS)}) FORMAT JSONEachRow",
                       (json.dumps(post) + "\n").encode(), date_time_input_format="best_effort")
        assert totals() == {name: 2 for name in totals()}
        client.check_target()
        client.check_interaction_target()
    finally:
        admin.execute(f"DROP DATABASE {database}")
