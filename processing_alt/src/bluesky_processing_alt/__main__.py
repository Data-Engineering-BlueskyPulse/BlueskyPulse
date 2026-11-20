"""Run the BlueskyPulse Flink source or enriched-interaction sink."""

import argparse
import json
import signal
from pathlib import Path

from pydantic import ValidationError

from . import admin
from .config import Settings

STREAM_COMMANDS = {"stream", "stream-interactions"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=sorted(admin.COMMANDS | STREAM_COMMANDS | {
        "config", "check-flink", "prepare-kafka", "inspect-bronze",
    }))
    parser.add_argument("--available-now", action="store_true", help="Process available input and exit")
    parser.add_argument("--checkpoint", nargs="?", const="", metavar="PATH",
                        help="Resume the latest run under the default or supplied checkpoint root")
    admin.add_arguments(parser)
    args = parser.parse_args()
    if args.command not in STREAM_COMMANDS and (args.available_now or args.checkpoint is not None):
        parser.error("--available-now and --checkpoint require a stream command")
    admin.validate_arguments(parser, args)

    try:
        settings = Settings()
        if args.command in admin.COMMANDS:
            print(json.dumps(admin.run(args, settings), ensure_ascii=False, indent=2))
            return
        match args.command:
            case "config":
                print(json.dumps(settings.model_dump(mode="json", exclude={
                    "clickhouse_password", "postgres_dsn", "kafka_producer_config", "spark_master", "spark_app_name",
                    "spark_shuffle_partitions", "cache_dir", "kafka_max_offsets_per_trigger",
                    "interaction_max_offsets_per_trigger",
                }), indent=2))
            case "prepare-kafka":
                from kafka.admin import KafkaAdminClient, NewTopic
                from kafka.errors import TopicAlreadyExistsError

                with KafkaAdminClient(bootstrap_servers=settings.kafka_bootstrap) as kafka_admin:
                    topic = NewTopic(settings.kafka_interaction_topic, num_partitions=6, replication_factor=1,
                                     topic_configs={"retention.ms": "604800000", "max.message.bytes": "8388608"})
                    try:
                        kafka_admin.create_topics([topic])
                    except TopicAlreadyExistsError:
                        pass
                print(json.dumps({"topic": settings.kafka_interaction_topic}))
            case "check-flink":
                from .flink import smoke_test

                smoke_test()
            case "inspect-bronze":
                from .bronze import inspect_bronze

                if not settings.bronze_raw_dir.is_dir():
                    raise RuntimeError("Bronze output does not exist yet; run stream first")
                rows = [{"kafka_topic": topic, "kafka_partition": partition,
                         "rows": count, "min_offset": low, "max_offset": high}
                        for (topic, partition), (count, low, high)
                        in sorted(inspect_bronze(settings.bronze_raw_dir).items())]
                print(json.dumps(rows, indent=2))
            case "stream" | "stream-interactions":
                from .flink import run_stream
                from .runs import prepare_run

                def stop_requested(signum, frame):
                    raise KeyboardInterrupt

                signal.signal(signal.SIGTERM, stop_requested)
                interactions = args.command == "stream-interactions"
                with prepare_run(settings, interactions=interactions, resume=args.checkpoint is not None,
                                 root=Path(args.checkpoint) if args.checkpoint else None) as run:
                    run_stream(settings, run, interactions=interactions, available_now=args.available_now)
    except ValidationError as exc:
        parser.exit(2, json.dumps(exc.errors(include_input=False, include_url=False), default=str) + "\n")
    except (RuntimeError, ValueError) as exc:
        parser.exit(2, f"{exc}\n")


if __name__ == "__main__":
    main()
