# BlueskyPulse Collector

Python service that collects Bluesky events from Jetstream v2 and publishes them as raw JSON to Kafka. This stage ends at the raw topic. Spark normalization is a later step.

A **job** is one collection request stored in PostgreSQL. A **worker** process polls that database, claims a job, and runs it. Creating a job does not start collection. The worker does.

| Mode         | How data is read                                     | Kafka topic                   |
| ------------ | ---------------------------------------------------- | ----------------------------- |
| **Realtime** | WebSocket `subscribeEvents`                          | `bsky.raw.jetstream.live`     |
| **Backfill** | HTTP `planSnapshot`, then `getSegment` or `getBlock` | `bsky.raw.jetstream.backfill` |

Both topics use the same envelope:
[`contracts/schemas/raw_jetstream_event.schema.json`](../contracts/schemas/raw_jetstream_event.schema.json).

Messages that cannot be published (too large, or not serialisable) go to `bsky.raw.jetstream.dlq`.

Docker Compose runs infrastructure only. The CLI and `bluesky-collector worker run` run on the host. Kafka Connect is optional: start it when you want the raw topics copied to MinIO.

---

## Quick start

Python 3.11 or newer, and Docker with Compose. Commands below say which directory they run from.

### 1. Environment file

From the repository root, copy the example once and fill in a Jetstream API key if you will run backfill. The live WebSocket does not use the key. The CLI reads this file even when you run commands from `collector/`.

```bash
cp .env.example .env
```

`KAFKA_BOOTSTRAP` must stay `localhost:9094`. Port `9092` advertises the Docker hostname `kafka`, which the host cannot resolve.

### 2. Infrastructure

From `infra/`:

```bash
cd infra
docker compose --env-file ../.env up -d postgres kafka kafka-init kafka-ui
```

| Piece                | Address                                            | Used for                               |
| -------------------- | -------------------------------------------------- | -------------------------------------- |
| PostgreSQL `bluesky` | `localhost:5432`                                   | Jobs, tasks, cursors, rate-limit state |
| Kafka                | host `localhost:9094`, Docker network `kafka:9092` | Raw topics                             |
| Kafka UI             | http://localhost:8080                              | Browse topics (cluster name `local`)   |

`--env-file ../.env` passes the MinIO credentials in the repo-root `.env` into Compose. Without that flag, Compose uses `bluesky` / `bluesky-secret`, which match `.env.example`.

### 3. Kafka Connect backup (optional)

Start this when you want raw topics copied to MinIO. Skip it if Kafka on the host is enough. From `infra/`, with the broker already up:

```bash
docker compose --env-file ../.env up -d minio minio-init kafka-connect connect-init
```

`connect-init` registers the sink connector `raw-backup-s3` and exits. Confirm it:

```bash
curl -s localhost:8083/connectors/raw-backup-s3/status
```

MinIO API is http://localhost:9000 and the console is http://localhost:9001. Details, including how to read an object back into Kafka, are in [Backup and restore](#backup-and-restore).

To start Postgres, Kafka, MinIO, and Connect together:

```bash
docker compose --env-file ../.env up -d
```

### 4. Python environment

From `collector/`. The package requires Python 3.11+.

```bash
cd ../collector
python3.11 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
```

On a later shell, from the repository root, only the activate step is needed:

```bash
cd collector
source .venv/bin/activate
```

### 5. Database schema

Safe to run again. Applied SQL files are skipped.

```bash
bluesky-collector db migrate
```

### 6. Create a job and run a worker

Leave the worker in its own terminal. It claims jobs whose type is listed in `--types`.

Realtime (no API key). This example keeps commit events for posts, likes, and reposts:

```bash
bluesky-collector job create-realtime \
  --name "realtime-posts-likes" \
  --collections "app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost" \
  --kinds "commit"

bluesky-collector worker run --types realtime --concurrency 1
```

Backfill needs `JETSTREAM_API_KEY` in `.env`. Keep the seq window small while testing. A wide range downloads a lot of bytes and will sit on the Jetstream quota. This example keeps creates only:

