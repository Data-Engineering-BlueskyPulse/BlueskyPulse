"""Opt-in PostgreSQL + Spark + ClickHouse acceptance with disposable databases."""

import json
import os
from collections import Counter
from datetime import datetime, timezone
from uuid import uuid4

import pytest

pytestmark = pytest.mark.skipif(
    os.environ.get("PROCESSING_STORAGE_TESTS") != "1",
    reason="Set PROCESSING_STORAGE_TESTS=1 with PostgreSQL and ClickHouse available",
)


def test_tracked_silver_bronze_and_minute_hour_rollups(tmp_path, monkeypatch, runtime):
    import psycopg
    from psycopg import sql
    from psycopg.conninfo import make_conninfo
    from bluesky_processing.config import Settings
    from bluesky_processing import __main__ as cli
    from bluesky_processing.clickhouse import ClickHouseClient
    from bluesky_processing.hashtags import HashtagStore, snapshot_for_batch
    from bluesky_processing.pipeline import prepare_run, process_batch
    from bluesky_processing.spark import create_session

    base = Settings()
    database = "acceptance_tags_" + uuid4().hex[:12]
    admin = psycopg.connect(base.postgres_dsn.get_secret_value(), autocommit=True)
    admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(database)))
    client = ClickHouseClient(base)
    client.execute(f"CREATE DATABASE {database}")
    spark = None
    try:
        settings = Settings(_env_file=None, postgres_dsn=make_conninfo(
            base.postgres_dsn.get_secret_value(), dbname=database),
            clickhouse_url=base.clickhouse_url, clickhouse_user=base.clickhouse_user,
            clickhouse_password=base.clickhouse_password, clickhouse_database=database,
            data_dir=tmp_path / "data", checkpoint_dir=tmp_path / "checkpoints",
            cache_dir=tmp_path / "cache", clickhouse_batch_rows=2, clickhouse_check_counters_enabled=True)
        client = ClickHouseClient(settings)
        monkeypatch.setattr(cli, "Settings", lambda: settings)
        for command in ["init-postgres", "init-clickhouse", "init-clickhouse"]:
            monkeypatch.setattr("sys.argv", ["bluesky-processing", command])
            cli.main()
        store = HashtagStore(settings)
        store.initialize()
        store.set_enabled("#SPARK", True)
        store.set_enabled("spark", True)
        first = store.snapshot()
        assert first.hashtags == ("spark",)
        store.set_enabled("spark", False)
        assert store.snapshot().hashtags == ()
        store.set_enabled("spark", True)
        store.set_enabled("Kafka", True)
        snapshot = store.snapshot()
        assert snapshot.hashtags == ("kafka", "spark")
        fixtures = [
            ("2020-01-01T00:00:00Z", ["SPARK", "spark", "other"]),
            ("2026-11-10T00:00:00Z", ["spark"]),
            ("2026-11-10T00:01:00Z", ["spark"]),
            ("2026-11-10T00:02:00Z", []),
            ("2026-11-10T00:03:00Z", ["spark", "Kafka", "other"]),
        ]
        spark = create_session(settings)
        spark.sparkContext.setLogLevel("ERROR")
        rows = []
        for offset, (created, tags) in enumerate(fixtures):
            value = {"schema_version": 1,
                     "ingest": {"source": "jetstream", "mode": "realtime", "job_id": 1,
                                "ingest_time": "2026-01-01T00:00:00Z"},
                     "message": {"payload": {"seq": offset, "did": "did:plc:tags",
                         "collection": "app.bsky.feed.post", "rkey": str(offset), "operation": "create",
                         "time": "2026-01-01T00:00:00Z", "record": {
                             "createdAt": created, "text": "HỌC Spark", "langs": ["vi-VN"], "tags": tags}}}}
            rows.append((bytearray(json.dumps(value).encode()), offset, datetime(2026, 1, 1)))
        records = spark.createDataFrame(rows, "value BINARY, offset LONG, timestamp TIMESTAMP").selectExpr(
            "CAST(NULL AS BINARY) AS key", "value", "'acceptance.tags' AS topic",
            "0 AS partition", "offset", "timestamp", "0 AS timestampType",
            "CAST(array() AS ARRAY<STRUCT<key:STRING,value:BINARY>>) AS headers")
        from bluesky_processing.watchlists import WatchlistStore

        watchlists = WatchlistStore(settings)
        watchlists.upsert("spark", "Spark", ["học spark", "spark"])
        run = prepare_run(settings)
        real_insert = ClickHouseClient.insert_watchlist_checks

        def lost_ack(self, checks, run_id, batch_id):
            real_insert(self, checks, run_id, batch_id)
            raise RuntimeError("simulated lost acknowledgement after watchlist insert")

        with monkeypatch.context() as patch:
            patch.setattr(ClickHouseClient, "insert_watchlist_checks", lost_ack)
            with pytest.raises(RuntimeError, match="lost acknowledgement"):
                process_batch(records, 0, settings, run, runtime)
        watchlists.set_enabled("spark", False)
        process_batch(records, 0, settings, run, runtime)
        assert int(client.execute("SELECT count() FROM post_watchlist_checks")) == 5
        for table in ("watchlist_minute", "watchlist_hour"):
            assert int(client.execute(f"SELECT sumMerge(mention_count_state) FROM {table}")) == 5
        saved = snapshot_for_batch(store, run.checkpoint, 0)
        assert saved.hashtags == snapshot.hashtags
        posts = [json.loads(line) for line in client.execute(
            "SELECT record_uri, hashtags, text_match FROM post_changes ORDER BY record_uri FORMAT JSONEachRow"
        ).splitlines()]
        assert [post["hashtags"] for post in posts] == [["spark"], ["spark"], ["spark"], [], ["kafka", "spark"]]
        assert all(post["text_match"] == "học spark" for post in posts)
        raw = spark.read.option("recursiveFileLookup", "true").parquet(settings.bronze_raw_dir.as_uri())
        original = json.loads(raw.orderBy("kafka_offset").first().raw_json)
        assert original["message"]["payload"]["record"]["tags"] == fixtures[0][1]
        assert raw.count() == 5
        expected_minute, expected_hour = Counter(), Counter()
        for (created, _), post in zip(fixtures, posts):
            instant = datetime.fromisoformat(created).astimezone(timezone.utc)
            for tag in post["hashtags"]:
                expected_minute[(tag, instant.strftime("%Y-%m-%d %H:%M:00"))] += 1
                expected_hour[(tag, instant.strftime("%Y-%m-%d %H:00:00"))] += 1

        def rollup(table):
            values = client.execute(f"SELECT tag, bucket_time, sumMerge(post_count_state) AS n "
                                    f"FROM {table} GROUP BY tag, bucket_time FORMAT JSONEachRow")
            return {(r["tag"], r["bucket_time"]): int(r["n"]) for r in map(json.loads, values.splitlines())}

        assert rollup("tag_minute") == expected_minute
        assert rollup("tag_hour") == expected_hour
        store.set_enabled("spark", False)
        store.set_enabled("kafka", False)
        process_batch(records, 0, settings, run, runtime)
        assert int(client.execute("SELECT count() FROM post_changes")) == 5
        assert int(client.execute("SELECT count() FROM post_changes_check_counter")) == 5
        assert int(client.execute("SELECT count() FROM post_watchlist_checks_check_counter")) == 5
        assert client.execute("SELECT DISTINCT toString(ingest_time) FROM post_changes_check_counter").strip() == (
            "2026-01-01 00:00:00.000000")
        assert rollup("tag_minute") == expected_minute
        assert rollup("tag_hour") == expected_hour
        assert snapshot_for_batch(store, run.checkpoint, 0) == saved
        # A subsequent batch must load the new configuration, unlike a retry.
        from pyspark.sql import functions as F

        value["message"]["payload"]["rkey"] = "new-disabled"
        value["message"]["payload"]["seq"] = 5
        value["message"]["payload"]["record"]["createdAt"] = datetime.now(timezone.utc).isoformat()
        next_records = records.where("offset = 4").withColumn(
            "value", F.lit(bytearray(json.dumps(value).encode()))
        ).withColumn("offset", F.lit(5).cast("long"))
        disabled = settings.model_copy(update={"clickhouse_check_counters_enabled": False})
        client.set_check_counters_enabled(False)
        assert prepare_run(disabled, resume=True) == run
        process_batch(next_records, 1, disabled, run, runtime)
        assert int(client.execute("SELECT count() FROM post_changes")) == 6
        assert int(client.execute("SELECT count() FROM post_changes_check_counter")) == 5
        assert client.execute("SELECT hashtags FROM post_changes WHERE record_uri = "
                              "'at://did:plc:tags/app.bsky.feed.post/new-disabled' FORMAT JSONEachRow").strip() == '{"hashtags":[]}'
        assert rollup("tag_minute") == expected_minute
        assert rollup("tag_hour") == expected_hour
        assert snapshot_for_batch(store, run.checkpoint, 1).hashtags != saved.hashtags
    finally:
        if spark is not None:
            spark.stop()
        client.execute(f"DROP DATABASE {database}")
        admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(database)))
        admin.close()
