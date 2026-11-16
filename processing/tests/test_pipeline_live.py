"""Opt-in real Kafka -> Hazelcast/AppView -> enriched Kafka -> ClickHouse acceptance."""

import json
import os
from datetime import datetime
from pathlib import Path
from uuid import uuid4

import pytest

pytestmark = pytest.mark.skipif(os.environ.get("PROCESSING_LIVE_TESTS") != "1",
                               reason="Requires Kafka, Hazelcast, PostgreSQL and ClickHouse")


@pytest.mark.parametrize("counters_enabled", [False, True])
def test_kafka_cache_hydration_and_separate_clickhouse_consumer(tmp_path, monkeypatch, appview_server, counters_enabled):
    import psycopg
    from psycopg import sql
    from psycopg.conninfo import make_conninfo
    from kafka import KafkaProducer
    from kafka.admin import KafkaAdminClient, NewTopic
    from bluesky_processing import __main__ as cli
    from bluesky_processing.config import Settings
    from bluesky_processing.clickhouse import ClickHouseClient
    from bluesky_processing.metadata_cache import MetadataCache
    from bluesky_processing.pipeline import prepare_run, start_processing
    from bluesky_processing.interaction_sink import start_interaction_sink
    from bluesky_processing.spark import create_session
    from bluesky_processing.hashtags import HashtagStore
    from bluesky_processing.topics import TopicStore
    from bluesky_processing.watchlists import WatchlistStore

    base = Settings()
    suffix = uuid4().hex[:12]
    database = "acceptance_" + suffix
    raw_topic, output_topic = "acceptance.raw." + suffix, "acceptance.enriched." + suffix
    admin = KafkaAdminClient(bootstrap_servers=base.kafka_bootstrap)
    pg = psycopg.connect(base.postgres_dsn.get_secret_value(), autocommit=True)
    pg.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(database)))
    ClickHouseClient(base).execute(f"CREATE DATABASE {database}")
    settings = Settings(_env_file=None, kafka_bootstrap=base.kafka_bootstrap, kafka_topic=raw_topic,
        kafka_interaction_topic=output_topic, clickhouse_url=base.clickhouse_url,
        clickhouse_user=base.clickhouse_user, clickhouse_password=base.clickhouse_password,
        clickhouse_database=database, postgres_dsn=make_conninfo(base.postgres_dsn.get_secret_value(), dbname=database),
        hazelcast_members=base.hazelcast_members, hazelcast_map_name="acceptance-" + suffix,
        data_dir=tmp_path/"data", checkpoint_dir=tmp_path/"checkpoints", cache_dir=base.cache_dir,
        appview_url=appview_server.url, clickhouse_check_counters_enabled=counters_enabled)
    spark = producer = query = cache = None
    try:
        admin.create_topics([NewTopic(raw_topic, 1, 1), NewTopic(output_topic, 1, 1)])
        monkeypatch.setattr(cli, "Settings", lambda: settings)
        for command in ["init-postgres", "init-clickhouse"]:
            monkeypatch.setattr("sys.argv", ["bluesky-processing", command])
            cli.main()
        tags = HashtagStore(settings)
        tags.set_enabled("spark", True)
        TopicStore(settings).upsert("tech", "Tech", hashtags=["untracked"])
        WatchlistStore(settings).upsert("brand", "Brand", ["spark"])
        WatchlistStore(settings).upsert("brand-two", "Brand two", ["spark"])
        spark = create_session(settings, with_kafka=True)
        spark.sparkContext.setLogLevel("ERROR")
        cache = MetadataCache(settings)
        producer = KafkaProducer(bootstrap_servers=settings.kafka_bootstrap)
        source_run = prepare_run(settings)

        def drain_source():
            nonlocal query
            query = start_processing(spark, settings, source_run, available_now=True)
            try:
                assert query.awaitTermination(90)
            finally:
                if query.isActive:
                    query.stop()
                query.enrichment_runtime.close()
                query = None

        # Establish latest offsets before publishing the first input batch.
        drain_source()
        target = "at://did:plc:author/app.bsky.feed.post/post"
        remote = "at://did:plc:remote/app.bsky.feed.post/remote"
        appview_server.posts[remote] = {"uri": remote, "author": {"did": "did:plc:remote"},
            "record": {"text": "Remote Spark", "createdAt": "2020-01-01T00:00:00Z",
                       "tags": ["spark", "untracked"], "langs": ["vi-VN"]}}

        def send(key, kind, **record):
            value = {"schema_version": 1, "ingest": {"source": "jetstream", "mode": "realtime",
                    "ingest_time": "2026-11-11T10:05:00.654321+07:00"},
                "message": {"payload": {"did": "did:plc:author", "collection": "app.bsky.feed." + kind,
                    "rkey": key, "operation": "create", "record": {
                        "createdAt": "2026-11-10T10:00:00.123456+07:00", **record}}}}
            producer.send(raw_topic, value=json.dumps(value).encode()).get(timeout=20)

        send("post", "post", text="Spark post", tags=["spark", "untracked"], langs=["vi-VN"],
             reply={"parent": {"uri": remote}},
             embed={"$type": "app.bsky.embed.record", "record": {"uri": remote}})
        send("like", "like", subject={"uri": target})
        send("repost", "repost", subject={"uri": target})
        drain_source()
        client = ClickHouseClient(settings)
        assert int(client.execute("SELECT count() FROM post_changes")) == 1
        assert int(client.execute("SELECT count() FROM interaction_changes")) == 0
        assert appview_server.requests == [[remote]]
        assert cache.lookup([target])[target]["hashtags"] == ["spark", "untracked"]
        assert cache.lookup([remote])[remote]["topic_ids"] == ["tech"]
        assert not (settings.bronze_dir/"appview").exists()
        assert not list(settings.data_dir.rglob('*.sqlite3'))
        sink_run = prepare_run(settings, interactions=True)
        query = start_interaction_sink(spark, settings, sink_run, available_now=True)
        assert query.awaitTermination(90)
        query = None
        interactions = [json.loads(line) for line in client.execute(
            "SELECT interaction_type,event_time,subject_created_at,subject_hashtags,subject_topic_ids "
            "FROM interaction_changes ORDER BY interaction_type FORMAT JSONEachRow").splitlines()]
        assert [r["interaction_type"] for r in interactions] == ["like", "quote", "reply", "repost"]
        assert all(r["subject_hashtags"] == ["spark"] and r["subject_topic_ids"] == ["tech"] for r in interactions)
        assert all(r["event_time"] == "2026-11-10 03:00:00.123456" for r in interactions)
        assert sum(r["subject_created_at"].startswith("2020") for r in interactions) == 2
        assert int(client.execute("SELECT count() FROM post_watchlist_checks")) == 1
        assert int(client.execute("SELECT length(matches) FROM post_watchlist_checks")) == 2
        for table, count in (("post_changes", 1), ("post_watchlist_checks", 1), ("interaction_changes", 4)):
            assert int(client.execute(f"SELECT count() FROM {table}_check_counter")) == (
                count if counters_enabled else 0)
            assert "ingest_time" not in client.execute(f"DESCRIBE TABLE {table}")
            if counters_enabled:
                assert int(client.execute(f"SELECT count() FROM {table}_check_counter "
                    "WHERE ingest_time >= '2026-11-11 03:05:00' AND ingest_time < '2026-11-11 03:06:00'")) == count
                assert client.execute(f"SELECT DISTINCT toString(ingest_time) FROM {table}_check_counter").strip() == (
                    "2026-11-11 03:05:00.654321")
                assert int(client.execute(f"SELECT count() FROM {table}_check_counter "
                    "WHERE ingest_time < '2026-11-11 00:00:00'")) == 0
        counter_query = (Path(__file__).resolve().parents[2] / "clickhouse" / "queries" / "check_ingest_counts.sql").read_text()
        counts = {row["dataset"]: (int(row["row_count"]), int(row["distinct_activity_count"]))
                  for row in map(json.loads, client.execute(counter_query.rstrip().rstrip(";") + " FORMAT JSONEachRow",
                      param_from="2026-11-11 03:05:00", param_to="2026-11-11 03:06:00").splitlines())}
        assert counts == {table: (count, count) if counters_enabled else (0, 0)
                          for table, count in (("post_changes", 1), ("post_watchlist_checks", 1), ("interaction_changes", 4))}
        # Normalized data independently agrees with the four BR3 activity counters.
        score = client.execute("SELECT sumMerge(interaction_count_state) FROM post_interaction_minute")
        assert int(score) == 4
        # Resume the sink without inserting anything again.
        assert prepare_run(settings, interactions=True, resume=True) == sink_run
        query = start_interaction_sink(spark, settings, sink_run, available_now=True)
        assert query.awaitTermination(90)
        query = None
        assert int(client.execute("SELECT count() FROM interaction_changes")) == 4
        assert int(client.execute("SELECT count() FROM interaction_changes_check_counter")) == (
            4 if counters_enabled else 0)
        # Eviction makes the old target a miss and refreshes metadata through AppView.
        cache.map.evict(target)
        appview_server.posts[target] = {"uri": target, "author": {"did": "did:plc:author"},
            "record": {"text": "Refetched", "createdAt": "2020-01-01T00:00:00Z", "tags": ["spark"]}}
        tags.set_enabled("spark", False)
        send("new-like", "like", subject={"uri": target})
        drain_source()
        query = start_interaction_sink(spark, settings, sink_run, available_now=True)
        assert query.awaitTermination(90)
        query = None
        assert client.execute("SELECT subject_hashtags FROM interaction_changes WHERE source_record_uri "
            "LIKE '%/new-like' FORMAT JSONEachRow").strip() == '{"subject_hashtags":[]}'
        assert len(appview_server.requests) == 2
        # An insert failure is deliberately acknowledged by the sink checkpoint.
        send("failed-insert", "like", subject={"uri": target})
        drain_source()
        with monkeypatch.context() as patch:
            def fail_insert(*args, **kwargs):
                raise RuntimeError("simulated CH insert failure")
            patch.setattr(ClickHouseClient, "insert_interaction_rows", fail_insert)
            query = start_interaction_sink(spark, settings, sink_run, available_now=True)
            assert query.awaitTermination(90)
            query = None
        query = start_interaction_sink(spark, settings, sink_run, available_now=True)
        assert query.awaitTermination(90)
        query = None
        assert int(client.execute("SELECT count() FROM interaction_changes")) == 5
        assert int(client.execute("SELECT count() FROM interaction_changes_check_counter")) == (
            5 if counters_enabled else 0)
    finally:
        if query is not None and query.isActive:
            query.stop()
        if producer is not None:
            producer.close()
        if cache is not None:
            cache.map.destroy()
            cache.close()
        if spark is not None:
            spark.stop()
        admin.delete_topics([raw_topic, output_topic])
        admin.close()
        ClickHouseClient(base).execute(f"DROP DATABASE IF EXISTS {database}")
        pg.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(database)))
        pg.close()
