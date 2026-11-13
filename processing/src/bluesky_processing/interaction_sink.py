"""Consume enriched Kafka messages; demo insert failures advance the checkpoint."""

import json
import logging
from itertools import islice

from bluesky_processing.clickhouse import ClickHouseClient, INTERACTION_COLUMNS
from bluesky_processing.counts import emit_counts, rows_for_sink
from bluesky_processing.interactions import utc_timestamp

log = logging.getLogger(__name__)


def decode_interaction(value) -> dict:
    message = json.loads(value)
    if message.get("schema_version") != 1:
        raise ValueError("Unsupported enriched message version")
    row = message["interaction"]
    result = {name: row[name] for name in INTERACTION_COLUMNS}
    for name, item in result.items():
        if name in {"subject_hashtags", "subject_topic_ids"}:
            if not isinstance(item, list) or any(not isinstance(label, str) for label in item):
                raise ValueError("Invalid interaction labels")
        elif not isinstance(item, str):
            raise ValueError("Invalid interaction field")
    if result["operation"] != "create" or result["interaction_type"] not in {"like", "repost", "reply", "quote"}:
        raise ValueError("Unsupported interaction activity")
    result["event_time"] = utc_timestamp(result["event_time"])
    result["subject_created_at"] = utc_timestamp(result["subject_created_at"])
    return result


def insert_interaction_batch(records, batch_id, settings, run, *, client=None, heartbeat=None):
    client = client or ClickHouseClient(settings)
    ordered = records.orderBy("topic", "partition", "offset").select("value")
    iterator = iter(ordered.toLocalIterator())
    chunk_id = 0
    stored = 0
    sink_counts: dict[tuple[str, str, str], int] = {}
    while chunk := list(islice(iterator, settings.clickhouse_batch_rows)):
        rows = []
        malformed = 0
        for record in chunk:
            try:
                rows.append(decode_interaction(bytes(record.value)))
            except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
                log.warning("Malformed enriched Kafka message dropped in batch %s", batch_id)
                malformed += 1
                key = ("sink.malformed", "unknown", "")
                sink_counts[key] = sink_counts.get(key, 0) + 1
        if malformed and heartbeat is not None:
            heartbeat.dropped(malformed)
        if rows:
            try:
                client.insert_interaction_rows(rows, f"{run.run_id}:{batch_id}:{chunk_id}")
                stored += len(rows)
                for row in rows:
                    key = ("sink.stored", row["interaction_type"], "")
                    sink_counts[key] = sink_counts.get(key, 0) + 1
            except RuntimeError:
                # urllib has no native retry policy; do not rethrow into foreachBatch.
                log.exception("ClickHouse insert failed; dropped %d interactions in batch %s", len(rows), batch_id)
                if heartbeat is not None:
                    heartbeat.dropped(len(rows))
                for row in rows:
                    key = ("sink.insert_failed", row["interaction_type"], "")
                    sink_counts[key] = sink_counts.get(key, 0) + 1
        chunk_id += 1
    emit_counts(client, rows_for_sink(sink_counts, run.run_id, batch_id))
    if heartbeat is not None:
        heartbeat.batch_done(batch_id, stored)


def start_interaction_sink(spark, settings, run, *, available_now=False, heartbeat=None):
    ClickHouseClient(settings).check_interaction_target()
    records = spark.readStream.format("kafka").options(**settings.kafka_options(interactions=True)).load()
    writer = (records.writeStream.queryName("interaction-sink")
              .foreachBatch(lambda batch, batch_id: insert_interaction_batch(batch, batch_id, settings, run, heartbeat=heartbeat))
              .option("checkpointLocation", run.checkpoint.as_uri()))
    if available_now:
        writer = writer.trigger(availableNow=True)
    return writer.start()
