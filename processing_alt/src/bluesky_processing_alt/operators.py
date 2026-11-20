"""Flink processes records as they arrive and buffers external writes in managed state."""

import hashlib
import json
import logging

from pyflink.common import Types
from pyflink.datastream.functions import KeyedProcessFunction
from pyflink.datastream.state import ListStateDescriptor, ValueStateDescriptor

from bluesky_processing.enrichment import EnrichmentRuntime
from bluesky_processing.hashtags import HashtagStore, snapshot_for_batch
from bluesky_processing.heartbeat import COMPONENTS, Heartbeat
from bluesky_processing.interaction_sink import decode_interaction
from bluesky_processing.topics import TopicStore, topic_snapshot_for_batch
from bluesky_processing.watchlists import WatchlistStore, watchlist_snapshot_for_batch

from .bronze import binary, bronze_row, archive_rows
from .clickhouse import ClickHouseWriter
from .normalize import normalize_event, apply_post_rules

log = logging.getLogger(__name__)
END_OF_INPUT_TIMER = 0


def coordinates(record: dict) -> tuple[str, int, int]:
    return record["topic"], record["partition"], record["offset"]


def batch_id(positions: list[tuple[str, int, int]]) -> int:
    encoded = json.dumps(positions, separators=(",", ":")).encode()
    return int.from_bytes(hashlib.sha256(encoded).digest()[:8], "big") >> 1


class BufferedOutput(KeyedProcessFunction):
    def __init__(self, settings, run, *, interactions: bool):
        self.settings = settings
        self.run = run
        self.interactions = interactions

    def open(self, context):
        self.records = context.get_list_state(ListStateDescriptor("pending-rows", Types.PICKLED_BYTE_ARRAY()))
        self.count = context.get_state(ValueStateDescriptor("pending-count", Types.INT()))
        self.deadline = context.get_state(ValueStateDescriptor("flush-deadline", Types.LONG()))
        self.client = ClickHouseWriter(self.settings)
        self.failure = False
        component = "stream-interactions" if self.interactions else "stream"
        self.heartbeat = Heartbeat(self.settings, COMPONENTS[component], self.run.run_id)
        self.heartbeat.start()

    def close(self):
        if not self.failure:
            self.heartbeat.stopped()

    def begin(self, position):
        pass

    def process_element(self, value, ctx):
        try:
            record = json.loads(value)
            position = coordinates(record)
            count = self.count.value() or 0
            timers = ctx.timer_service()
            if not count:
                self.begin(position)
                deadline = timers.current_processing_time() + self.settings.flink_flush_interval_ms
                self.deadline.update(deadline)
                timers.register_processing_time_timer(deadline)
                # A bounded Kafka source emits a final watermark. Drain any partial write.
                timers.register_event_time_timer(END_OF_INPUT_TIMER)
            self.records.add((position, self.convert(record)))
            self.count.update(count + 1)
            if count + 1 >= self.settings.clickhouse_batch_rows:
                self.flush(timers)
        except Exception as exc:
            self.failure = True
            self.heartbeat.failed(exc)
            raise
        return ()

    def on_timer(self, timestamp, ctx):
        if not self.count.value():
            return ()
        try:
            self.flush(ctx.timer_service())
        except Exception as exc:
            self.failure = True
            self.heartbeat.failed(exc)
            raise
        return ()

    def flush(self, timers):
        records = sorted(self.records.get(), key=lambda item: item[0])
        identifier = batch_id([position for position, _ in records])
        stored = self.write([row for _, row in records], identifier)
        self.heartbeat.batch_done(identifier, stored)
        self.records.clear()
        self.count.clear()
        timers.delete_processing_time_timer(self.deadline.value())
        timers.delete_event_time_timer(END_OF_INPUT_TIMER)
        self.deadline.clear()


class RawProcessing(BufferedOutput):
    def __init__(self, settings, run):
        super().__init__(settings, run, interactions=False)

    def open(self, context):
        super().open(context)
        self.snapshot = context.get_state(ValueStateDescriptor("snapshot-id", Types.LONG()))
        self.loaded_snapshot = None
        self.hashtags = HashtagStore(self.settings)
        self.topics = TopicStore(self.settings)
        self.watchlists = WatchlistStore(self.settings)
        try:
            self.enrichment = EnrichmentRuntime(self.settings, on_drop=self.heartbeat.dropped)
        except Exception as exc:
            self.failure = True
            self.heartbeat.failed(exc)
            raise

    def close(self):
        try:
            if hasattr(self, "enrichment"):
                self.enrichment.close()
        finally:
            super().close()

    def begin(self, position):
        self.snapshot.update(batch_id([position]))

    def load_rules(self):
        identifier = self.snapshot.value()
        if self.loaded_snapshot == identifier:
            return
        path = self.run.checkpoint
        tags = snapshot_for_batch(self.hashtags, path, identifier)
        topics = topic_snapshot_for_batch(self.topics, path, identifier)
        watchlists = watchlist_snapshot_for_batch(self.watchlists, path, identifier)
        self.labels = tags.labels()
        self.topic_rules = topics.compile()
        self.watchlist_rules = watchlists.compile()
        self.loaded_snapshot = identifier

    def convert(self, record):
        raw = bronze_row(record)
        try:
            self.load_rules()
            return raw, normalize_event(raw["raw_json"], self.topic_rules)
        except (RuntimeError, ValueError, TypeError, AttributeError, KeyError):
            # Retry after archiving so a rules or parsing failure still leaves the raw bytes.
            return raw, None

    def write(self, records, identifier):
        raw = [record for record, _ in records]
        output = self.settings.bronze_raw_dir / f"run_id={self.run.run_id}" / f"batch_id={identifier:020d}"
        archive_rows(raw, output)
        self.load_rules()
        normalized = [
            value if value is not None else normalize_event(record["raw_json"], self.topic_rules)
            for record, value in records
        ]
        canonical = self.enrichment.cache.remember(
            metadata for _, metadata, _ in normalized if metadata is not None
        )
        posts, checks, candidates = [], [], []
        for post, _, interactions in normalized:
            candidates.extend(interactions)
            if post is not None:
                row, match = apply_post_rules(dict(post), canonical.get(post["record_uri"]),
                                              self.labels, self.watchlist_rules)
                posts.append(row)
                if match is not None:
                    checks.append(match)

        token = f"{self.run.run_id}:{identifier}"
        if posts:
            self.client.insert_post_rows(posts, token)
        if checks:
            self.client.insert_watchlist_rows(checks, token)
        if candidates:
            self.enrichment.buffer.add(candidates, self.labels, self.topic_rules)
        return len(posts)


class InteractionOutput(BufferedOutput):
    def __init__(self, settings, run):
        super().__init__(settings, run, interactions=True)

    def convert(self, record):
        try:
            return decode_interaction(binary(record["value"]))
        except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
            log.warning("Malformed enriched Kafka message dropped")
            self.heartbeat.dropped(1)
            return None

    def write(self, records, identifier):
        rows = [row for row in records if row is not None]
        if rows:
            try:
                self.client.insert_interaction_rows(rows, f"{self.run.run_id}:{identifier}")
            except RuntimeError:
                log.exception("ClickHouse insert failed; dropped %d interactions", len(rows))
                self.heartbeat.dropped(len(rows))
                return 0
        return len(rows)
