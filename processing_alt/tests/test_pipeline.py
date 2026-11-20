"""Opt-in parity checks with real Kafka, PostgreSQL, Hazelcast and ClickHouse."""

import json
import os
import signal
import subprocess
import sys
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

import psycopg
import pyarrow.parquet as pq
import pytest
from kafka import KafkaProducer
from kafka.admin import KafkaAdminClient, NewTopic
from psycopg import sql

from bluesky_processing.clickhouse import ClickHouseClient
from bluesky_processing_alt.config import Settings

pytestmark = pytest.mark.skipif(os.environ.get("PROCESSING_ALT_LIVE_TESTS") != "1",
                               reason="Requires Flink and shared infrastructure")


@pytest.fixture
def appview():
    uri = "at://did:plc:remote/app.bsky.feed.post/old"
    requests = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            uris = parse_qs(urlparse(self.path).query)["uris"]
            requests.append(uris)
            data = {"posts": [{"uri": uri, "author": {"did": "did:plc:remote"}, "record": {
                "createdAt": "2020-01-01T00:00:00Z", "text": "Spark remote", "tags": ["Spark", "untracked"],
                "langs": ["vi-VN"],
            }}] if uri in uris else []}
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(data).encode())

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield uri, f"http://127.0.0.1:{server.server_port}", requests
        finally:
            server.shutdown()
            thread.join()


def command(*args):
    return [sys.executable, "-m", "bluesky_processing_alt", *args]


def run(env, *args):
    result = subprocess.run(command(*args), env=env, text=True, capture_output=True, timeout=90)
    assert result.returncode == 0, result.stdout + result.stderr
    return result.stdout


@pytest.fixture
def infrastructure(tmp_path, monkeypatch, appview):
    base = Settings()
    name = "flink_" + uuid4().hex[:12]
    raw = name + ".raw"
    enriched = name + ".enriched"
    with KafkaAdminClient(bootstrap_servers=base.kafka_bootstrap) as admin:
        admin.create_topics([NewTopic(raw, 2, 1)])
        with psycopg.connect(base.postgres_dsn.get_secret_value(), autocommit=True) as pg:
            pg.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
            dsn = psycopg.conninfo.make_conninfo(base.postgres_dsn.get_secret_value(), dbname=name)
            for key, value in {
                "KAFKA_TOPIC_LIVE": raw, "PROCESSING_ALT_KAFKA_INTERACTION_TOPIC": enriched,
                "CLICKHOUSE_ALT_DB": name, "POSTGRES_DSN": dsn, "PROCESSING_ALT_HAZELCAST_MAP_NAME": name,
                "PROCESSING_ALT_DATA_DIR": str(tmp_path / "data"),
                "PROCESSING_ALT_CHECKPOINT_DIR": str(tmp_path / "checkpoints"),
                "PROCESSING_ALT_ENRICHMENT_MAX_URIS": "1", "PROCESSING_ALT_APPVIEW_URL": appview[1],
                "PROCESSING_ALT_CLICKHOUSE_CHECK_COUNTERS_ENABLED": "true",
                "PROCESSING_ALT_FLINK_CHECKPOINT_INTERVAL_MS": "1000",
            }.items():
                monkeypatch.setenv(key, value)
            env = os.environ.copy()
            client = ClickHouseClient(Settings())
            try:
                run(env, "prepare-kafka")
                run(env, "init-postgres")
                run(env, "init-clickhouse")
                run(env, "track-hashtag", "--hashtag", "spark")
                run(env, "set-topic", "--topic-id", "tech", "--name", "Tech", "--topic-hashtag", "untracked")
                run(env, "set-watchlist", "--watchlist-id", "brand", "--name", "Brand", "--keyword", "spark")
                with KafkaProducer(bootstrap_servers=base.kafka_bootstrap) as producer:
                    yield env, client, producer, raw
            finally:
                ClickHouseClient(base.model_copy(update={"clickhouse_database": "default"})).execute(
                    f"DROP DATABASE IF EXISTS {name}"
                )
                pg.execute(sql.SQL("DROP DATABASE IF EXISTS {}").format(sql.Identifier(name)))
                admin.delete_topics([raw, enriched])


def send(producer, topic, key, kind, **record):
    value = {"schema_version": 1, "ingest": {"source": "jetstream", "mode": "realtime",
             "ingest_time": "2026-11-11T10:05:00.654321+07:00"},
             "message": {"payload": {"did": "did:plc:author", "collection": "app.bsky.feed." + kind,
             "rkey": key, "operation": "create",
             "record": {"createdAt": "2026-11-10T10:00:00.123456+07:00", **record}}}}
    raw = json.dumps(value).encode()
    producer.send(topic, partition=0, key=key.encode(), value=raw,
                  headers=[("fixture", b"first"), ("fixture", b"second")]).get(timeout=10)
    return raw


