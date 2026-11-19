"""Synchronous HTTP inserts of normalized posts, without an extra connector."""

import json
import urllib.error
import urllib.parse
import urllib.request
from itertools import islice
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from pyspark.sql import DataFrame

    from bluesky_processing.config import Settings

POST_COLUMNS = (
    "record_uri", "operation", "author_did", "event_time", "post_created_at",
    "text_raw", "text_match", "lang", "hashtags", "topic_ids", "ingest_time",
)
INTERACTION_COLUMNS = (
    "source_record_uri", "operation", "interaction_type", "actor_did", "subject_uri", "event_time",
    "subject_author_did", "subject_created_at", "subject_text", "subject_lang", "subject_hashtags",
    "subject_topic_ids", "ingest_time",
)
TIME_COLUMNS = {
    "event_time", "post_created_at", "ingest_time",
}
CHECK_COUNTER_COLUMNS = {
    "post_changes": ("record_uri", "operation", "ingest_time"),
    "interaction_changes": ("source_record_uri", "operation", "interaction_type", "ingest_time"),
    "post_watchlist_checks": ("record_uri", "ingest_time"),
}


CHECK_COUNTER_VIEWS = tuple(f"mv_{table}_check_counter" for table in CHECK_COUNTER_COLUMNS)


class ClickHouseClient:
    def __init__(self, settings: "Settings"):
        self.settings = settings

    def execute(self, query: str, data: bytes = b"", **options: str) -> str:
        params = {"database": self.settings.clickhouse_database, "query": query, **options}
        request = urllib.request.Request(
            str(self.settings.clickhouse_url).rstrip("/") + "/?" + urllib.parse.urlencode(params),
            data=data,
            headers={
                "X-ClickHouse-User": self.settings.clickhouse_user,
                "X-ClickHouse-Key": self.settings.clickhouse_password.get_secret_value(),
                "Content-Type": "application/octet-stream",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.settings.clickhouse_timeout_seconds) as response:
                return response.read().decode("utf-8")
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f"ClickHouse request failed (HTTP {exc.code}); inspect server logs") from None
        except (urllib.error.URLError, TimeoutError, OSError):
            raise RuntimeError("ClickHouse connection failed or timed out") from None

    def check_target(self) -> None:
        self.execute(f"SELECT {', '.join(POST_COLUMNS)} FROM post_changes LIMIT 0")

        self.execute("SELECT record_uri, operation, event_time, matches, ingest_time FROM post_watchlist_checks LIMIT 0")

    def check_interaction_target(self) -> None:
        self.execute(f"SELECT {', '.join(INTERACTION_COLUMNS)} FROM interaction_changes LIMIT 0")

    def check_counter_status(self) -> dict[str, str]:
        names = ", ".join(f"'{name}'" for name in CHECK_COUNTER_VIEWS)
        options = {"param_database": self.settings.clickhouse_database}
        attached = set(self.execute(
            f"SELECT name FROM system.tables WHERE database = {{database:String}} AND name IN ({names})",
            **options).splitlines())
        detached = set(self.execute(
            f"SELECT table FROM system.detached_tables WHERE database = {{database:String}} AND table IN ({names})",
            **options).splitlines())
        return {name: "attached" if name in attached else "detached" if name in detached else "missing"
                for name in CHECK_COUNTER_VIEWS}

    def set_check_counters_enabled(self, enabled: bool) -> dict[str, str]:
        states = self.check_counter_status()
        if "missing" in states.values():
            raise RuntimeError("Counter views are missing; run init-clickhouse or migrate-clickhouse first")
        for name, state in states.items():
            if enabled and state == "detached":
                self.execute(f"ATTACH TABLE {name}")
            elif not enabled and state == "attached":
                self.execute(f"DETACH TABLE {name} PERMANENTLY SYNC")
        return self.check_counter_status()

    def initialize_check_counter_views(self, migration: str) -> None:
        states = self.check_counter_status()
        statements = [statement.strip() for statement in migration.split(";") if statement.strip()]
        for name, statement in zip(CHECK_COUNTER_VIEWS, statements, strict=True):
            if states[name] == "missing":
                self.execute(statement)
                if not self.settings.clickhouse_check_counters_enabled:
                    self.execute(f"DETACH TABLE {name} PERMANENTLY SYNC")

    def insert_interaction_rows(self, rows: list[dict], token: str) -> None:
        self._insert_rows("interaction_changes", rows, INTERACTION_COLUMNS, token)

    def _insert_rows(self, table: str, rows: list[dict], columns: tuple, token: str) -> None:
        payload = "\n".join(json.dumps({name: row[name] for name in columns},
                                      ensure_ascii=False) for row in rows) + "\n"
        self.execute(
            f"INSERT INTO {table} ({', '.join(columns)}) FORMAT JSONEachRow",
            payload.encode("utf-8"), async_insert="0", deduplicate_insert="enable",
            deduplicate_blocks_in_dependent_materialized_views="1", insert_deduplication_token=token,
            date_time_input_format="best_effort", session_timezone="UTC", input_format_null_as_default="0",
        )

    def insert_posts(self, posts: "DataFrame", run_id: str, batch_id: int) -> int:
        return self._insert(posts, "post_changes", POST_COLUMNS, run_id, batch_id)

    def insert_watchlist_checks(self, checks: "DataFrame", run_id: str, batch_id: int) -> int:
        return self._insert(checks, "post_watchlist_checks",
                            ("record_uri", "operation", "event_time", "matches", "ingest_time"), run_id, batch_id)

    def _insert(self, posts: "DataFrame", table: str, columns: tuple, run_id: str, batch_id: int) -> int:
        from pyspark.sql import functions as F

        # Stable row order and chunk boundaries give a retried batch the same tokens.
        ordered = posts.orderBy("kafka_topic", "kafka_partition", "kafka_offset").select(*[
            F.date_format(name, "yyyy-MM-dd'T'HH:mm:ss.SSSSSS'Z'").alias(name)
            if name in TIME_COLUMNS else F.col(name) for name in columns
        ])
        iterator = iter(ordered.toLocalIterator())
        total = 0
        chunk_id = 0
        while chunk := list(islice(iterator, self.settings.clickhouse_batch_rows)):
            self._insert_rows(table, [row.asDict(recursive=True) for row in chunk], columns,
                              f"{run_id}:{batch_id}:{chunk_id}")
            total += len(chunk)
            chunk_id += 1
        return total
