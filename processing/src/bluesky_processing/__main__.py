"""Inspect configuration or run Bronze ingestion and Silver post normalization."""

import argparse
import json
import signal

from pydantic import ValidationError

from bluesky_processing.config import Settings


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=[
        "config", "check-spark", "prepare-kafka", "stream-bronze", "inspect-bronze",
        "stream-silver-posts", "inspect-silver-posts",
    ])
    parser.add_argument("--available-now", action="store_true", help="Process currently available input, then exit")
    args = parser.parse_args()
    if args.available_now and args.command not in {"stream-bronze", "stream-silver-posts"}:
        parser.error("--available-now is only supported with stream-bronze or stream-silver-posts")
    try:
        settings = Settings()
    except ValidationError as exc:
        parser.exit(2, json.dumps(exc.errors(include_input=False, include_url=False), default=str) + "\n")

    if args.command == "config":
        print(json.dumps(settings.model_dump(mode="json", exclude={"clickhouse_password"}), indent=2))
        return

    if args.command == "prepare-kafka":
        from bluesky_processing.kafka_dependencies import prepare_kafka

        try:
            report = prepare_kafka(settings)
        except RuntimeError as exc:
            parser.exit(2, f"{exc}\n")
        print(json.dumps({
            "status": report["status"],
            "checked_at_utc": report["checked_at_utc"],
            "added_jars": sum(item["source"] == "added" for item in report["artifacts"]),
            "reused_jars_with_advisories": sum(
                item["source"] == "pyspark" and bool(item["advisories"]) for item in report["artifacts"]
            ),
        }))
        return

    from bluesky_processing.spark import create_session

    try:
        spark = create_session(settings, with_kafka=args.command == "stream-bronze")
    except RuntimeError as exc:
        parser.exit(2, f"{exc}\n")
    try:
        if args.command in {"stream-bronze", "stream-silver-posts"}:
            from bluesky_processing.bronze import start_bronze
            from bluesky_processing.silver import start_silver_posts

            def stop_requested(signum, frame):
                raise KeyboardInterrupt

            signal.signal(signal.SIGTERM, stop_requested)
            query = None
            try:
                start = start_bronze if args.command == "stream-bronze" else start_silver_posts
                query = start(spark, settings, available_now=args.available_now)
                print(json.dumps({
                    "query_id": str(query.id),
                    ("bronze_path" if args.command == "stream-bronze" else "silver_post_path"): str(
                        settings.bronze_raw_dir if args.command == "stream-bronze" else settings.silver_post_dir
                    ),
                    "checkpoint_path": str(settings.bronze_checkpoint_dir if args.command == "stream-bronze" else settings.silver_post_checkpoint_dir),
                }), flush=True)
                query.awaitTermination()
            except KeyboardInterrupt:
                pass
            finally:
                if query is not None and query.isActive:
                    query.stop()
            return

        if args.command == "inspect-silver-posts":
            from pyspark.sql import functions as F

            if not settings.silver_post_dir.is_dir():
                raise RuntimeError("Silver post output does not exist yet; run stream-silver-posts first")
            records = spark.read.parquet(settings.silver_post_dir.as_uri())
            records.printSchema()
            records.groupBy("event_date").agg(
                F.count("*").alias("rows"),
                F.min("event_time").alias("min_event_time"),
                F.max("event_time").alias("max_event_time"),
            ).orderBy("event_date").show(truncate=False)
            return

        if args.command == "inspect-bronze":
            from pyspark.sql import functions as F

            if not settings.bronze_raw_dir.is_dir():
                raise RuntimeError("Bronze output does not exist yet; run stream-bronze first")
            records = spark.read.parquet(settings.bronze_raw_dir.as_uri())
            records.printSchema()
            records.groupBy("kafka_topic", "kafka_partition").agg(
                F.count("*").alias("rows"),
                F.min("kafka_offset").alias("min_offset"),
                F.max("kafka_offset").alias("max_offset"),
            ).orderBy("kafka_topic", "kafka_partition").show(truncate=False)
            return

        result = spark.range(1).count()
        if result != 1:
            raise RuntimeError(f"Unexpected Spark smoke-test result: {result}")
        print(json.dumps({
            "spark_version": spark.version,
            "rows": result,
            "timezone": spark.conf.get("spark.sql.session.timeZone"),
            "driver_host": spark.sparkContext.getConf().get("spark.driver.host"),
            "driver_bind_address": spark.sparkContext.getConf().get("spark.driver.bindAddress"),
            "ui_enabled": spark.sparkContext.getConf().get("spark.ui.enabled"),
        }))
    except RuntimeError as exc:
        parser.exit(2, f"{exc}\n")
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
