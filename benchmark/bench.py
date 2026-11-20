"""Collect original Kafka envelopes and measure Kafka-to-ClickHouse visibility."""

import argparse
import base64
import csv
import hashlib
import json
import math
import os
import re
import statistics
import time
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from kafka import KafkaConsumer, KafkaProducer, TopicPartition
from kafka.admin import KafkaAdminClient, NewTopic

from bluesky_processing.interactions import extract_relations
from bluesky_processing.normalize import normalize_post_content
from resources import RESOURCE_FIELDS, metrics as resource_metrics, time_namespace_offsets

BOOTSTRAP = os.environ["KAFKA_BOOTSTRAP"]
PARTITIONS = 6
POST = "app.bsky.feed.post"
TOPIC_ID = "benchmark-tagged"
WATCHLIST_ID = "benchmark-keyword"
POLL_SECONDS = 0.25
SAMPLE_SIZE = 128
OUTPUT_COUNTS_SQL = """
SELECT (SELECT count() FROM post_changes),
       (SELECT count() FROM post_watchlist_checks),
       (SELECT sumMerge(post_count_state) FROM tag_minute),
       (SELECT sumMerge(post_count_state) FROM topic_minute),
       (SELECT sumMerge(mention_count_state) FROM watchlist_minute)
"""


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def encode(value):
    return base64.b64encode(value).decode("ascii") if value is not None else None


def decode(value):
    return base64.b64decode(value) if value is not None else None


def utc_time(value):
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo is None:
        raise ValueError("Missing timezone")
    return result.astimezone(timezone.utc)


def post_details(raw):
    envelope = json.loads(raw)
    payload = envelope["message"]["payload"]
    if payload.get("collection") != POST or payload.get("operation") != "create":
        return None
    record = payload["record"]
    uri = f"at://{payload['did']}/{POST}/{payload['rkey']}"
    if not re.fullmatch(r"at://did:[^/]+/app\.bsky\.feed\.post/[A-Za-z0-9._~:-]+", uri):
        raise ValueError("Invalid post URI")
    event_time = utc_time(record["createdAt"])
    utc_time(envelope["ingest"]["ingest_time"])
    record_json = json.dumps(record)
    if not isinstance(record["text"], str) or extract_relations(POST, record_json):
        return None
    _, text_match, _, tags = normalize_post_content(record_json)
    return uri, event_time.replace(second=0, microsecond=0).strftime("%Y-%m-%d %H:%M:%S"), text_match, tags


def topics(names):
    with KafkaAdminClient(bootstrap_servers=BOOTSTRAP) as admin:
        admin.create_topics([NewTopic(name, PARTITIONS, 1, topic_configs={
            "retention.ms": "604800000", "max.message.bytes": "8388608",
        }) for name in names])


def capture(topic, directory, limit, timeout):
    directory.mkdir(parents=True, exist_ok=True)
    temporary = directory / "raw.jsonl.part"
    started = datetime.now(timezone.utc)
    deadline = time.monotonic() + timeout
    seen = set()
    skipped = 0
    partitions = [TopicPartition(topic, number) for number in range(PARTITIONS)]
    with KafkaConsumer(bootstrap_servers=BOOTSTRAP, auto_offset_reset="earliest",
                       enable_auto_commit=False) as consumer, temporary.open("x", encoding="utf-8") as output:
        consumer.assign(partitions)
        consumer.seek_to_beginning(*partitions)
        while len(seen) < limit and time.monotonic() < deadline:
            for row in (item for rows in consumer.poll(timeout_ms=1000).values() for item in rows):
                try:
                    post = post_details(row.value)
                except (ValueError, TypeError, KeyError, AttributeError):
                    post = None
                if post is None or post[0] in seen:
                    skipped += 1
                    continue
                uri = post[0]
                seen.add(uri)
                output.write(json.dumps({
                    "uri": uri, "partition": row.partition, "offset": row.offset,
                    "key": encode(row.key), "value": encode(row.value),
                    "headers": [[key, encode(value)] for key, value in row.headers],
                }) + "\n")
                if len(seen) == limit:
                    break
    if len(seen) != limit:
        raise RuntimeError(f"Collected {len(seen)}/{limit} usable posts before timeout. See collector.log")
    dataset = directory / "raw.jsonl"
    temporary.replace(dataset)
    with dataset.open("rb") as source:
        checksum = hashlib.file_digest(source, "sha256").hexdigest()
    info = {"sha256": checksum,
            "topic": topic, "source": os.environ["BENCH_JETSTREAM_HOST"], "posts": len(seen),
            "skipped": skipped, "started_utc": started.isoformat(),
            "finished_utc": datetime.now(timezone.utc).isoformat()}
    write_json(directory / "dataset.json", info)
    print(json.dumps(info))


