"""Driver-local missing-target groups, bounded by count and an independent timer."""

import json
import logging
import threading
import time
from datetime import datetime, timedelta, timezone

from bluesky_processing.appview import AppViewClient
from bluesky_processing.hashtags import filter_hashtags
from bluesky_processing.interactions import post_metadata, to_interaction_candidates

log = logging.getLogger(__name__)


def seed_post_metadata(events, cache, topic_rules: list) -> dict:
    values = []
    for row in events.where("collection = 'app.bsky.feed.post'").orderBy(
        "kafka_topic", "kafka_partition", "kafka_offset"
    ).select("did", "rkey", "record_json").toLocalIterator():
        uri = f"at://{row.did}/app.bsky.feed.post/{row.rkey}"
        metadata = post_metadata(uri, row.did, json.loads(row.record_json), topic_rules)
        if metadata is not None:
            values.append(metadata)
    return cache.remember(values)


def enriched_interaction(row, post, labels):
    output = {name: row[name] for name in (
        "source_record_uri", "operation", "interaction_type", "actor_did", "subject_uri", "event_time")}
    output.update(subject_author_did=post["author_did"], subject_created_at=post["post_created_at"],
                  subject_text=post["text_raw"], subject_lang=post["lang"],
                  subject_hashtags=filter_hashtags(post["hashtags"], labels),
                  subject_topic_ids=post["topic_ids"])
    return output


class EnrichmentBuffer:
    def __init__(
        self,
        settings,
        cache,
        publisher,
        *,
        appview=None,
        clock=time.monotonic,
        on_drop=None,
        count_emitter=None,
    ):
        self.settings = settings
        self.on_drop = on_drop
        self.cache = cache
        self.publisher = publisher
        self.appview = appview or AppViewClient(settings)
        self.clock = clock
        self.count_emitter = count_emitter
        self._timer_started = clock()
        self.pending_by_uri = {}
        self.pending_count = 0
        self.started_at = None
        self.last_request = None
        self.lock = threading.RLock()
        self.stopped = threading.Event()
        self.thread = None

    def start(self):
        self.thread = threading.Thread(target=self._timer, name="interaction-hydration", daemon=True)
        self.thread.start()

    def _timer(self):
        while not self.stopped.wait(1):
            self.flush_due()
            if self.count_emitter is not None:
                self.count_emitter.maybe_emit(self.clock() - self._timer_started)

    def flush_due(self):
        with self.lock:
            if self.started_at is not None and self.clock() - self.started_at >= self.settings.enrichment_interval_seconds:
                return self._flush_locked()
            return {}

    def add(self, rows, labels, topic_rules):
        metadata = self.cache.lookup(row["subject_uri"] for row in rows)
        with self.lock:
            for row in rows:
                metadata.update(self.flush_due())
                uri = row["subject_uri"]
                if uri in metadata:
                    self.publisher.publish(enriched_interaction(row, metadata[uri], labels))
                    if self.count_emitter is not None:
                        self.count_emitter.record(
                            "enrichment.published",
                            interaction_type=row["interaction_type"],
                        )
                    continue
                if self.started_at is None:
                    self.started_at = self.clock()
                self.pending_by_uri.setdefault(uri, []).append((row, labels, topic_rules))
                self.pending_count += 1
                if (len(self.pending_by_uri) >= self.settings.enrichment_max_uris
                        or self.pending_count >= self.settings.enrichment_max_rows):
                    metadata.update(self._flush_locked())
            self.publisher.flush()

    def _flush_locked(self):
        if not self.pending_by_uri:
            return {}
        metadata = {}
        try:
            metadata = self.cache.lookup(self.pending_by_uri)
            missing = [uri for uri in self.pending_by_uri if uri not in metadata]
            posts = []
            if missing:
                if self.last_request is not None:
                    wait = self.settings.appview_min_request_interval_seconds - (self.clock() - self.last_request)
                    if wait > 0:
                        time.sleep(wait)
                self.last_request = self.clock()
                posts = self.appview.get_posts(missing)
            normalized = []
            for post in posts:
                if not isinstance(post, dict) or post.get("uri") not in self.pending_by_uri:
                    continue
                author = post.get("author")
                if not isinstance(author, dict):
                    continue
                rules = self.pending_by_uri[post["uri"]][0][2]
                value = post_metadata(post["uri"], author.get("did"), post.get("record"), rules)
                if value is not None:
                    normalized.append(value)
            metadata.update(self.cache.remember(normalized))
            dropped = 0
            for uri, entries in self.pending_by_uri.items():
                if uri not in metadata:
                    dropped += len(entries)
                    if self.count_emitter is not None:
                        for row, _, _ in entries:
                            self.count_emitter.record(
                                "enrichment.dropped",
                                count=1,
                                interaction_type=row["interaction_type"],
                                reason="missing_metadata",
                            )
                    continue
                for row, labels, _ in entries:
                    self.publisher.publish(enriched_interaction(row, metadata[uri], labels))
                    if self.count_emitter is not None:
                        self.count_emitter.record(
                            "enrichment.published",
                            interaction_type=row["interaction_type"],
                        )
            self.publisher.flush()
            if dropped:
                log.warning("Missing/invalid AppView metadata; dropped %d interactions", dropped)
                self._report_drop(dropped)
        except Exception:
            log.exception("Hydration/publish group failed; dropping %d interactions", self.pending_count)
            if self.count_emitter is not None:
                for entries in self.pending_by_uri.values():
                    for row, _, _ in entries:
                        self.count_emitter.record(
                            "enrichment.dropped",
                            interaction_type=row["interaction_type"],
                            reason="hydration_error",
                        )
            self._report_drop(self.pending_count)
        finally:
            # The lock prevents arrivals until both group and deadline are reset.
            self.pending_by_uri.clear()
            self.pending_count = 0
            self.started_at = None
        return metadata

    def _report_drop(self, count):
        if self.on_drop is not None:
            self.on_drop(count)

    def flush(self):
        with self.lock:
            self._flush_locked()

    def close(self):
        self.stopped.set()
        if self.thread is not None:
            self.thread.join()
        self.flush()
        if self.count_emitter is not None:
            self.count_emitter.emit()


