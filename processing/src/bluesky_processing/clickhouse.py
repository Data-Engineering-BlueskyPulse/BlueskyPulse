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
    "text_raw", "text_match", "lang", "hashtags", "topic_ids",
)
INTERACTION_COLUMNS = (
    "source_record_uri", "operation", "interaction_type", "actor_did", "subject_uri", "event_time",
    "subject_author_did", "subject_created_at", "subject_text", "subject_lang", "subject_hashtags",
    "subject_topic_ids",
)
PIPELINE_COUNT_COLUMNS = (
    "service", "stage", "source_key", "window_start", "window_end",
    "kafka_topic", "ingest_mode", "kind", "collection", "operation",
    "interaction_type", "reason", "count",
)
TIME_COLUMNS = {
    "event_time", "post_created_at",
}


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

        self.execute("SELECT record_uri, operation, event_time, matches FROM post_watchlist_checks LIMIT 0")

    def check_interaction_target(self) -> None:
        self.execute(f"SELECT {', '.join(INTERACTION_COLUMNS)} FROM interaction_changes LIMIT 0")

    def insert_pipeline_counts(self, rows: list[dict]) -> None:
        if not rows:
            return
        payload = "\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n"
        self.execute(
            f"INSERT INTO pipeline_counts ({', '.join(PIPELINE_COUNT_COLUMNS)}) FORMAT JSONEachRow",
            payload.encode("utf-8"),
            date_time_input_format="best_effort",
            session_timezone="UTC",
            input_format_null_as_default="0",
        )

    def insert_interaction_rows(self, rows: list[dict], token: str) -> None:
        # Only business fields belong in the normalized interaction table.
        payload = "\n".join(json.dumps({name: row[name] for name in INTERACTION_COLUMNS},
                                      ensure_ascii=False) for row in rows) + "\n"
        self.execute(
            f"INSERT INTO interaction_changes ({', '.join(INTERACTION_COLUMNS)}) FORMAT JSONEachRow",
            payload.encode("utf-8"), async_insert="0", deduplicate_insert="enable",
            deduplicate_blocks_in_dependent_materialized_views="1", insert_deduplication_token=token,
            date_time_input_format="best_effort", session_timezone="UTC", input_format_null_as_default="0",
        )

    def insert_posts(self, posts: "DataFrame", run_id: str, batch_id: int) -> int:
        return self._insert(posts, "post_changes", POST_COLUMNS, run_id, batch_id)

    def insert_watchlist_checks(self, checks: "DataFrame", run_id: str, batch_id: int) -> int:
        return self._insert(checks, "post_watchlist_checks",
                            ("record_uri", "operation", "event_time", "matches"), run_id, batch_id)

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
            payload = "\n".join(json.dumps(row.asDict(recursive=True), ensure_ascii=False) for row in chunk) + "\n"
            self.execute(
                f"INSERT INTO {table} ({', '.join(columns)}) FORMAT JSONEachRow",
                payload.encode("utf-8"),
                async_insert="0", deduplicate_insert="enable",
                deduplicate_blocks_in_dependent_materialized_views="1",
                insert_deduplication_token=f"{run_id}:{batch_id}:{chunk_id}",
                date_time_input_format="best_effort", session_timezone="UTC",
                input_format_null_as_default="0",
            )
            total += len(chunk)
            chunk_id += 1
        return total