def read_dataset(directory, limit):
    info = json.loads((directory / "dataset.json").read_text(encoding="utf-8"))
    with (directory / "raw.jsonl").open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != info["sha256"]:
            raise RuntimeError("Dataset checksum mismatch")
        source.seek(0)
        rows = [json.loads(source.readline()) for _ in range(min(info["posts"], limit))]
    if len(rows) != limit:
        raise RuntimeError(f"Capture at least {limit} posts including one warm-up post")
    return info, rows


def plan(dataset, output, minimum, maximum):
    info, rows = read_dataset(dataset, maximum + 1)
    tags = Counter()
    words = Counter()
    candidates = ("the", "you", "and", "for", "a", "que", "de", "の")
    patterns = {word: re.compile(rf"(?<!\w){re.escape(word)}(?!\w)") for word in candidates}
    for row in rows[1:minimum + 1]:
        _, _, text, labels = post_details(decode(row["value"]))
        tags.update(tag for tag in labels if re.fullmatch(r"[\w-]+", tag))
        words.update(word for word, pattern in patterns.items() if pattern.search(text))
    if not tags or not words:
        raise RuntimeError("Smallest replay prefix needs posts with hashtags and a watchlist keyword")
    rules = {"dataset": info, "tracked_hashtags": [tag for tag, _ in tags.most_common(5)],
             "keyword": words.most_common(1)[0][0], "topic_id": TOPIC_ID, "watchlist_id": WATCHLIST_ID}
    write_json(output, rules)
    print("\n".join([rules["keyword"], *rules["tracked_hashtags"]]))


def query(sql, database=None):
    params = {"database": database or os.environ["BENCH_RESULT_DB"], "query": sql}
    request = urllib.request.Request(os.environ["CLICKHOUSE_URL"] + "/?" + urllib.parse.urlencode(params),
                                     data=b"", headers={"X-ClickHouse-User": os.environ["CLICKHOUSE_USER"],
                                                        "X-ClickHouse-Key": os.environ["CLICKHOUSE_PASSWORD"]})
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        raise RuntimeError(exc.read().decode("utf-8", errors="replace")) from None


def create_database(name):
    if not re.fullmatch(r"benchmark_[a-z0-9_]+", name):
        raise ValueError("Expected an isolated benchmark database")
    query(f"CREATE DATABASE {name}", "default")


def send(producer, topic, row):
    return producer.send(topic, partition=row["partition"], key=decode(row["key"]), value=decode(row["value"]),
                         headers=[(key, decode(value)) for key, value in row["headers"]])


def replay(producer, topic, rows, rate, stamp, started):
    futures = []
    for index, row in enumerate(rows):
        remaining = started + index / rate - time.monotonic()
        if remaining > 0:
            time.sleep(remaining)
        stamp[index] = time.monotonic()
        futures.append(send(producer, topic, row))
    producer.flush(timeout=60)
    for future in futures:
        future.get(timeout=0)
    return time.monotonic()


def uri_list(values):
    return ",".join("'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'" for value in values)


def wait_warmup(producer, topic, row, timeout):
    send(producer, topic, row).get(timeout=30)
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if int(query(f"SELECT count() FROM post_changes WHERE record_uri IN ({uri_list([row['uri']])})")) == 1:
            return
        time.sleep(POLL_SECONDS)
    raise RuntimeError("Warm-up post never appeared in ClickHouse")


