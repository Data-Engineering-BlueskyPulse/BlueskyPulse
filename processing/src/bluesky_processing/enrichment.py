"""Hydrate after at most one minute or 25 missing URIs, independently of Kafka."""

import fcntl
import json
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

from bluesky_processing.appview import AppViewClient, GET_POSTS_MAX_URIS
from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing.enrichment_state import EnrichmentState
from bluesky_processing.hashtags import filter_hashtags, timestamp_micros
from bluesky_processing.interactions import post_metadata, to_interaction_candidates
from bluesky_processing.topics import TopicStore


def seed_post_metadata(events, state: EnrichmentState, topic_rules: list) -> dict:
    values = []
    for row in events.where("collection = 'app.bsky.feed.post'").orderBy(
        "kafka_topic", "kafka_partition", "kafka_offset"
    ).select("did", "rkey", "record_json").toLocalIterator():
        uri = f"at://{row.did}/app.bsky.feed.post/{row.rkey}"
        metadata = post_metadata(uri, row.did, json.loads(row.record_json), topic_rules)
        if metadata is not None:
            values.append(metadata)
    return state.remember(values)


def stage_interactions(events, state: EnrichmentState, tracking: dict, run_id: str, batch_id: int) -> int:
    from pyspark.sql import functions as F

    # Collect epoch microseconds to avoid Spark's naive, driver-local datetime conversion.
    candidates = to_interaction_candidates(events).withColumn("event_time", F.unix_micros("event_time"))
    epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
    rows = []
    for record in candidates.toLocalIterator():
        row = record.asDict()
        row["event_time"] = (epoch + timedelta(microseconds=row["event_time"])).isoformat(timespec="microseconds")
        rows.append(row)
    state.stage(f"{run_id}:{batch_id}", rows, tracking)
    return len(rows)


@contextmanager
def worker_lock(state: EnrichmentState):
    with (state.directory / "worker.lock").open("a") as stream:
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("Another enrichment worker is already using this state") from None
        try:
            yield
        finally:
            fcntl.flock(stream, fcntl.LOCK_UN)


def _flush_outbox(state: EnrichmentState, client: ClickHouseClient) -> int:
    count = 0
    for key, entries in state.outboxes():
        client.insert_interaction_rows([row for _, row in entries], f"enrichment:{key}")
        state.acknowledge(key, entries)
        count += len(entries)
    return count


def enrich_once(settings, *, state=None, appview=None, client=None, topics=None, force=True) -> dict:
    state = state or EnrichmentState(settings)
    appview = appview or AppViewClient(settings)
    client = client or ClickHouseClient(settings)
    with worker_lock(state):
        if not force and not state.work_due(settings.enrichment_interval_seconds):
            return {"submitted_interactions": 0, **state.counts()}
        submitted = _flush_outbox(state, client)
        uris = state.waiting_uris(settings.enrichment_max_uris, force=force)
        metadata = state.lookup(uris)
        missing = [uri for uri in uris if uri not in metadata]
        if missing and state.retry_after() <= time.time():
            rules = (topics or TopicStore(settings).snapshot()).compile()
            for start in range(0, len(missing), GET_POSTS_MAX_URIS):
                group = missing[start:start + GET_POSTS_MAX_URIS]
                time.sleep(state.reserve_request())
                posts, retry_at = appview.get_posts(group)
                normalized = []
                for post in posts:
                    if not isinstance(post, dict) or post.get("uri") not in group:
                        continue
                    author = post.get("author") or {}
                    if not isinstance(author, dict):
                        continue
                    value = post_metadata(post["uri"], author.get("did"), post.get("record"), rules)
                    if value is not None:
                        normalized.append(value)
                metadata.update(state.remember(normalized))
                if retry_at:
                    state.defer_until(retry_at)
                    break
        entries = []
        for key, row, bounds in state.pending_rows(list(metadata), settings.enrichment_max_rows):
            post = metadata[row["subject_uri"]]
            output = {name: row[name] for name in (
                "source_record_uri", "operation", "interaction_type", "actor_did", "subject_uri", "event_time")}
            output.update(subject_author_did=post["author_did"], subject_created_at=post["post_created_at"],
                          subject_text=post["text_raw"], subject_lang=post["lang"],
                          subject_hashtags=filter_hashtags(post["hashtags"], timestamp_micros(row["event_time"]), bounds),
                          subject_topic_ids=post["topic_ids"])
            entries.append((key, output))
        state.save_outbox(entries, settings.clickhouse_batch_rows)
        submitted += _flush_outbox(state, client)
        return {"submitted_interactions": submitted, **state.counts()}


def run_worker(settings, *, once: bool = False) -> None:
    state = EnrichmentState(settings)
    ClickHouseClient(settings).check_interaction_target()
    if once:
        print(json.dumps(enrich_once(settings, state=state)), flush=True)
        return
    while True:
        # Poll persisted arrivals so a full HTTP request can leave before the minute ends.
        time.sleep(1)
        try:
            if state.work_due(settings.enrichment_interval_seconds):
                print(json.dumps(enrich_once(settings, state=state, force=False)), flush=True)
        except RuntimeError as exc:
            print(json.dumps({"enrichment_error": str(exc), **state.counts()}), flush=True)
            time.sleep(settings.enrichment_interval_seconds)