def stage_interactions(events, buffer, labels, topic_rules) -> tuple[int, dict[str, int]]:
    from pyspark.sql import functions as F

    candidates = to_interaction_candidates(events).withColumn("event_time", F.unix_micros("event_time"))
    epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
    rows = []
    for record in candidates.toLocalIterator():
        row = record.asDict()
        row["event_time"] = (epoch + timedelta(microseconds=row["event_time"])).isoformat(timespec="microseconds")
        rows.append(row)
    buffer.add(rows, labels, topic_rules)
    by_type: dict[str, int] = {}
    for row in rows:
        kind = row["interaction_type"]
        by_type[kind] = by_type.get(kind, 0) + 1
    return len(rows), by_type


class EnrichmentRuntime:
    def __init__(self, settings, on_drop=None, *, run_id: str | None = None):
        from bluesky_processing.clickhouse import ClickHouseClient
        from bluesky_processing.counts import PipelineCountEmitter
        from bluesky_processing.metadata_cache import MetadataCache
        from bluesky_processing.interaction_publisher import InteractionPublisher

        self.cache = MetadataCache(settings)
        try:
            self.publisher = InteractionPublisher(settings)
        except Exception:
            self.cache.close()
            raise
        count_emitter = None
        if run_id:
            count_emitter = PipelineCountEmitter(
                service="processing-stream",
                run_id=run_id,
                client=ClickHouseClient(settings),
                flush_seconds=float(settings.enrichment_interval_seconds),
            )
        self.count_emitter = count_emitter
        self.buffer = EnrichmentBuffer(
            settings,
            self.cache,
            self.publisher,
            on_drop=on_drop,
            count_emitter=count_emitter,
        )
        self.buffer.start()

    def close(self):
        try:
            self.buffer.close()
            self.publisher.close()
        finally:
            self.cache.close()