def observe(producer, topic, rows, expected, rate, timeout):
    size = len(rows)
    sampled = {rows[index]["uri"]: index for index in
               (sample * size // min(size, SAMPLE_SIZE) for sample in range(min(size, SAMPLE_SIZE)))}
    stamp = [None] * size
    delays = {}
    full_at = None
    row_count = 0
    required = [counts.total() for counts in expected.values()]
    started = time.monotonic()
    with ThreadPoolExecutor(max_workers=1) as pool:
        sending = pool.submit(replay, producer, topic, rows, rate, stamp, started)
        deadline = started + size / rate + timeout
        while time.monotonic() < deadline:
            if sending.done():
                sending.result()
            if sampled:
                visible = query(f"SELECT record_uri FROM post_changes WHERE record_uri IN ({uri_list(sampled)})")
                observed = time.monotonic()
                for uri in set(visible.splitlines()):
                    delays[uri] = observed - stamp[sampled.pop(uri)]
            counts = [int(value) for value in query(OUTPUT_COUNTS_SQL).split()]
            row_count = counts[0]
            if full_at is None and all(actual >= target for actual, target in zip(counts, required, strict=True)):
                full_at = time.monotonic()
            if full_at is not None and sending.done() and not sampled:
                break
            time.sleep(POLL_SECONDS)
        sent_at = sending.result()
    return stamp, started, sent_at, full_at, row_count, delays, len(sampled)


def distribution(sql):
    return Counter({tuple(row[:-1]): int(row[-1]) for row in
                    (json.loads(line) for line in query(sql + " FORMAT JSONCompactEachRow").splitlines())})


def expected_outputs(rows, rules):
    posts, checks, tags, topics_expected, mentions = (Counter() for _ in range(5))
    accepted = set(rules["tracked_hashtags"])
    keyword = re.compile(rf"(?<!\w){re.escape(rules['keyword'])}(?!\w)")
    for row in rows:
        uri, bucket, text, labels = post_details(decode(row["value"]))
        posts[(uri,)] += 1
        tracked = accepted.intersection(labels)
        for tag in tracked:
            tags[(tag, bucket)] += 1
        if tracked:
            topics_expected[(rules["topic_id"], bucket)] += 1
        if keyword.search(text):
            mentions[(rules["watchlist_id"], bucket)] += 1
            checks[(uri,)] += 1
    # The totals are polled in this order before checking each URI and bucket.
    return dict(zip(("post_changes", "post_watchlist_checks", "tag_minute", "topic_minute", "watchlist_minute"),
                    (posts, checks, tags, topics_expected, mentions), strict=True))


def verify(expected):
    comparisons = {}
    for table, sql in (
        ("post_changes", "SELECT record_uri, count() FROM post_changes GROUP BY record_uri"),
        ("post_watchlist_checks", "SELECT record_uri, count() FROM post_watchlist_checks GROUP BY record_uri"),
        ("tag_minute", "SELECT tag, bucket_time, sumMerge(post_count_state) FROM tag_minute GROUP BY tag, bucket_time"),
        ("topic_minute",
         "SELECT topic_id, bucket_time, sumMerge(post_count_state) FROM topic_minute GROUP BY topic_id, bucket_time"),
        ("watchlist_minute", "SELECT watchlist_id, bucket_time, sumMerge(mention_count_state) "
         "FROM watchlist_minute GROUP BY watchlist_id, bucket_time"),
    ):
        reference = expected[table]
        actual = distribution(sql)
        comparisons[table] = {"expected": reference.total(), "actual": actual.total(),
                              "missing": (reference - actual).total(), "extra": (actual - reference).total()}
    return comparisons


def measure(args):
    size = args.rate * args.seconds
    info, rows = read_dataset(args.dataset, size + 1)
    rules = json.loads(args.rules.read_text(encoding="utf-8"))
    if rules["dataset"]["sha256"] != info["sha256"]:
        raise RuntimeError("Benchmark rules belong to a different dataset")
    expected = expected_outputs(rows, rules)
    with KafkaProducer(bootstrap_servers=BOOTSTRAP, acks="all", linger_ms=2,
                       max_request_size=8388608) as producer:
        wait_warmup(producer, args.topic, rows[0], args.timeout)
        stamp, started, sent_at, full_at, count, delays, missed = observe(
            producer, args.topic, rows[1:], expected, args.rate, args.timeout
        )
    correctness = verify(expected)
    valid = full_at is not None and not missed and all(
        not item["missing"] and not item["extra"] for item in correctness.values()
    )
    send_seconds = max(stamp[-1] - started, 0.001) + 1 / args.rate
    actual_rate = size / send_seconds
    valid = valid and actual_rate >= 0.95 * args.rate
    ordered = sorted(delays.values())
    result = {"engine": args.engine, "target_events_per_second": args.rate, "actual_events_per_second": actual_rate,
              "events": size, "posts_visible": count - 1, "dataset_sha256": info["sha256"],
              "replay_seconds": send_seconds, "poll_seconds": POLL_SECONDS,
              "p50_ms": statistics.median(ordered) * 1000 if ordered else None,
              "p95_ms": ordered[math.ceil(0.95 * len(ordered)) - 1] * 1000 if ordered else None,
              "drain_seconds": max(0, full_at - sent_at) if full_at is not None else None,
              "samples": len(delays), "missing_samples": missed, "correctness": correctness, "valid": valid,
              "resource_window": {"start": stamp[0], "end": full_at,
                                  "time_namespace_offsets": time_namespace_offsets()}}
    write_json(args.output, result)
    write_json(args.output.with_suffix(".samples.json"), [round(value * 1000, 3) for value in ordered])
    print(json.dumps(result))
    if not valid:
        raise RuntimeError(f"Invalid trial. Inspect {args.output}")


def plot_comparison(axes, trials, metric, ylabel, title):
    rates = sorted({trial["target_events_per_second"] for trial in trials})
    for index, engine in enumerate(("spark", "flink")):
        medians = [statistics.median(trial[metric] for trial in trials
                                     if trial["engine"] == engine and trial["target_events_per_second"] == rate)
                   for rate in rates]
        positions = [offset + (index - 0.5) * 0.36 for offset in range(len(rates))]
        bars = axes.bar(positions, medians, width=0.36, label=engine.capitalize())
        axes.bar_label(bars, fmt="%.0f", padding=3)
    axes.set(xticks=list(range(len(rates))), xticklabels=rates, xlabel="Tải phát (sự kiện/giây)",
             ylabel=ylabel, title=title)
    axes.margins(y=0.15)
    axes.legend()


def summarize(directory):
    import matplotlib.pyplot as plt

    paths = [path for path in sorted(directory.glob("trial-*.json"))
             if not path.name.endswith(".samples.json")]
    trials = [json.loads(path.read_text(encoding="utf-8")) for path in paths]
    if not trials or not all(trial["valid"] for trial in trials):
        raise RuntimeError("Comparison requires completed and valid trials")
    has_resources = any("resource_window" in trial for trial in trials)
    fields = ["engine", "target_events_per_second", "actual_events_per_second", "events", "posts_visible",
              "samples", "p50_ms", "p95_ms", "drain_seconds", "valid"]
    if has_resources:
        for path, trial in zip(paths, trials, strict=True):
            sample_file = path.with_suffix(".resources.jsonl")
            trial.update(resource_metrics(sample_file, trial["resource_window"], trial["events"]))
        for path, trial in zip(paths, trials, strict=True):
            temporary = path.with_suffix(".tmp")
            write_json(temporary, trial)
            temporary.replace(path)
        fields.extend(RESOURCE_FIELDS)
        fields.append("resource_window_seconds")
    with (directory / "trials.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(trials)

    figure, axes = plt.subplots(figsize=(8, 4.5), layout="constrained")
    plot_comparison(axes, trials, "p95_ms", "Độ trễ p95 (ms)", "Kafka → post_changes trong ClickHouse")
    figure.savefig(directory / "latency-p95.png", dpi=180)
    plt.close(figure)
    if has_resources:
        figure, (cpu, memory) = plt.subplots(1, 2, figsize=(11, 4.5), layout="constrained")
        plot_comparison(cpu, trials, "cpu_seconds_per_1000_events", "CPU-giây / 1.000 sự kiện", "CPU")
        plot_comparison(memory, trials, "memory_peak_mib", "Đỉnh RAM (MiB)", "RAM")
        figure.savefig(directory / "resources.png", dpi=180)
        plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("topics").add_argument("names", nargs="+")
    collector = commands.add_parser("capture")
    collector.add_argument("topic")
    collector.add_argument("directory", type=Path)
    collector.add_argument("limit", type=int)
    collector.add_argument("timeout", type=int)
    planner = commands.add_parser("plan")
    planner.add_argument("dataset", type=Path)
    planner.add_argument("output", type=Path)
    planner.add_argument("minimum", type=int)
    planner.add_argument("maximum", type=int)
    commands.add_parser("database").add_argument("name")
    trial = commands.add_parser("measure")
    trial.add_argument("engine", choices=("spark", "flink"))
    trial.add_argument("dataset", type=Path)
    trial.add_argument("rules", type=Path)
    trial.add_argument("output", type=Path)
    trial.add_argument("topic")
    trial.add_argument("rate", type=int)
    trial.add_argument("seconds", type=int)
    trial.add_argument("timeout", type=int)
    commands.add_parser("summary").add_argument("directory", type=Path)

    args = parser.parse_args()
    match args.command:
        case "topics":
            topics(args.names)
        case "capture":
            capture(args.topic, args.directory, args.limit, args.timeout)
        case "plan":
            plan(args.dataset, args.output, args.minimum, args.maximum)
        case "database":
            create_database(args.name)
        case "measure":
            measure(args)
        case "summary":
            summarize(args.directory)


if __name__ == "__main__":
    main()
