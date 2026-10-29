# Infrastructure

Local Docker Compose stack for BlueskyPulse: PostgreSQL, Kafka, Kafka UI, and the raw topic backup (Kafka Connect writing to MinIO).

| Service         | Host address                                       | Purpose                                                 |
| --------------- | -------------------------------------------------- | ------------------------------------------------------- |
| `postgres`      | `localhost:5432`                                   | Collector control plane, application config             |
| `kafka`         | host `localhost:9094`, Docker network `kafka:9092` | Raw topics, kept for 1 day                              |
| `kafka-ui`      | http://localhost:8080                              | Browse topics; the **Kafka Connect** tab shows the sink |
| `minio`         | API http://localhost:9000, console http://localhost:9001 | S3-compatible storage for the raw backup          |
| `kafka-connect` | http://localhost:8083                              | Kafka Connect REST API, runs the S3 sink connector      |

One-shot containers run on every `up` and exit: `kafka-init` creates the topics, `minio-init` creates the bucket, and `connect-init` registers the connector.

## Start

From `infra/`:

```bash
docker compose --env-file ../.env up -d
```

`--env-file ../.env` lets the MinIO credentials in the repo-root `.env` reach Compose. Without it, Compose uses the defaults `bluesky` / `bluesky-secret`, which match [`.env.example`](../.env.example).

The first `up` builds the Connect image from [`connect/Dockerfile`](connect/Dockerfile): `cp-kafka-connect:7.7.1` with `confluentinc/kafka-connect-s3:10.5.17`.

MinIO uses `pgsty/minio` and `pgsty/mc`, the community-maintained fork. The official `minio/minio` image can no longer be pulled from Docker Hub.

## Raw topic backup

The connector `raw-backup-s3` ([`connect/raw-backup-s3.json`](connect/raw-backup-s3.json)) copies these topics to the MinIO bucket `bluesky-raw`:

- `bsky.raw.jetstream.live`
- `bsky.raw.jetstream.backfill`
- `bsky.raw.jetstream.dlq`

Each line of an object is the Kafka message value, byte for byte. It is the `raw_jetstream_event` envelope described in [contracts/schemas/raw_jetstream_event.schema.json](../contracts/schemas/raw_jetstream_event.schema.json). The connector does not parse or re-serialize the JSON. The Kafka key (`did`) and headers (`mode`, `kind`, `collection`) are not stored, because the envelope already contains them.

### Object layout

```
s3://bluesky-raw/bronze/<topic>/dt=YYYY-MM-DD/hour=HH/<topic>+<partition>+<start offset>.json.gz
```

Example:

```
s3://bluesky-raw/bronze/bsky.raw.jetstream.live/dt=2026-10-29/hour=16/bsky.raw.jetstream.live+3+0000123456.json.gz
```

- `dt` and `hour` are in UTC and come from the Kafka record timestamp, which the collector sets when it publishes (close to `ingest.ingest_time`). They are not based on `payload.time`.
- The start offset in the file name makes each object traceable to Kafka. If the connector restarts and rewrites a file, it writes the same key, so the backup has no duplicates.
- A file is closed after 200,000 records (`flush.size`) or once record time moves 10 minutes past the file's first record (`rotate.interval.ms`). A partition that stops receiving data keeps its last file open until new data arrives. This is the trade-off for exactly-once output; the alternative setting `rotate.schedule.interval.ms` closes files on wall-clock time but loses that guarantee.

### Read the backup

```bash
# List objects
docker compose exec minio sh -c 'mc alias set l http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc ls -r l/bluesky-raw/bronze/'

# Print the first event of an object
docker compose exec minio sh -c 'mc alias set l http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc cat l/bluesky-raw/bronze/<path>.json.gz' | gunzip | head -1
```

Spark can read the files directly with `spark.read.json("s3a://bluesky-raw/bronze/bsky.raw.jetstream.live/")` and an S3A endpoint of `http://minio:9000` with path-style access. `dt` and `hour` are picked up as partition columns.

### Monitor

