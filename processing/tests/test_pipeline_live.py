"""Opt-in Kafka -> Bronze -> tracked Silver -> rollup acceptance in isolated stores."""

import json
import os
from collections import Counter
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing.config import Settings
from bluesky_processing.hashtags import HashtagStore, snapshot_for_batch
from bluesky_processing.watchlists import WatchlistStore, watchlist_snapshot_for_batch
from bluesky_processing.topics import TopicStore, topic_snapshot_for_batch
from bluesky_processing.pipeline import prepare_run, process_batch, start_processing
from bluesky_processing.spark import create_session

pytestmark = pytest.mark.skipif(
    os.environ.get("PROCESSING_LIVE_TESTS") != "1",
    reason="Set PROCESSING_LIVE_TESTS=1 with Kafka, PostgreSQL and ClickHouse available",
)


def test_direct_clickhouse_latest_resume_and_fresh_restart(tmp_path, monkeypatch, appview_server):
    import psycopg
    from psycopg import sql
    from psycopg.conninfo import make_conninfo
    from bluesky_processing import __main__ as cli

    suffix = uuid4().hex[:12]
    topic = f"bsky.acceptance.direct.{suffix}"
    database = f"acceptance_{suffix}"
    from bluesky_processing.enrichment import enrich_once
    from bluesky_processing.enrichment_state import EnrichmentState

    base = Settings()
    pg_admin = psycopg.connect(base.postgres_dsn.get_secret_value(), autocommit=True)
    pg_admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(database)))
    ClickHouseClient(base).execute(f"CREATE DATABASE {database}")
    settings = Settings(_env_file=None, kafka_topic=topic, clickhouse_database=database,
                        postgres_dsn=make_conninfo(base.postgres_dsn.get_secret_value(), dbname=database),
                        data_dir=tmp_path / "data", checkpoint_dir=tmp_path / "checkpoints",
                        appview_url=appview_server.url)
    client = ClickHouseClient(settings)
    spark = producer = admin = query = None
    topic_created = False
    created_at = {}
    try:
        monkeypatch.setattr(cli, "Settings", lambda: settings)
        for command in ("init-postgres", "init-clickhouse"):
            monkeypatch.setattr("sys.argv", ["bluesky-processing", command])
            cli.main()
        store = HashtagStore(settings)
        topics = TopicStore(settings)
        watchlists = WatchlistStore(settings)
        for args in [
            ["set-watchlist", "--watchlist-id", "brand", "--name", "Brand", "--keyword", "Spark",
             "--keyword", "SPARK", "--keyword", "học spark"],
            ["set-watchlist", "--watchlist-id", "second", "--name", "Second", "--keyword", "spark"],
        ]:
            monkeypatch.setattr("sys.argv", ["bluesky-processing", *args])
            cli.main()
        assert watchlists.snapshot().watchlists[0].keywords == ("học spark", "spark")
        expected_watches = {1: [("brand", ["học spark", "spark"]), ("second", ["spark"])]}
        for args in [
            ["set-topic", "--topic-id", "tech", "--name", "Technology", "--keyword", "Spark",
             "--keyword", "SPARK", "--topic-hashtag", "#Kafka"],
            ["set-topic", "--topic-id", "tag_only", "--name", "Untracked hashtag topic", "--topic-hashtag", "other"],
        ]:
            monkeypatch.setattr("sys.argv", ["bluesky-processing", *args])
            cli.main()
        assert topics.snapshot().topics[1].keywords == ("spark",)
        expected_topics = {1: ["tag_only", "tech"]}
        store.set_enabled("#SPARK", True)
        activation = datetime.fromisoformat(store.snapshot().intervals[0][1])
        first_created = (activation + timedelta(seconds=1)).astimezone(timezone.utc).replace(microsecond=123456)
        spark = create_session(settings, with_kafka=True)
        spark.sparkContext.setLogLevel("ERROR")
        jvm = spark._jvm
        props = jvm.java.util.Properties()
        props.setProperty("bootstrap.servers", settings.kafka_bootstrap)
        admin = jvm.org.apache.kafka.clients.admin.AdminClient.create(props)
        new_topic = jvm.org.apache.kafka.clients.admin.NewTopic(topic, 1, 1)
        config = jvm.java.util.HashMap()
        config.put("retention.ms", "3600000")
        new_topic.configs(config)
        admin.createTopics(jvm.java.util.Collections.singletonList(new_topic)).all().get()
        topic_created = True
        props.setProperty("key.serializer", "org.apache.kafka.common.serialization.StringSerializer")
        props.setProperty("value.serializer", "org.apache.kafka.common.serialization.StringSerializer")
        producer = jvm.org.apache.kafka.clients.producer.KafkaProducer(props)

        def send(number, collection="post", created=None):
            instant = created or datetime.now(timezone.utc)
            envelope = {
                "schema_version": 1,
                "ingest": {"source": "jetstream", "mode": "realtime", "job_id": 0,
                           "ingest_time": "2026-01-01T03:00:00.654321Z"},
                "message": {"payload": {
                    "seq": number, "did": "did:plc:acceptance", "collection": f"app.bsky.feed.{collection}",
                    "rkey": f"record-{number}", "operation": "create",
                    "time": "2026-01-01T02:00:00.222222Z",
                    "record": {"text": "HỌC Spark", "langs": ["vi-VN"],
                               "tags": ["SPARK", "Spark", "Kafka", "other"],
                               "createdAt": instant.isoformat()},
                }},
            }
            source_record = envelope["message"]["payload"]["record"]
            target = "at://did:plc:acceptance/app.bsky.feed.post/record-1"
            if collection in {"like", "repost"}:
                source_record["subject"] = {"uri": target}
            if number == 3:
                source_record["reply"] = {"parent": {"uri": target}, "root": {"uri": target}}
                source_record["embed"] = {"$type": "app.bsky.embed.recordWithMedia", "record": {
                    "$type": "app.bsky.embed.record", "record": {"uri": "at://did:plc:remote/app.bsky.feed.post/q"}}}
            record = jvm.org.apache.kafka.clients.producer.ProducerRecord(topic, json.dumps(envelope))
            metadata = producer.send(record).get()
            assert metadata.offset() == number
            created_at[number] = instant

        def count():
            return int(client.execute("SELECT count() FROM post_changes").strip())

        def rollup(table):
            result = client.execute(f"SELECT tag, bucket_time, sumMerge(post_count_state) AS n "
                                    f"FROM {table} GROUP BY tag, bucket_time FORMAT JSONEachRow")
            return {(r["tag"], r["bucket_time"]): int(r["n"]) for r in map(json.loads, result.splitlines())}

        def verify_language_rollups():
            source = """(
                SELECT record_uri AS uri, author_did AS author,
                       ifNull(nullIf(lang, ''), 'unknown') AS lang, event_time,
                       hashtags, topic_ids, 1 AS is_post, 0 AS responded
                FROM post_changes WHERE operation = 'create'
                UNION ALL
                SELECT subject_uri AS uri, subject_author_did AS author, subject_lang AS lang, event_time,
                       subject_hashtags AS hashtags, subject_topic_ids AS topic_ids,
                       0 AS is_post, interaction_type IN ('reply', 'quote') AS responded
                FROM interaction_changes WHERE operation = 'create'
            )"""
            for suffix, label, array in [("", "", ""), ("_topic", "topic_id", "topic_ids"),
                                         ("_hashtag", "hashtag", "hashtags")]:
                prefix = label + ", " if label else ""
                projection = f"arrayJoin({array}) AS {label}, " if label else ""
                raw_stats = "uniqExact(uri) AS active_posts"
                merged_stats = "uniqExactMerge(active_post_count_state) AS active_posts"
                if suffix != "_hashtag":
                    raw_stats += (", countIf(is_post = 1) AS new_posts, uniqExact(author) AS authors, "
                                  "countIf(is_post = 0) AS interactions, uniqExactIf(uri, responded = 1) AS responded_posts")
                    merged_stats += (", sumMerge(new_post_count_state) AS new_posts, uniqExactMerge(author_count_state) AS authors, "
                                     "sumMerge(interaction_count_state) AS interactions, "
                                     "uniqExactMerge(responded_post_count_state) AS responded_posts")
                for grain, bucket in [("minute", "toStartOfMinute"), ("hour", "toStartOfHour")]:
                    grouping = f"{prefix}lang, bucket_time"
                    expected = client.execute(
                        f"SELECT {projection}lang, {bucket}(event_time) AS bucket_time, {raw_stats} "
                        f"FROM {source} GROUP BY {grouping} ORDER BY {grouping} FORMAT JSONEachRow")
                    actual = client.execute(
                        f"SELECT {grouping}, {merged_stats} FROM language{suffix}_{grain} "
                        f"GROUP BY {grouping} ORDER BY {grouping} FORMAT JSONEachRow")
                    assert actual == expected

        def verify_author_topic_rollups():
            source = """(
                SELECT arrayJoin(topic_ids) AS topic_id, author_did, event_time,
                       1 AS is_post, CAST(NULL AS Nullable(String)) AS engager
                FROM post_changes WHERE operation = 'create'
                UNION ALL
                SELECT arrayJoin(subject_topic_ids) AS topic_id, subject_author_did AS author_did, event_time,
                       0 AS is_post, CAST(actor_did AS Nullable(String)) AS engager
                FROM interaction_changes WHERE operation = 'create' AND actor_did != subject_author_did
            )"""
            for grain, bucket in [("minute", "toStartOfMinute"), ("hour", "toStartOfHour")]:
                grouping = "topic_id, author_did, bucket_time"
                expected = client.execute(
                    f"SELECT topic_id, author_did, {bucket}(event_time) AS bucket_time, "
                    "countIf(is_post = 1) AS new_posts, countIf(is_post = 0) AS interactions, "
                    f"uniqExact(engager) AS engagers FROM {source} "
                    f"GROUP BY {grouping} ORDER BY {grouping} FORMAT JSONEachRow")
                actual = client.execute(
                    f"SELECT {grouping}, sumMerge(new_post_count_state) AS new_posts, "
                    "sumMerge(interaction_count_state) AS interactions, uniqExactMerge(engager_count_state) AS engagers "
                    f"FROM author_topic_{grain} GROUP BY {grouping} ORDER BY {grouping} FORMAT JSONEachRow")
                assert actual == expected

        def verify_posts_and_rollups(expected_tags):
            verify_language_rollups()
            verify_author_topic_rollups()
            result = client.execute("SELECT record_uri, matches FROM post_watchlist_checks "
                                    "ORDER BY record_uri FORMAT JSONEachRow")
            checks = list(map(json.loads, result.splitlines()))
            actual = {int(row["record_uri"].rsplit("-", 1)[1]):
                      [(m["watchlist_id"], m["matched_keywords"]) for m in row["matches"]] for row in checks}
            assert actual == expected_watches
            for table, time_format in [("watchlist_minute", "%Y-%m-%d %H:%M:00"),
                                       ("watchlist_hour", "%Y-%m-%d %H:00:00")]:
                values = client.execute(f"SELECT watchlist_id, bucket_time, sumMerge(mention_count_state) AS n "
                                        f"FROM {table} GROUP BY watchlist_id, bucket_time FORMAT JSONEachRow")
                actual_rollup = {(r["watchlist_id"], r["bucket_time"]): int(r["n"])
                                 for r in map(json.loads, values.splitlines())}
                expected_rollup = Counter()
                for offset, matches in expected_watches.items():
                    for watchlist_id, keywords in matches:
                        expected_rollup[(watchlist_id, created_at[offset].astimezone(timezone.utc).strftime(time_format))] += 1
                assert actual_rollup == expected_rollup
            result = client.execute("SELECT record_uri, hashtags, topic_ids, text_match, lang FROM post_changes "
                                    "ORDER BY record_uri FORMAT JSONEachRow")
            posts = list(map(json.loads, result.splitlines()))
            assert {int(row["record_uri"].rsplit("-", 1)[1]): row["hashtags"] for row in posts} == expected_tags
            assert {int(row["record_uri"].rsplit("-", 1)[1]): row["topic_ids"] for row in posts} == expected_topics
            for table, time_format in [("topic_minute", "%Y-%m-%d %H:%M:00"), ("topic_hour", "%Y-%m-%d %H:00:00")]:
                result = client.execute(f"SELECT topic_id, bucket_time, sumMerge(post_count_state) AS n "
                                        f"FROM {table} GROUP BY topic_id, bucket_time FORMAT JSONEachRow")
                actual = {(r["topic_id"], r["bucket_time"]): int(r["n"]) for r in map(json.loads, result.splitlines())}
                expected = Counter()
                for offset, topic_ids in expected_topics.items():
                    for topic_id in topic_ids:
                        expected[(topic_id, created_at[offset].astimezone(timezone.utc).strftime(time_format))] += 1
                assert actual == expected
            assert all(row["text_match"] == "học spark" and row["lang"] == "vi" for row in posts)
            for table, time_format in [("tag_minute", "%Y-%m-%d %H:%M:00"), ("tag_hour", "%Y-%m-%d %H:00:00")]:
                expected = Counter()
                for offset, tags in expected_tags.items():
                    for tag in tags:
                        expected[(tag, created_at[offset].astimezone(timezone.utc).strftime(time_format))] += 1
                assert rollup(table) == expected
            for suffix, label, source in [
                ("", "", ""), ("_by_hashtag", "hashtag", "subject_hashtags"),
                ("_by_topic", "topic_id", "subject_topic_ids"),
            ]:
                prefix = label + ", " if label else ""
                projection = f"arrayJoin({source}) AS {label}, " if label else ""
                for grain in ("minute", "hour"):
                    bucket = "toStartOfMinute" if grain == "minute" else "toStartOfHour"
                    grouping = f"{prefix}subject_uri, interaction_type, bucket_time"
                    expected = client.execute(
                        f"SELECT {projection}subject_uri, interaction_type, {bucket}(event_time) AS bucket_time, "
                        f"count() AS n FROM interaction_changes WHERE operation = 'create' "
                        f"GROUP BY {grouping} ORDER BY {grouping} FORMAT JSONEachRow")
                    actual = client.execute(
                        f"SELECT {grouping}, sumMerge(interaction_count_state) AS n "
                        f"FROM post_interaction{suffix}_{grain} "
                        f"GROUP BY {grouping} ORDER BY {grouping} FORMAT JSONEachRow")
                    assert actual == expected

        send(0, created=first_created)  # New queries must skip pre-existing backlog.
        first = prepare_run(settings)
        query = start_processing(spark, settings, first)
        query.processAllAvailable()
        assert count() == 0
        send(1, created=first_created)
        send(2, "like", first_created)
        query.processAllAvailable()
        verify_posts_and_rollups({1: ["spark"]})
        real_insert = ClickHouseClient.insert_interaction_rows

        def lost_interaction_ack(self, rows, token):
            real_insert(self, rows, token)
            raise RuntimeError("simulated interaction acknowledgement loss")

        with monkeypatch.context() as patch:
            patch.setattr(ClickHouseClient, "insert_interaction_rows", lost_interaction_ack)
            with pytest.raises(RuntimeError, match="acknowledgement loss"):
                enrich_once(settings)
        report = enrich_once(settings, state=EnrichmentState(settings))
        assert report["submitted_interactions"] == 1
        assert int(client.execute("SELECT count() FROM interaction_changes")) == 1
        assert report["pending_interactions"] == 0
        assert appview_server.requests == []  # L1 seeded full metadata, no HTTP for the like.
        source_id = str(query.id)

        monkeypatch.setattr("sys.argv", ["bluesky-processing", "disable-topic", "--topic-id", "tag_only"])
        cli.main()
        topics.upsert("tag_only", "Disabled remains disabled after edit", hashtags=["other"])
        assert topics.snapshot().topics[0].enabled is False
        topics.upsert("tech", "Technology changed", ["never matches"], ["absent"])
        monkeypatch.setattr("sys.argv", ["bluesky-processing", "disable-watchlist", "--watchlist-id", "second"])
        cli.main()
        watchlists.upsert("second", "Edited but stays disabled", ["spark"])
        assert watchlists.snapshot().watchlists[1].enabled is False
        watchlists.upsert("brand", "Changed", ["absent"])
        expected_topics.update({3: [], 4: []})
        store.set_enabled("spark", False)
        store.set_enabled("kafka", True)
        send(3)
        send(4, created=activation - timedelta(microseconds=1))  # Late, before either activation.
        query.processAllAvailable()
        verify_posts_and_rollups({1: ["spark"], 3: ["kafka"], 4: []})
        report = enrich_once(settings)
        assert report["submitted_interactions"] == 1  # Reply is ready even though quote is missing.
        assert report["pending_interactions"] == report["pending_uris"] == 1
        assert appview_server.requests == [["at://did:plc:remote/app.bsky.feed.post/q"]]
        query.stop()
        topics.upsert("tech", "Technology", ["Spark"], ["Kafka"])
        monkeypatch.setattr("sys.argv", ["bluesky-processing", "enable-watchlist", "--watchlist-id", "second"])
        cli.main()
        expected_watches[5] = [("second", ["spark"])]
        expected_topics[5] = ["tech"]
        send(5)  # Published while stopped; resume must catch up.
        resumed = prepare_run(settings, resume=True)
        assert resumed == first
        query = start_processing(spark, settings, resumed, available_now=True)
        assert str(query.id) == source_id
        assert query.awaitTermination(60)
        remote_uri = "at://did:plc:remote/app.bsky.feed.post/q"
        appview_server.posts[remote_uri] = {"uri": remote_uri, "author": {"did": "did:plc:remote"},
            "record": {"text": "Remote target", "createdAt": "2020-01-01T00:00:00Z", "langs": ["en-US"],
                       "tags": ["Kafka", "fullonly"]}, "likeCount": 90000}
        topics.upsert("remote", "Full metadata topic", hashtags=["fullonly"])
        # Retry with a reopened state, independent of new Kafka input.
        report = enrich_once(settings, state=EnrichmentState(settings))
        assert report["submitted_interactions"] == 1 and report["pending_interactions"] == 0
        interactions = list(map(json.loads, client.execute(
            "SELECT interaction_type, actor_did, subject_author_did, subject_text, subject_lang, "
            "subject_hashtags, subject_topic_ids, toUnixTimestamp64Micro(event_time) AS micros "
            "FROM interaction_changes ORDER BY interaction_type FORMAT JSONEachRow").splitlines()))
        assert [row["interaction_type"] for row in interactions] == ["like", "quote", "reply"]
        like, quote, reply = interactions
        assert like["subject_hashtags"] == ["spark"]
        assert reply["subject_hashtags"] == ["kafka"]
        assert like["subject_topic_ids"] == reply["subject_topic_ids"] == ["tag_only", "tech"]
        assert like["actor_did"] == like["subject_author_did"]  # Keep self-engagement.
        assert quote["subject_text"] == "Remote target" and quote["subject_lang"] == "en"
        assert quote["subject_topic_ids"] == ["remote", "tech"] and quote["subject_hashtags"] == ["kafka"]
        assert int(like["micros"]) % 1000000 == 123456
        expected = {1: ["spark"], 3: ["kafka"], 4: [], 5: ["kafka"]}
        verify_posts_and_rollups(expected)
        raw = spark.read.option("recursiveFileLookup", "true").parquet(settings.bronze_raw_dir.as_uri())
        assert raw.count() == 5  # Includes the like, excludes the initial backlog.
        original = json.loads(raw.where("kafka_offset = 1").first().raw_json)
        assert original["message"]["payload"]["record"]["tags"] == ["SPARK", "Spark", "Kafka", "other"]
        assert not (settings.data_dir / "silver").exists()
        business = json.loads(client.execute(
            "SELECT formatDateTime(event_time, '%Y-%m-%d %H:%i:%S', 'UTC') AS utc, "
            "toUnixTimestamp64Micro(event_time) AS micros "
            "FROM post_changes WHERE record_uri = 'at://did:plc:acceptance/app.bsky.feed.post/record-1' FORMAT JSONEachRow"
        ))
        assert business["utc"] == first_created.strftime("%Y-%m-%d %H:%M:%S")
        assert int(business["micros"]) % 1000000 == 123456
        assert first_created.isoformat() != original["message"]["payload"]["time"]

        # Replay the exact original Kafka batch with its original run/batch tokens.
        outputs = settings.bronze_raw_dir / f"run_id={first.run_id}"
        for batch_path in sorted(outputs.glob("batch_id=*")):
            batch = spark.read.option("recursiveFileLookup", "true").parquet(str(batch_path))
            offsets = [row.kafka_offset for row in batch.select("kafka_offset").collect()]
            if 1 in offsets:
                retry_id = int(batch_path.name.split("=")[1])
                break
        else:
            pytest.fail("Original post batch was not archived")
        snapshot = snapshot_for_batch(store, first.checkpoint, retry_id)
        topic_snapshot = topic_snapshot_for_batch(topics, first.checkpoint, retry_id)
        watch_snapshot = watchlist_snapshot_for_batch(watchlists, first.checkpoint, retry_id)
        replay = spark.read.format("kafka").options(
            **{key: value for key, value in settings.kafka_options().items()
               if key not in {"startingOffsets", "maxOffsetsPerTrigger"}},
            startingOffsets=json.dumps({topic: {"0": min(offsets)}}),
            endingOffsets=json.dumps({topic: {"0": max(offsets) + 1}}),
        ).load()
        process_batch(replay, retry_id, settings, first)
        verify_posts_and_rollups(expected)
        enrich_once(settings)
        assert int(client.execute("SELECT count() FROM interaction_changes")) == 3
        assert snapshot_for_batch(store, first.checkpoint, retry_id) == snapshot
        assert topic_snapshot_for_batch(topics, first.checkpoint, retry_id) == topic_snapshot

        assert watchlist_snapshot_for_batch(watchlists, first.checkpoint, retry_id) == watch_snapshot

        send(6)  # A fresh run skips this backlog, unlike resume.
        fresh = prepare_run(settings)
        assert fresh != first
        query = start_processing(spark, settings, fresh)
        query.processAllAvailable()
        verify_posts_and_rollups(expected)
        send(7)
        query.processAllAvailable()
        expected[7] = ["kafka"]
        expected_topics[7] = ["tech"]
        expected_watches[7] = [("second", ["spark"])]
        verify_posts_and_rollups(expected)
        send(8, "repost")
        query.processAllAvailable()
        report = enrich_once(settings)
        assert report["submitted_interactions"] == 1 and report["pending_interactions"] == 0
        assert int(client.execute("SELECT count() FROM interaction_changes")) == 4
        repost = json.loads(client.execute(
            "SELECT interaction_type, subject_topic_ids, subject_hashtags, subject_text "
            "FROM interaction_changes WHERE source_record_uri = "
            "'at://did:plc:acceptance/app.bsky.feed.repost/record-8' FORMAT JSONEachRow"))
        assert repost == {"interaction_type": "repost", "subject_topic_ids": ["tag_only", "tech"],
                          "subject_hashtags": ["kafka"], "subject_text": "HỌC Spark"}
        verify_posts_and_rollups(expected)
        raw = spark.read.option("recursiveFileLookup", "true").parquet(settings.bronze_raw_dir.as_uri())
        assert sorted(row.kafka_offset for row in raw.select("kafka_offset").collect()) == [1, 2, 3, 4, 5, 7, 8]
        assert (first.checkpoint / "offsets").is_dir()
        assert (fresh.checkpoint / "offsets").is_dir()
        print("ACCEPTANCE Kafka/PostgreSQL/Bronze/Silver/rollups: config changes, late event, "
              "topic rules/full hashtags/topic rollups, UTC microseconds, latest, resume and exact-batch retry passed")
    finally:
        if query is not None and query.isActive:
            query.stop()
        if producer is not None:
            producer.close()
        if admin is not None:
            if topic_created:
                admin.deleteTopics(spark._jvm.java.util.Collections.singletonList(topic)).all().get()
            admin.close()
        if spark is not None:
            spark.stop()
        client.execute(f"DROP DATABASE {database}")
        pg_admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(database)))
        pg_admin.close()
