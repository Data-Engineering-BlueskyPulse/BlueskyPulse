"""Flink CLI commands for the shared dictionaries and storage schema."""

from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing.hashtags import HashtagStore
from bluesky_processing.heartbeat import initialize_table
from bluesky_processing.topics import TopicStore
from bluesky_processing.watchlists import WatchlistStore

from .config import MODULE_ROOT

HASHTAG_CHANGES = {"track-hashtag", "untrack-hashtag"}
TOPIC_CHANGES = {"set-topic", "enable-topic", "disable-topic"}
WATCHLIST_CHANGES = {"set-watchlist", "enable-watchlist", "disable-watchlist"}
COMMANDS = HASHTAG_CHANGES | TOPIC_CHANGES | WATCHLIST_CHANGES | {
    "init-clickhouse", "migrate-clickhouse", "init-postgres", "check-counters",
    "list-hashtags", "list-topics", "list-watchlists",
}
INITIAL_MIGRATIONS = (
    "001_normalized_tables.sql", "002_tag_rollups.sql", "003_topic_rollups.sql",
    "004_watchlist_rollups.sql", "005_interaction_rollups.sql", "006_language_rollups.sql",
    "007_author_topic_rollups.sql", "008_check_counters.sql", "upgrades/002_add_ingest_time.sql",
)
UPGRADES = (
    "upgrades/001_remove_ingestion_metadata.sql", "upgrades/002_add_ingest_time.sql", "008_check_counters.sql",
)
TABLES = (
    "post_changes", "tag_minute", "tag_hour", "topic_minute", "topic_hour",
    "post_watchlist_checks", "watchlist_minute", "watchlist_hour", "interaction_changes",
    "post_interaction_minute", "post_interaction_hour",
    "post_interaction_by_hashtag_minute", "post_interaction_by_hashtag_hour",
    "post_interaction_by_topic_minute", "post_interaction_by_topic_hour",
    "language_minute", "language_hour", "language_topic_minute", "language_topic_hour",
    "language_hashtag_minute", "language_hashtag_hour", "author_topic_minute", "author_topic_hour",
    "post_changes_check_counter", "interaction_changes_check_counter", "post_watchlist_checks_check_counter",
)


def add_arguments(parser):
    parser.add_argument("--hashtag", help="Hashtag to track or untrack")
    parser.add_argument("--topic-id", help="Stable topic identifier")
    parser.add_argument("--watchlist-id", help="Stable watchlist identifier")
    parser.add_argument("--name", help="Topic or watchlist display name")
    parser.add_argument("--keyword", action="append", default=[], help="Keyword for a topic or watchlist")
    parser.add_argument("--topic-hashtag", action="append", default=[], help="Hashtag rule for a topic")
    counter_switch = parser.add_mutually_exclusive_group()
    counter_switch.add_argument("--enable", action="store_true", help="Attach the counter materialized views")
    counter_switch.add_argument("--disable", action="store_true", help="Detach the counter materialized views")


def validate_arguments(parser, args):
    if args.command != "check-counters" and (args.enable or args.disable):
        parser.error("--enable and --disable are only supported with check-counters")
    for flag, commands in (
        ("hashtag", HASHTAG_CHANGES), ("topic-id", TOPIC_CHANGES), ("watchlist-id", WATCHLIST_CHANGES),
    ):
        if (args.command in commands) != (getattr(args, flag.replace("-", "_")) is not None):
            parser.error(f"--{flag} is required only for {', '.join(sorted(commands))}")
    if args.command == "set-watchlist":
        if not args.name or not args.keyword or args.topic_hashtag:
            parser.error("set-watchlist requires --name and --keyword and only accepts keyword rules")
    elif args.command == "set-topic":
        if not args.name or not (args.keyword or args.topic_hashtag):
            parser.error("set-topic requires --name and at least one --keyword or --topic-hashtag")
    elif args.name is not None or args.keyword or args.topic_hashtag:
        parser.error("--name, --keyword and --topic-hashtag are only supported with set-topic or set-watchlist")


def migrate_clickhouse(settings, *, initialize: bool) -> dict:
    directory = MODULE_ROOT.parent / "clickhouse" / "migrations"
    names = INITIAL_MIGRATIONS if initialize else UPGRADES
    migrations = [directory / name for name in names]
    counter_views = directory / "009_check_counter_views.sql"
    if not all(path.is_file() for path in [*migrations, counter_views]):
        raise RuntimeError("ClickHouse migration is missing; use the Compose migration mount")
    if initialize:
        admin = settings.model_copy(update={"clickhouse_database": "default"})
        ClickHouseClient(admin).execute(f"CREATE DATABASE IF NOT EXISTS {settings.clickhouse_database}")
    client = ClickHouseClient(settings)
    for migration in migrations:
        for statement in migration.read_text(encoding="utf-8").split(";"):
            if statement.strip():
                client.execute(statement)
    client.initialize_check_counter_views(counter_views.read_text(encoding="utf-8"))
    if not initialize:
        return {"database": settings.clickhouse_database, "upgrade": "001_remove_ingestion_metadata",
                "upgrades": ["001_remove_ingestion_metadata", "002_add_ingest_time"], "status": "applied"}
    return {"database": settings.clickhouse_database, "tables": TABLES}


def run(args, settings) -> dict:
    match args.command:
        case "init-clickhouse" | "migrate-clickhouse":
            return migrate_clickhouse(settings, initialize=args.command == "init-clickhouse")
        case "check-counters":
            client = ClickHouseClient(settings)
            states = (client.set_check_counters_enabled(args.enable) if args.enable or args.disable
                      else client.check_counter_status())
            return {"database": settings.clickhouse_database, "views": states}
        case "init-postgres":
            HashtagStore(settings).initialize()
            TopicStore(settings).initialize()
            WatchlistStore(settings).initialize()
            initialize_table(settings)
            return {"tables": ["tracked_hashtags", "topic_dictionary", "watchlist_dictionary", "pipeline_heartbeat"]}
        case "list-hashtags":
            return HashtagStore(settings).snapshot().as_dict()
        case "list-topics":
            return TopicStore(settings).snapshot().as_dict()
        case "list-watchlists":
            return WatchlistStore(settings).snapshot().as_dict()
        case "track-hashtag" | "untrack-hashtag":
            enabled = args.command == "track-hashtag"
            tag = HashtagStore(settings).set_enabled(args.hashtag, enabled)
            return {"hashtag": tag, "enabled": enabled}
        case "set-topic":
            TopicStore(settings).upsert(args.topic_id, args.name, args.keyword, args.topic_hashtag)
            return {"topic_id": args.topic_id, "status": "saved"}
        case "enable-topic" | "disable-topic":
            enabled = args.command == "enable-topic"
            TopicStore(settings).set_enabled(args.topic_id, enabled)
            return {"topic_id": args.topic_id, "enabled": enabled}
        case "set-watchlist":
            WatchlistStore(settings).upsert(args.watchlist_id, args.name, args.keyword)
            return {"watchlist_id": args.watchlist_id, "status": "saved"}
        case "enable-watchlist" | "disable-watchlist":
            enabled = args.command == "enable-watchlist"
            WatchlistStore(settings).set_enabled(args.watchlist_id, enabled)
            return {"watchlist_id": args.watchlist_id, "enabled": enabled}
    raise ValueError(f"Unsupported administration command: {args.command}")