def test_bounded_flow_and_resume(infrastructure, appview):
    env, client, producer, topic = infrastructure
    send(producer, topic, "backlog", "post", text="Skipped")
    run(env, "stream", "--checkpoint", "--available-now")
    target = "at://did:plc:author/app.bsky.feed.post/post"
    post = send(producer, topic, "post", "post", text="Spark post", tags=["SPARK", "untracked"], langs=["vi-VN"],
                reply={"parent": {"uri": appview[0]}},
                embed={"$type": "app.bsky.embed.record", "record": {"uri": appview[0]}})
    send(producer, topic, "like", "like", subject={"uri": target})
    send(producer, topic, "repost", "repost", subject={"uri": target})

    run(env, "stream", "--checkpoint", "--available-now")
    assert client.execute("SELECT count() FROM post_changes").strip() == "1"
    assert client.execute("SELECT count() FROM interaction_changes").strip() == "0"
    run(env, "stream-interactions", "--checkpoint", "--available-now")
    run(env, "stream-interactions", "--checkpoint", "--available-now")

    records = [json.loads(line) for line in client.execute(
        "SELECT interaction_type,event_time,subject_created_at,subject_hashtags,subject_topic_ids,ingest_time "
        "FROM interaction_changes ORDER BY interaction_type FORMAT JSONEachRow"
    ).splitlines()]
    assert [r["interaction_type"] for r in records] == ["like", "quote", "reply", "repost"]
    assert all(r["event_time"] == "2026-11-10 03:00:00.123456" for r in records)
    assert all(r["ingest_time"] == "2026-11-11 03:05:00.654321" for r in records)
    assert all(r["subject_hashtags"] == ["spark"] and r["subject_topic_ids"] == ["tech"] for r in records)
    assert sum(r["subject_created_at"].startswith("2020") for r in records) == 2
    assert appview[2] == [[appview[0]]]
    for query, expected in (
        ("SELECT count() FROM post_watchlist_checks", "1"),
        ("SELECT count() FROM post_changes_check_counter", "1"),
        ("SELECT count() FROM post_watchlist_checks_check_counter", "1"),
        ("SELECT count() FROM interaction_changes_check_counter", "4"),
        ("SELECT sumMerge(interaction_count_state) FROM post_interaction_minute", "4"),
    ):
        assert client.execute(query).strip() == expected

    files = list(Path(env["PROCESSING_ALT_DATA_DIR"]).rglob("*.parquet"))
    rows = [row for path in files for row in pq.ParquetFile(path).read().to_pylist()]
    assert sorted(row["kafka_offset"] for row in rows) == [1, 2, 3]
    saved = next(row for row in rows if row["kafka_key"] == b"post")
    assert saved["raw_value"] == post
    assert saved["kafka_headers"] == [{"key": "fixture", "value": b"first"}, {"key": "fixture", "value": b"second"}]


def wait_until(process, predicate):
    deadline = time.monotonic() + 50
    while time.monotonic() < deadline and process.poll() is None:
        if predicate():
            return
        time.sleep(0.2)
    raise AssertionError("Flink job stopped or its result did not become visible")


@contextmanager
def live_job(env, log_path):
    with log_path.open("w") as log:
        process = subprocess.Popen(command("stream", "--checkpoint"), env=env, stdout=log, stderr=log)
        try:
            wait_until(process, lambda: '"query_id"' in log_path.read_text())
            yield process
        except BaseException as exc:
            exc.add_note(log_path.read_text())
            raise
        finally:
            if process.poll() is None:
                process.send_signal(signal.SIGTERM)
                try:
                    process.wait(timeout=30)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
        assert process.returncode == 0, log_path.read_text()


def test_live_checkpoint_and_continuous_flush(infrastructure, tmp_path):
    env, client, producer, topic = infrastructure
    with live_job(env, tmp_path / "first.log") as job:
        send(producer, topic, "first", "post", text="Spark first")
        wait_until(job, lambda: client.execute("SELECT count() FROM post_changes").strip() == "1")

    checkpoints = Path(env["PROCESSING_ALT_CHECKPOINT_DIR"])
    assert list(checkpoints.rglob("savepoint-*/_metadata"))
    with live_job(env, tmp_path / "resumed.log") as job:
        assert '"restored_from": null' not in (tmp_path / "resumed.log").read_text()
        send(producer, topic, "second", "post", text="Spark second")
        try:
            wait_until(job, lambda: int(client.execute("SELECT count() FROM post_changes")) >= 2)
        except AssertionError as exc:
            exc.add_note(client.execute("SELECT record_uri, text_raw FROM post_changes FORMAT JSONEachRow"))
            raise
    assert client.execute("SELECT groupArray(text_raw) FROM (SELECT text_raw FROM post_changes ORDER BY text_raw)").strip() == (
        "['Spark first','Spark second']"
    )
