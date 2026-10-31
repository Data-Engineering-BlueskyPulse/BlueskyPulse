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
        "config", "check-spark", "prepare-kafka", "init-clickhouse", "stream", "inspect-bronze",
    ])
    parser.add_argument("--available-now", action="store_true", help="Process available input, then exit")
    parser.add_argument(
        "--checkpoint", nargs="?", const="", default=None, metavar="PATH",
        help="Resume the latest run in the default checkpoint directory, or override its directory",
    )
    args = parser.parse_args()
    if args.command != "stream" and (args.available_now or args.checkpoint is not None):
        parser.error("--available-now and --checkpoint are only supported with stream")
    try:
        settings = Settings()
    except ValidationError as exc:
        parser.exit(2, json.dumps(exc.errors(include_input=False, include_url=False), default=str) + "\n")

    if args.command == "config":
        print(json.dumps(settings.model_dump(mode="json", exclude={"clickhouse_password"}), indent=2))
        return

    if args.command == "init-clickhouse":
        from bluesky_processing.clickhouse import ClickHouseClient

        migration = MODULE_ROOT.parent / "clickhouse" / "migrations" / "001_normalized_tables.sql"
        if not migration.is_file():
            parser.exit(2, "ClickHouse migration is missing; use the Compose migration mount\n")
        try:
            ClickHouseClient(settings).execute(migration.read_text(encoding="utf-8"))
        except RuntimeError as exc:
            parser.exit(2, f"{exc}\n")
        print(json.dumps({"database": settings.clickhouse_database, "table": "post_changes"}))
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
        spark = create_session(settings, with_kafka=args.command == "stream")
    except RuntimeError as exc:
        parser.exit(2, f"{exc}\n")
    try:
        if args.command == "stream":
            from bluesky_processing.pipeline import prepare_run, start_processing

            def stop_requested(signum, frame):
                raise KeyboardInterrupt

            signal.signal(signal.SIGTERM, stop_requested)
            query = None
            try:
                run = prepare_run(
                    settings, resume=args.checkpoint is not None,
                    checkpoint=Path(args.checkpoint) if args.checkpoint else None,
                )
                query = start_processing(spark, settings, run, available_now=args.available_now)
                print(json.dumps({
                    "query_id": str(query.id), "run_id": run.run_id,
                    "resume_requested": args.checkpoint is not None,
                    "checkpoint_directory": str(run.checkpoint.parent),
                    "checkpoint_path": str(run.checkpoint),
                    "bronze_path": str(settings.bronze_raw_dir),
                    "clickhouse_database": settings.clickhouse_database,
                }), flush=True)
                query.awaitTermination()
            except KeyboardInterrupt:
                pass
            finally:
                if query is not None and query.isActive:
                    query.stop()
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