```bash
bluesky-collector job create-backfill \
  --name "backfill-sample" \
  --after-seq 25384242213 \
  --before-seq 25384242219 \
  --collections "app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost" \
  --kinds "commit" \
  --operations "create"

bluesky-collector worker run --types backfill --concurrency 2
```

One process can run both types:

```bash
bluesky-collector worker run --types backfill,realtime --concurrency 4
```

Open Kafka UI at http://localhost:8080 and read `bsky.raw.jetstream.live` and `bsky.raw.jetstream.backfill`. If Connect is running, objects land in the MinIO bucket `bluesky-raw` under `bronze/`.

---

## Backup and restore

Kafka keeps raw topics for 1 day. The connector `raw-backup-s3` copies them to MinIO so the bytes survive after Kafka deletes them. Connector config is [`infra/connect/raw-backup-s3.json`](../infra/connect/raw-backup-s3.json). Retention, lag, and capacity notes are in [infra/README.md](../infra/README.md).

Topics copied:

- `bsky.raw.jetstream.live`
- `bsky.raw.jetstream.backfill`
- `bsky.raw.jetstream.dlq`

Each line of an object is the Kafka message value, unchanged. It is the `raw_jetstream_event` envelope. The connector does not parse the JSON. The Kafka key (`did`) and headers (`mode`, `kind`, `collection`) are not stored, because the envelope already contains them.

Objects are laid out as:

```text
s3://bluesky-raw/bronze/<topic>/dt=YYYY-MM-DD/hour=HH/<topic>+<partition>+<start offset>.json.gz
```

`dt` and `hour` are UTC and come from the Kafka record timestamp, which is when the collector published the event. They follow that timestamp, which is close to `ingest.ingest_time`. A file closes after 200,000 records or after 10 minutes of record time. The start offset in the file name is the Kafka offset of the first record, so a connector restart rewrites the same object key.

### Start and check the connector

From `infra/`, if this step was skipped in the quick start:

```bash
docker compose --env-file ../.env up -d minio minio-init kafka-connect connect-init
```

```bash
# Connector and task state. All 6 tasks should be RUNNING.
curl -s localhost:8083/connectors/raw-backup-s3/status

# Lag per partition: LOG-END-OFFSET minus CURRENT-OFFSET.
docker compose exec kafka /opt/kafka/bin/kafka-consumer-groups.sh \
  --bootstrap-server localhost:9092 --describe --group connect-raw-backup-s3
```

The committed offset moves when a file is uploaded, so a lag of one open file per partition is normal. If a task is `FAILED`, the status payload has the stack trace. After the cause is fixed:

```bash
curl -s -X POST "localhost:8083/connectors/raw-backup-s3/restart?includeTasks=true&onlyFailed=true"
```

To change the connector, edit `infra/connect/raw-backup-s3.json` and run `docker compose up connect-init` from `infra/`. The `PUT` is safe to repeat.

