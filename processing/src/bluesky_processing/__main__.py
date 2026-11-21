"""Run Kafka-to-ClickHouse processing with a Bronze archive and optional resume."""

import argparse
import json
import signal
from pathlib import Path

from pydantic import ValidationError

from bluesky_processing.config import MODULE_ROOT, Settings


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=[
        "config", "check-spark", "prepare-kafka", "init-clickhouse", "migrate-clickhouse", "stream", "inspect-bronze",
        "init-postgres", "track-hashtag", "untrack-hashtag", "list-hashtags",
        "set-topic", "enable-topic", "disable-topic", "list-topics",
        "stream-interactions",
        "check-counters",
        "set-watchlist", "enable-watchlist", "disable-watchlist", "list-watchlists",
    ])
    parser.add_argument("--hashtag", help="Label to enable or disable, optionally prefixed with #")
    parser.add_argument("--watchlist-id", help="Stable watchlist identifier")
    parser.add_argument("--topic-id", help="Stable topic identifier")
    parser.add_argument("--name", help="Topic or watchlist display name")
    parser.add_argument("--keyword", action="append", default=[], help="Topic or watchlist word/phrase; repeat for more rules")
    parser.add_argument("--topic-hashtag", action="append", default=[], help="Topic hashtag rule, independent of tracked labels")
    parser.add_argument("--available-now", action="store_true", help="Process available input, then exit")
    counter_switch = parser.add_mutually_exclusive_group()
    counter_switch.add_argument("--enable", action="store_true", help="Attach the counter materialized views")
    counter_switch.add_argument("--disable", action="store_true", help="Permanently detach the counter materialized views")
    parser.add_argument(
        "--checkpoint", nargs="?", const="", default=None, metavar="PATH",
        help="Resume the latest run in the default checkpoint directory, or override its directory",
    )
    args = parser.parse_args()
    if args.command != "check-counters" and (args.enable or args.disable):
        parser.error("--enable and --disable are only supported with check-counters")
    if (args.command in {"track-hashtag", "untrack-hashtag"}) != (args.hashtag is not None):
        parser.error("--hashtag is required only for track-hashtag and untrack-hashtag")
    if (args.command in {"set-topic", "enable-topic", "disable-topic"}) != (args.topic_id is not None):
        parser.error("--topic-id is required only for set-topic, enable-topic and disable-topic")
    if (args.command in {"set-watchlist", "enable-watchlist", "disable-watchlist"}) != (args.watchlist_id is not None):
        parser.error("--watchlist-id is required only for set-watchlist, enable-watchlist and disable-watchlist")
    if args.command == "set-watchlist":
        if not args.name or not args.keyword or args.topic_hashtag:
            parser.error("set-watchlist requires --name and --keyword; --topic-hashtag is not supported")
    elif args.command == "set-topic":
        if not args.name or not (args.keyword or args.topic_hashtag):
            parser.error("set-topic requires --name and at least one --keyword or --topic-hashtag")
    elif args.name is not None or args.keyword or args.topic_hashtag:
        parser.error("--name, --keyword and --topic-hashtag are only supported with set-topic or set-watchlist")
    if args.command not in {"stream", "stream-interactions"} and (args.available_now or args.checkpoint is not None):
        parser.error("--available-now and --checkpoint are only supported with stream commands")
    try:
        settings = Settings()
    except ValidationError as exc:
        parser.exit(2, json.dumps(exc.errors(include_input=False, include_url=False), default=str) + "\n")

    if args.command == "config":
        print(json.dumps(settings.model_dump(mode="json", exclude={"clickhouse_password", "postgres_dsn", "kafka_producer_config"}), indent=2))
        return

    if args.command == "check-counters":
        from bluesky_processing.clickhouse import ClickHouseClient

        client = ClickHouseClient(settings)
        try:
            states = (client.set_check_counters_enabled(args.enable) if args.enable or args.disable
                      else client.check_counter_status())
        except RuntimeError as exc:
            parser.exit(2, f"{exc}\n")
        print(json.dumps({"database": settings.clickhouse_database, "views": states}))
        return

    if args.command in {"set-watchlist", "enable-watchlist", "disable-watchlist", "list-watchlists"}:
        from bluesky_processing.watchlists import WatchlistStore

        store = WatchlistStore(settings)
        try:
            if args.command == "list-watchlists":
                print(json.dumps(store.snapshot().as_dict(), ensure_ascii=False, indent=2))
            elif args.command == "set-watchlist":
                store.upsert(args.watchlist_id, args.name, args.keyword)
                print(json.dumps({"watchlist_id": args.watchlist_id, "status": "saved"}))
            else:
                store.set_enabled(args.watchlist_id, args.command == "enable-watchlist")
                print(json.dumps({"watchlist_id": args.watchlist_id, "enabled": args.command == "enable-watchlist"}))
        except (RuntimeError, ValueError) as exc:
            parser.exit(2, f"{exc}\n")
        return

    if args.command in {"set-topic", "enable-topic", "disable-topic", "list-topics"}:
        from bluesky_processing.topics import TopicStore

        store = TopicStore(settings)
        try:
            if args.command == "list-topics":
                print(json.dumps(store.snapshot().as_dict(), ensure_ascii=False, indent=2))
            elif args.command == "set-topic":
                store.upsert(args.topic_id, args.name, args.keyword, args.topic_hashtag)
                print(json.dumps({"topic_id": args.topic_id, "status": "saved"}))
            else:
                store.set_enabled(args.topic_id, args.command == "enable-topic")
                print(json.dumps({"topic_id": args.topic_id, "enabled": args.command == "enable-topic"}))
        except (RuntimeError, ValueError) as exc:
            parser.exit(2, f"{exc}\n")
        return

    if args.command in {"init-postgres", "track-hashtag", "untrack-hashtag", "list-hashtags"}:
        from bluesky_processing.hashtags import HashtagStore

        store = HashtagStore(settings)
        try:
            if args.command == "init-postgres":
                from bluesky_processing.topics import TopicStore

                store.initialize()
                TopicStore(settings).initialize()
                from bluesky_processing.watchlists import WatchlistStore

                WatchlistStore(settings).initialize()
                from bluesky_processing.heartbeat import initialize_table

                initialize_table(settings)
                print(json.dumps({"tables": ["tracked_hashtags", "topic_dictionary", "watchlist_dictionary",
                                             "pipeline_heartbeat"]}))
            elif args.command == "list-hashtags":
                print(json.dumps(store.snapshot().as_dict(), ensure_ascii=False, indent=2))
            else:
                tag = store.set_enabled(args.hashtag, args.command == "track-hashtag")
                print(json.dumps({"hashtag": tag, "enabled": args.command == "track-hashtag"}))
        except (RuntimeError, ValueError) as exc:
            parser.exit(2, f"{exc}\n")
        return

    if args.command in {"init-clickhouse", "migrate-clickhouse"}:
        from bluesky_processing.clickhouse import ClickHouseClient

        directory = MODULE_ROOT.parent / "clickhouse" / "migrations"
        names = ("001_normalized_tables.sql", "002_tag_rollups.sql", "003_topic_rollups.sql",
                 "004_watchlist_rollups.sql", "005_interaction_rollups.sql", "006_language_rollups.sql",
                 "007_author_topic_rollups.sql", "008_check_counters.sql", "010_post_change_indexes.sql",
                 "upgrades/002_add_ingest_time.sql")
        if args.command == "migrate-clickhouse":
            names = ("upgrades/001_remove_ingestion_metadata.sql", "upgrades/002_add_ingest_time.sql",
                     "008_check_counters.sql")
        migrations = [directory / name for name in names]
        counter_views = directory / "009_check_counter_views.sql"
        if not all(path.is_file() for path in [*migrations, counter_views]):
            parser.exit(2, "ClickHouse migration is missing; use the Compose migration mount\n")
        try:
            client = ClickHouseClient(settings)
            for migration in migrations:
                for statement in migration.read_text(encoding="utf-8").split(";"):
                    if statement.strip():
                        client.execute(statement)
            client.initialize_check_counter_views(counter_views.read_text(encoding="utf-8"))
        except RuntimeError as exc:
            parser.exit(2, f"{exc}\n")
        if args.command == "migrate-clickhouse":
            print(json.dumps({"database": settings.clickhouse_database,
                              "upgrade": "001_remove_ingestion_metadata",
                              "upgrades": ["001_remove_ingestion_metadata", "002_add_ingest_time"], "status": "applied"}))
            return
        print(json.dumps({"database": settings.clickhouse_database,
                          "tables": ["post_changes", "tag_minute", "tag_hour", "topic_minute", "topic_hour",
                                     "post_watchlist_checks", "watchlist_minute", "watchlist_hour", "interaction_changes",
                                     "post_interaction_minute", "post_interaction_hour",
                                     "post_interaction_by_hashtag_minute", "post_interaction_by_hashtag_hour",
                                     "post_interaction_by_topic_minute", "post_interaction_by_topic_hour",
                                     "language_minute", "language_hour", "language_topic_minute", "language_topic_hour",
                                     "language_hashtag_minute", "language_hashtag_hour",
                                     "author_topic_minute", "author_topic_hour",
                                     "post_changes_check_counter", "interaction_changes_check_counter",
                                     "post_watchlist_checks_check_counter"]}))
        return

    if args.command == "prepare-kafka":
        from bluesky_processing.kafka_dependencies import prepare_kafka

        try:
            report = prepare_kafka(settings)
        except RuntimeError as exc:
            parser.exit(2, f"{exc}\n")
        print(json.dumps({"status": report["status"], "checked_at_utc": report["checked_at_utc"]}))
        return

    from bluesky_processing.spark import create_session

    try:
        spark = create_session(settings, with_kafka=args.command in {"stream", "stream-interactions"})
    except RuntimeError as exc:
        parser.exit(2, f"{exc}\n")
    try:
        if args.command in {"stream", "stream-interactions"}:
            from bluesky_processing.pipeline import prepare_run, start_processing
            from bluesky_processing.interaction_sink import start_interaction_sink
            from bluesky_processing.heartbeat import COMPONENTS, Heartbeat

            def stop_requested(signum, frame):
                raise KeyboardInterrupt

            signal.signal(signal.SIGTERM, stop_requested)
            query = None
            heartbeat = None
            try:
                run = prepare_run(
                    settings, resume=args.checkpoint is not None,
                    checkpoint=Path(args.checkpoint) if args.checkpoint else None,
                    interactions=args.command == "stream-interactions",
                )
                start = start_interaction_sink if args.command == "stream-interactions" else start_processing
                heartbeat = Heartbeat(settings, COMPONENTS[args.command], run.run_id)
                heartbeat.start()
                query = start(spark, settings, run, available_now=args.available_now, heartbeat=heartbeat)
                print(json.dumps({
                    "query_id": str(query.id), "run_id": run.run_id,
                    "resume_requested": args.checkpoint is not None,
                    "checkpoint_directory": str(run.checkpoint.parent),
                    "checkpoint_path": str(run.checkpoint),
                    "bronze_path": str(settings.bronze_raw_dir),
                    "clickhouse_database": settings.clickhouse_database,
                }), flush=True)
                query.awaitTermination()
                heartbeat.stopped()
            except KeyboardInterrupt:
                if heartbeat is not None:
                    heartbeat.stopped()
            except Exception as exc:
                if heartbeat is not None:
                    heartbeat.failed(exc)
                raise
            finally:
                if query is not None and query.isActive:
                    query.stop()
                if query is not None and getattr(query, "enrichment_runtime", None) is not None:
                    query.enrichment_runtime.close()
            return

        if args.command == "inspect-bronze":
            from pyspark.sql import functions as F

            if not settings.bronze_raw_dir.is_dir():
                raise RuntimeError("Bronze output does not exist yet; run stream first")
            records = spark.read.option("recursiveFileLookup", "true").parquet(settings.bronze_raw_dir.as_uri())
            records.printSchema()
            records.groupBy("kafka_topic", "kafka_partition").agg(
                F.count("*").alias("rows"), F.min("kafka_offset").alias("min_offset"),
                F.max("kafka_offset").alias("max_offset"),
            ).orderBy("kafka_topic", "kafka_partition").show(truncate=False)
            return

        if spark.range(1).count() != 1:
            raise RuntimeError("Unexpected Spark smoke-test result")
        print(json.dumps({"spark_version": spark.version, "timezone": spark.conf.get("spark.sql.session.timeZone")}))
    except RuntimeError as exc:
        parser.exit(2, f"{exc}\n")
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