```bash
# Connector and task state; all 6 tasks should be RUNNING
curl -s localhost:8083/connectors/raw-backup-s3/status

# Backup lag per partition: LOG-END-OFFSET minus CURRENT-OFFSET
docker compose exec kafka /opt/kafka/bin/kafka-consumer-groups.sh \
  --bootstrap-server localhost:9092 --describe --group connect-raw-backup-s3
```

The committed offset only moves when a file is uploaded, so a lag of up to one open file per partition (up to 10 minutes of data) is normal.

Lag must stay well below Kafka retention (1 day). If the connector stays down longer than that, the messages it has not copied yet are deleted from Kafka and lost from the backup.

If a task is `FAILED`, the status response contains the stack trace. After fixing the cause, restart it:

```bash
curl -s -X POST "localhost:8083/connectors/raw-backup-s3/restart?includeTasks=true&onlyFailed=true"
```

To change the connector config, edit `connect/raw-backup-s3.json` and run `docker compose up connect-init`. The `PUT` it sends is idempotent.

### Restore

Replay one backup object into a topic. This example uses a separate topic, so it does not mix with live data:

```bash
docker compose exec minio sh -c 'mc alias set l http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc cat l/bluesky-raw/bronze/<path>.json.gz' \
  | gunzip \
  | docker compose exec -T kafka /opt/kafka/bin/kafka-console-producer.sh \
      --bootstrap-server localhost:9092 --topic bsky.raw.jetstream.restore \
      --producer-property max.request.size=8388608
```

Each line is one message. The replayed messages have no key, so per-DID ordering across partitions is lost. Processing orders events by `payload.seq` (see the schema), not by Kafka offset.

## Retention

Kafka keeps raw topics for 1 day (`KAFKA_LOG_RETENTION_HOURS=24`, `retention.ms=86400000`). The backup in MinIO is kept until it is deleted explicitly.

`kafka-init` creates topics with `--if-not-exists`, so topics created before a retention change keep their old setting. Apply the current retention once, **after** the connector has caught up (lag close to 0), because lowering retention deletes older segments immediately:

```bash
for t in bsky.raw.jetstream.live bsky.raw.jetstream.backfill bsky.raw.jetstream.dlq; do
  docker compose exec kafka /opt/kafka/bin/kafka-configs.sh --bootstrap-server localhost:9092 \
    --alter --entity-type topics --entity-name "$t" --add-config retention.ms=86400000
done
```

## Capacity estimate

Assumptions from the assignment: `app.bsky.feed.post`, `app.bsky.feed.like` and `app.bsky.feed.repost`, all operations, about 4,505,526 records per hour and 935 bytes per message on average.

| Period | Records     | Raw JSON  | Kafka, RF=1 (local) | Kafka, RF=3 | MinIO, gzip (4-6x) |
| ------ | ----------- | --------- | ------------------- | ----------- | ------------------ |
| 1 hour | 4,505,526   | 4.21 GB   | 4.21 GB             | 12.64 GB    | 0.7-1.1 GB         |
| 1 day  | 108,132,624 | 101.13 GB | 101.13 GB           | 303.40 GB   | 17-25 GB           |
| 3 days | 324,397,872 | 303.40 GB | 303.40 GB           | 910.20 GB   | 51-76 GB           |

- Throughput is about 1,250 messages per second, or 1.2 MB/s. One Connect worker with 6 tasks handles this easily.
- Kafka disk needs the 3-day column for its replication factor, plus headroom. The local broker has RF=1, so it needs about 303 GB. With the old 7-day retention it would need about 708 GB.
- MinIO grows by about 17-25 GB per day with no upper bound. The gzip ratio is an assumption; check the measured value below.
- Each object holds up to 200,000 records: about 187 MB raw, or roughly 30-45 MB compressed.

### Measured

Measured on 2026-10-29 with a short realtime job (post, like and repost, all operations):

| Records | Raw bytes | Gzip bytes | Ratio | Average bytes per message |
| ------- | --------- | ---------- | ----- | ------------------------- |
| TBD     | TBD       | TBD        | TBD   | TBD                       |