Kafka UI (http://localhost:8080) shows the same connector under the **Kafka Connect** tab (cluster `local`, Connect cluster `raw-backup`).

### Read a backup object

From `infra/`. List first, then print one object. Credentials come from the MinIO container environment.

```bash
docker compose exec minio sh -c \
  'mc alias set l http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null &&
   mc ls -r l/bluesky-raw/bronze/'
```

### Restore one object into Kafka

Replay writes to `bsky.raw.jetstream.restore`, a separate topic from the live and backfill topics. Replace the object path with one from `mc ls`. This example restores one backfill file. `max.request.size` matches the 8 MB broker limit.

Run from `infra/`:

```bash
docker compose exec minio sh -c \
  'mc alias set l http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null &&
   mc cat l/bluesky-raw/bronze/bsky.raw.jetstream.backfill/dt=2026-10-29/hour=17/bsky.raw.jetstream.backfill+0+0000000000.json.gz' \
  | gunzip \
  | docker compose exec -T kafka /opt/kafka/bin/kafka-console-producer.sh \
      --bootstrap-server localhost:9092 \
      --topic bsky.raw.jetstream.restore \
      --producer-property max.request.size=8388608
```

Each line becomes one message. The producer runs inside the Kafka container, so the bootstrap address is `localhost:9092` on the Docker network. Restored messages have no key, so per-DID ordering across partitions is lost. Downstream orders events by `payload.seq`.

---

## Configuration

| Variable               | Required      | Meaning                                                                                                                                                                                                                         |
| ---------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JETSTREAM_API_KEY`    | Backfill only | Bearer token for `planSnapshot`, `listSegments`, `getSegment`, `getBlock`. Create one at https://bsky.network. The live WebSocket does not use it.                                                                              |
| `JETSTREAM_HOST`       | Yes           | Jetstream v2 host, no scheme. Default `jetstream.us-west.bsky.network`. Replay exists only on v2 (`jetstream.us-west` / `jetstream.us-east`). `jetstream1` / `jetstream2` are v1 and cannot backfill.                           |
| `KAFKA_BOOTSTRAP`      | Yes           | `localhost:9094` when the worker runs on the host. Kafka also listens on `kafka:9092` for containers (Kafka UI, Connect). Using `localhost:9092` fails: that port advertises the Docker hostname `kafka`, which the host cannot resolve. |
| `KAFKA_TOPIC_LIVE`     | Yes           | Realtime output. Default `bsky.raw.jetstream.live`.                                                                                                                                                                             |
| `KAFKA_TOPIC_BACKFILL` | Yes           | Backfill output. Default `bsky.raw.jetstream.backfill`.                                                                                                                                                                         |
| `KAFKA_TOPIC_DLQ`      | Yes           | Dead-letter topic. Default `bsky.raw.jetstream.dlq`.                                                                                                                                                                            |
| `POSTGRES_DSN`         | Yes           | `postgresql://bluesky:bluesky@localhost:5432/bluesky`. Tables live in the database named `bluesky`.                                                                                                                             |
| `WORKER_TYPES`         | Yes           | Comma-separated types this process will claim: `backfill`, `realtime`, or both. A realtime-only worker ignores backfill jobs.                                                                                                   |
| `WORKER_CONCURRENCY`   | Yes           | How many jobs this process runs at once.                                                                                                                                                                                        |
| `WORKER_LEASE_SECONDS` | Yes           | How long a claimed job stays owned by this worker. After a crash, another worker can take it once the lease expires. Default 60.                                                                                                |
| `LOG_LEVEL`            | No            | `DEBUG`, `INFO`, `WARNING`, or `ERROR`.                                                                                                                                                                                         |

`MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `RAW_BACKUP_BUCKET`, and `KAFKA_CONNECT_URL` in `.env` are for Compose and for checking Connect. The collector worker does not read them.

Job-specific filters (`collections`, `dids`, `kinds`, `operations`, seq bounds, cursor) are stored on the job row. They are not env vars. Pass them to `job create-backfill` or `job create-realtime`.

Limits enforced by Jetstream:

- At most 100 collections and 10,000 DIDs.
- `collections` filters commit events only. `identity`, `account`, and `sync` still arrive unless `kinds` excludes them.
- The CLI default kinds for a new job are `commit,sync`. The quick start examples pass `--kinds commit`.

### Operation filter

`--operations create,update,delete` keeps only commits with those operations. Omit it to keep all three.

- Like `collections`, it applies to commit events only. `identity`, `account`, and `sync` events still pass.
- `create` also matches archive "create resync" rows, which are published as `operation: "create"`.
- `kinds` must include `commit` (or be left empty), otherwise the job is rejected at create time.
- Jetstream has no server-side operation filter. The collector downloads and decodes everything matching the other filters, then drops the rest. Bandwidth and the backfill byte quota are unchanged.

Keep `delete` on the main pipeline job. Processing (docs 02/03) needs deletes to undo posts, likes, and reposts. Use the operation filter for a separate analysis or experiment job, as in the backfill sample above.

---

## Control plane

PostgreSQL is the queue. The future UI will insert and update these same tables. There is no HTTP API in the collector.

| Table        | What it stores                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `job`        | One collection request: type, filters (`params`), `status`, `desired_state`, progress.                   |
| `task`       | One backfill work unit: a whole segment, or a block range inside a segment. Realtime jobs have no tasks. |
| `job_log`    | Errors, 429s, and state changes.                                                                         |
| `rate_limit` | Shared "do not call this host until …" timestamp after a 429.                                            |
| `worker`     | Heartbeat of each `worker run` process.                                                                  |
| `_migration` | Which SQL files have been applied.                                                                       |

`status` is what the worker last did. `desired_state` is what you asked for (`running`, `paused`, `cancelled`). Pause and cancel write `desired_state`. The worker notices on its next check and stops.

```text
pending → planning → running → completed     (backfill, all tasks done)
pending → running                            (realtime, stays running)
running → paused      (job pause)
paused  → running     (job resume)
running → failed      (auth error, or retries exhausted)
failed  → running     (job retry)
running → cancelled   (job cancel)
```

Claiming uses `SELECT … FOR UPDATE SKIP LOCKED` plus a lease. Two workers will not run the same job.

---

## Realtime flow

```text
job create-realtime
        │
        ▼
   row in job (status=pending, desired_state=running)
        │
        ▼
worker run --types realtime
        │  claims the job, lease + heartbeat
        ▼
WebSocket  wss://<host>/xrpc/network.bsky.jetstream.subscribeEvents
           ?collections=…&dids=…&kinds=…&cursor=<seq>
        │
        ▼
each frame is already JSON
        │
        ▼
drop commits whose operation is not in params.operations
        │
        ▼
wrap it (ingest metadata + original message)
        │
        ▼
Kafka  bsky.raw.jetstream.live
        │  key = payload.did
        ▼
every 100 seen events (published or dropped), flush and save job.cursor_seq
```

The cursor saves the last **seen** seq, not the last published one, so a job that drops most events still resumes from the right place after a restart.

Cursor choice when the worker starts:

1. `job.cursor_seq` if this job has already published something.
2. Else the `--cursor` you passed at create time.
3. Else no cursor: Jetstream sends from the live tip.

The socket cursor is inclusive and delivery is at-least-once, so a reconnect can repeat the last event. Downstream should key on `payload.seq` and the record URI `at://{did}/{collection}/{rkey}`.

Reconnect uses backoff from 250 ms up to 30 s. Progress resets the backoff.

| Server signal     | What the worker does                                                                                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ConsumerTooSlow` | Reconnect with the last saved seq.                                                                                                                                                           |
| `CursorTooOld`    | The cursor is outside the ~36 h live lookback. The worker inserts a new **backfill** job from that seq, then continues live from the tip. A backfill worker must be running to fill the gap. |
| Disconnect        | Reconnect with `cursor=<last seq>`.                                                                                                                                                          |

`job pause` or `job cancel` is checked about every 30 seconds. The current batch is flushed, `cursor_seq` is saved, and the socket closes.

---

## Backfill flow

History is not a WebSocket replay. Jetstream plans which sealed segment files might contain your filter, then you download those files over HTTP.

```text
job create-backfill
        │
        ▼
worker claims the job
        │
        ├─ params.segments set?
        │     yes → listSegments, one task per named file (skip planSnapshot)
        │     no  → POST planSnapshot, page until plannedThroughSeq >= sealedTipSeq
        ▼
tasks inserted (one per segment, or one per block range)
        │
        ▼
for each task:
    GET getSegment   (whole file, HTTP Range if a previous attempt stopped mid-file)
    or GET getBlock  (one zstd frame per block index)
        │
        ▼
decode .jss / block frame in Python
        │
        ▼
exact filter: collections, dids, kinds, operations, after_seq, before_seq
        │
        ▼
convert each row to the same v2 JSON shape as the live socket
        │
        ▼
Kafka bsky.raw.jetstream.backfill
        │
        ▼
task status=done, last_published_seq saved
```

`planSnapshot` over-selects (it uses bloom filters). A downloaded block can contain rows you did not ask for. The worker drops those after decode. `after_seq` is exclusive. `before_seq` is inclusive.

The first plan response's `sealedTipSeq` is pinned and reused on later pages so the archive tip does not move while the job runs. `planned_through_seq` is saved after each page, so a crash resumes planning instead of starting over.

Segment bytes already received are kept under `data/staging/` as a `.part` file. The next attempt sends `Range: bytes=<already downloaded>-`.

A backfill publishes segments in parallel, so Kafka offset order is not seq order. Readers must sort by `payload.seq`.

When every task is `done`, the job becomes `completed`. Realtime jobs do not complete on their own.

---

## Kafka message

Key: `payload.did` (one DID stays ordered inside a partition).

Headers: `mode` (`realtime` or `backfill`), `kind`, `collection`.

Value:

```json
{
  "schema_version": 1,
  "ingest": {
    "source": "jetstream",
    "mode": "backfill",
    "interface": "network.bsky.jetstream.getBlock",
    "host": "jetstream.us-west.bsky.network",
    "job_id": 2,
    "task_id": 14,
    "segment": "seg_0000000601.jss",
    "segment_checksum": "0a522e319d705949",
    "block_index": 583,
    "ingest_time": "2026-10-27T00:00:00.123456Z"
  },
  "message": {
    "$type": "message",
    "payload": {
      "$type": "network.bsky.jetstream.subscribeEvents#commit",
      "seq": 26412690492,
      "did": "did:plc:…",
      "time": "2026-10-20T02:00:02.000000Z",
      "operation": "create",
      "collection": "app.bsky.feed.post",
      "rkey": "…",
      "record": {}
    }
  }
}
```

`message` is the Jetstream v2 frame. For backfill, the collector rebuilds that frame from the segment row (including `cid` for creates and updates). `ingest` is added by this service: source, interface, job, and the time this process published the event. `payload.time` stays the source time. Delete events have no `record`.

---

## Retries and the byte quota

Jetstream meters **downloaded bytes**, not request count. A typical quota is a 1 GB burst refilling at about 2 MB/s (`headwind-quota-*` response headers).

| Condition                               | Behaviour                                                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Before a download                       | A local byte bucket slows the client so it does not immediately hit 429.                                                              |
| HTTP 429 `byte limit exceeded`          | Sleep `Retry-After`. Write `rate_limit.blocked_until` so every worker on this database pauses. This does not consume a retry attempt. |
| Download cut off                        | Keep the `.part` file and resume with `Range`.                                                                                        |
| HTTP 5xx, timeout, connection reset     | Exponential backoff with jitter, 1 s base, 5 min cap, up to 8 attempts, then the task is `failed`.                                    |
| HTTP 401                                | Job `failed` with `auth_error`. Retrying will not help until `JETSTREAM_API_KEY` is valid.                                            |
| HTTP 404 or checksum changed            | The segment was compacted and replaced. The task fails; create a new job for that seq range.                                          |
| Kafka produce error / message over 8 MB | Payload goes to the DLQ. The task continues.                                                                                          |

`job retry <id>` sets failed tasks back to `pending` and the job back to `running`.

---

## Operating a job

```bash
bluesky-collector job list
bluesky-collector job show 2          # job row + tasks
bluesky-collector job pause 2         # worker stops at the next check
bluesky-collector job resume 2
bluesky-collector job cancel 2
bluesky-collector job retry 2         # failed tasks return to pending
```

`job show` is the place to see `cursor_seq` (realtime), `planned_through_seq` / `sealed_tip_seq` (backfill), `last_error`, and per-task `bytes_downloaded` / `last_published_seq`.

---

## CLI

```text
bluesky-collector db migrate
bluesky-collector job create-backfill \
    --name NAME \
    [--after-seq N] [--before-seq N] \
    [--collections a,b] [--dids did:plc:…] [--kinds commit,sync] \
    [--operations create,update,delete] \
    [--segments seg_0000000601.jss,…] \
    [--host HOST] [--topic TOPIC]
bluesky-collector job create-realtime \
    --name NAME \
    [--cursor N] [--collections a,b] [--dids did:plc:…] \
    [--kinds commit,sync] [--operations create,update,delete] \
    [--zstd | --no-zstd] \
    [--host HOST] [--topic TOPIC]
bluesky-collector job list|show|pause|resume|cancel|retry
bluesky-collector worker run [--types backfill,realtime] [--concurrency N]
bluesky-collector jss <file.jss> [--info] [--limit N] [--collection NSID]
```

`jss` decodes a downloaded segment or a raw `getBlock` frame on disk and prints JSONL. It does not publish to Kafka.

```bash
bluesky-collector jss data/staging/seg_0000000601.jss --limit 5 --collection app.bsky.feed.post
```

---

## Code map

```text
src/bluesky_collector/
  cli.py                  commands above
  config.py               reads ../.env
  jetstream/ws.py         realtime socket + reconnect
  jetstream/http_api.py   planSnapshot, listSegments, getSegment, getBlock
  jetstream/ratelimit.py  byte token bucket
  jetstream/jss.py        .jss / block decoder
  jetstream/convert.py    segment row → v2 JSON message
  jetstream/filters.py    exact did / collection / kind / seq filter
  jobs/scheduler.py       claim, lease, dispatch
  jobs/realtime.py        socket → Kafka, cursor checkpoint
  jobs/backfill.py        plan → tasks → download → Kafka
  jobs/repository.py      PostgreSQL
  kafka/envelope.py       raw message shape
  kafka/producer.py       idempotent producer + DLQ
migrations/001_collector_jobs.sql
```

---

## Oracle check

Run once after changing `jss.py` or `convert.py`, to compare this decoder with the official Go client. Go is not required to run the collector.

```bash
go install github.com/bluesky-social/jetstream/cmd/client@latest

AFTER=25384242213
BEFORE=25384242219
API_KEY=$(grep '^JETSTREAM_API_KEY=' ../.env | cut -d= -f2-)

jetstream-client subscribe \
  --host jetstream.us-west.bsky.network \
  --api-key "$API_KEY" \
  --after-seq "$AFTER" \
  --before-seq "$BEFORE" \
  --backfill-only \
  --print \
  > /tmp/go_out.jsonl
```

Then run the same window as a backfill job and compare `payload.seq` values in `bsky.raw.jetstream.backfill` with `/tmp/go_out.jsonl`.

---

## Tests

From `collector/`, with the venv activated:

```bash
source .venv/bin/activate
python -m pytest tests/ -v
```

---

## Troubleshooting

### Jetstream backfill DNS

Backfill planning may succeed, while the first `getBlock` request fails after a `307 Temporary Redirect` with an error such as:

```text
[Errno 8] nodename nor servname provided, or not known
```

Jetstream serves block data from a CDN host such as `headwind-pop1.b-cdn.net`. Some local or router-provided DNS resolvers return `NXDOMAIN` for this host even though public DNS resolves it. Check the CDN hostname directly:

```bash
nslookup headwind-pop1.b-cdn.net
```

On macOS, configure public DNS servers for Wi-Fi and flush the DNS cache:

```bash
sudo networksetup -setdnsservers Wi-Fi 1.1.1.1 8.8.8.8
sudo dscacheutil -flushcache
sudo killall -HUP mDNSResponder
```

Run `nslookup` again and restart the backfill worker after the hostname resolves. To use router-provided DNS again:

```bash
sudo networksetup -setdnsservers Wi-Fi Empty
```

The Kafka message `Coordinator load in progress` during broker startup is transient and is separate from this CDN DNS failure.
