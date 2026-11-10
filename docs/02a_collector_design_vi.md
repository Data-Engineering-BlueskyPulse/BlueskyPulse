# Tài liệu thiết kế BlueskyPulse Collector

**Phiên bản:** 1.0.0  
**Ngày cập nhật:** 2026-11-10  
**Tác giả:** Nhóm BlueskyPulse  
**Trạng thái:** Mô tả implementation hiện tại của `collector/`

Tài liệu này mô tả cách data collector lấy sự kiện từ Jetstream v2, quản lý job và bàn giao raw event cho Kafka. Phạm vi chỉ gồm collector và control plane của collector. Chuẩn hóa, enrichment, lưu Bronze và dữ liệu phân tích thuộc các tài liệu processing/serving khác.

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Mục tiêu và phạm vi](#a-mục-tiêu-và-phạm-vi)
- [B. Kiến trúc](#b-kiến-trúc)
- [C. Control plane PostgreSQL](#c-control-plane-postgresql)
- [D. Luồng realtime](#d-luồng-realtime)
- [E. Luồng backfill](#e-luồng-backfill)
- [F. Hợp đồng dữ liệu Kafka](#f-hợp-đồng-dữ-liệu-kafka)
- [G. Lỗi, retry và khôi phục](#g-lỗi-retry-và-khôi-phục)
- [H. Cấu hình và vận hành](#h-cấu-hình-và-vận-hành)
- [I. Bảo đảm dữ liệu và giới hạn](#i-bảo-đảm-dữ-liệu-và-giới-hạn)
- [J. Kiểm thử](#j-kiểm-thử)

## Lịch sử thay đổi

| Phiên bản | Ngày       | Nội dung                                                                                                                             |
| --------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1.0.0     | 2026-11-10 | Tạo tài liệu thiết kế theo implementation collector hiện tại; bao gồm realtime, backfill, control plane, Kafka contract và vận hành. |

## A. Mục tiêu và phạm vi

Collector có các trách nhiệm sau:

- Đọc event từ Jetstream v2 qua WebSocket realtime hoặc HTTP archive backfill.
- Áp dụng filter theo collection, DID, kind, operation và khoảng `seq`.
- Đóng gói event thành cùng một envelope raw trước khi publish Kafka.
- Quản lý job, tiến độ, lease, retry và trạng thái pause/resume/cancel trong PostgreSQL.
- Giữ khả năng tiếp tục sau mất kết nối hoặc worker dừng.

Collector không chuẩn hóa dữ liệu, không khử trùng toàn cục và không tính số liệu nghiệp vụ. Downstream phải xử lý dữ liệu theo `payload.seq`, chấp nhận at-least-once delivery và xử lý event lặp.

Các thuật ngữ chính:

| Thuật ngữ | Ý nghĩa                                                                                  |
| --------- | ---------------------------------------------------------------------------------------- |
| Job       | Một yêu cầu thu thập, loại `realtime` hoặc `backfill`, lưu trong bảng `job`.             |
| Task      | Một đơn vị tải lịch sử: một segment hoặc một dải block; chỉ có ở backfill.               |
| Worker    | Tiến trình `bluesky-collector worker run`, nhận job từ PostgreSQL.                       |
| Lease     | Quyền sở hữu job/task có thời hạn, cho phép worker khác nhận lại sau khi worker cũ chết. |
| `seq`     | Số thứ tự của Jetstream, dùng làm cursor và khóa xử lý downstream.                       |
| Envelope  | JSON gồm metadata tiếp nhận `ingest` và message Jetstream gốc trong `message`.           |

## B. Kiến trúc

```mermaid
flowchart TB
    CLI[CLI Typer] --> PG[(PostgreSQL control plane)]
    UI[Backend/UI tương lai] -. ghi cùng bảng .-> PG
    PG --> Scheduler[Scheduler asyncio]
    Scheduler --> RT[RealtimeRunner]
    Scheduler --> BF[BackfillRunner]
    RT --> WS[Jetstream WebSocket]
    BF --> HTTP[Jetstream HTTP archive]
    RT --> Publisher[KafkaPublisher]
    BF --> Publisher
    Publisher --> Live[(bsky.raw.jetstream.live)]
    Publisher --> Backfill[(bsky.raw.jetstream.backfill)]
    Publisher --> DLQ[(bsky.raw.jetstream.dlq)]
```

Một worker dùng một event loop `asyncio`, một connection pool PostgreSQL và một `KafkaPublisher`. Scheduler poll job mỗi khoảng 2 giây, giới hạn số job đồng thời bằng `WORKER_CONCURRENCY`. Heartbeat chạy mỗi 15 giây để cập nhật worker và gia hạn lease job.

| Thành phần                          | Trách nhiệm                                                             |
| ----------------------------------- | ----------------------------------------------------------------------- |
| `cli.py`                            | Migrate database, tạo/điều khiển job, chạy worker và inspect JSS.       |
| `jobs/repository.py`                | DAO bất đồng bộ cho job, task, worker, log, rate limit và migration.    |
| `jobs/scheduler.py`                 | Claim job, giới hạn concurrency, heartbeat và dispatch runner.          |
| `jobs/realtime.py`                  | WebSocket, lọc operation, batch publish và checkpoint cursor.           |
| `jobs/backfill.py`                  | Plan archive, claim task, tải/giải mã/lọc và publish lịch sử.           |
| `jetstream/ws.py`                   | Kết nối lại WebSocket, cursor, `ConsumerTooSlow`, `CursorTooOld`.       |
| `jetstream/http_api.py`             | `planSnapshot`, `listSegments`, `getSegment`, `getBlock` và retry HTTP. |
| `jetstream/jss.py` / `convert.py`   | Giải mã JSS và chuyển row archive thành message v2.                     |
| `kafka/envelope.py` / `producer.py` | Envelope, key/header Kafka, idempotent producer và DLQ.                 |

## C. Control plane PostgreSQL

Migration `collector/migrations/001_collector_jobs.sql` tạo các bảng:

| Bảng         | Nội dung                                                                           |
| ------------ | ---------------------------------------------------------------------------------- |
| `job`        | Tên, loại, `params`, trạng thái, cursor, tiến độ planning, thống kê, lỗi và lease. |
| `task`       | Segment/block, checksum, khoảng `seq`, trạng thái, retry, byte đã tải và seq cuối. |
| `job_log`    | Audit append-only cho lỗi, rate limit và thay đổi trạng thái.                      |
| `rate_limit` | Trạng thái quota theo host và API key, gồm `blocked_until`.                        |
| `worker`     | Heartbeat và capability của từng worker.                                           |
| `_migration` | Các migration đã chạy.                                                             |

`status` phản ánh việc worker đã làm; `desired_state` là lệnh của người vận hành. Job được claim bằng `SELECT ... FOR UPDATE SKIP LOCKED`, chỉ khi `desired_state='running'` và lease đã hết hạn hoặc chưa có. Lease job mặc định 60 giây.

Vòng đời logic:

```text
pending -> planning -> running -> completed     (backfill)
pending -> running                              (realtime chạy liên tục)
running -> paused -> running
running -> cancelled
running -> failed -> running                    (retry)
```

Realtime không tự hoàn thành. Backfill hoàn thành khi runner không còn task có thể claim; task lỗi vẫn cần được quan sát qua `task.last_error` và job log.

Các filter được kiểm tra tập trung trong `jobs/params.py`: kind hợp lệ là `commit`, `identity`, `account`, `sync`; operation là `create`, `update`, `delete`; tối đa 100 collection và 10.000 DID; `after_seq` phải nhỏ hơn `before_seq`. `collections` và `operations` chỉ áp dụng cho commit.

## D. Luồng realtime

```mermaid
sequenceDiagram
    participant J as Jetstream WebSocket
    participant W as RealtimeRunner
    participant K as Kafka live
    participant P as PostgreSQL
    W->>J: subscribeEvents(filters, cursor)
    loop Mỗi frame
        J-->>W: message JSON
        W->>W: lọc operations, dựng envelope
        W->>K: publish batch tối đa 50 và flush
        W->>P: mỗi 100 event đã thấy, lưu cursor_seq
    end
```

Cursor khi khởi động được chọn theo thứ tự: `job.cursor_seq`, `params.cursor`, rồi không truyền cursor để nhận từ live tip. Cursor Jetstream là inclusive; kết nối lại có thể lặp event cuối.

Runner đếm cả event publish và event bị loại bởi operation filter. Trước khi lưu cursor, runner flush batch đang chờ; vì vậy cursor không vượt qua event chưa được Kafka xác nhận. Khi pause/cancel hoặc kết thúc, runner flush lần cuối và lưu cursor.

WebSocket dùng subprotocol `xrpc.v1.json`, ping/timeout 20 giây, frame tối đa 32 MB. Backoff reconnect có jitter từ 250 ms đến 30 giây và reset sau khi có kết nối thành công.

| Tín hiệu                | Hành vi                                                                         |
| ----------------------- | ------------------------------------------------------------------------------- |
| Disconnect/lỗi mạng     | Kết nối lại với cursor cuối client đã thấy.                                     |
| `ConsumerTooSlow`       | Kết nối lại theo cursor.                                                        |
| `CursorTooOld`          | Ghi log, tạo job backfill gap với cùng filter và tiếp tục realtime từ live tip. |
| Frame JSON không hợp lệ | Bỏ qua và ghi log debug.                                                        |

Gap backfill dùng `after_seq` độc quyền và topic backfill. Cần có worker nhận `backfill` để job tự sinh được xử lý.

## E. Luồng backfill

```mermaid
sequenceDiagram
    participant W as BackfillRunner
    participant A as Jetstream archive
    participant P as PostgreSQL
    participant K as Kafka backfill
    W->>A: planSnapshot, phân trang tới sealedTipSeq
    A-->>W: segment candidates + plannedThroughSeq
    W->>P: insert task idempotent
    loop Mỗi task
        W->>P: claim task
        W->>A: getSegment hoặc getBlock
        A-->>W: JSS/zstd bytes
        W->>W: decode, exact filter, convert v2
        W->>K: publish và flush
        W->>P: task done + last_published_seq
    end
    W->>P: job completed khi hết task
```

Mặc định runner gọi `planSnapshot`; planner có thể over-select do dùng bloom filter và block summary nên collector luôn lọc chính xác sau giải mã. `after_seq` là exclusive, `before_seq` là inclusive. Nếu `params.segments` được chỉ định, runner gọi `listSegments`, bỏ qua `planSnapshot` và tạo task cho các segment đó.

Task `segment` tải cả file, hỗ trợ HTTP Range và flush khoảng 500 envelope. Task `blocks` tải từng block, giải mã và flush sau mỗi block. Envelope backfill ghi thêm `task_id`, segment, checksum và block index để truy vết. Sau khi publish, task ghi `last_published_seq` và chuyển `done`.

Backfill cần `JETSTREAM_API_KEY`. HTTP client tự retry lỗi mạng/timeout và HTTP 5xx với exponential backoff có jitter, theo dõi quota byte bằng `ByteTokenBucket`, xử lý 401 thành lỗi xác thực, 404 thành segment không còn tồn tại và 429 thành rate limit.

## F. Hợp đồng dữ liệu Kafka

Hai topic chính dùng chung schema `contracts/schemas/raw_jetstream_event.schema.json`:

- `bsky.raw.jetstream.live`: event từ `subscribeEvents`.
- `bsky.raw.jetstream.backfill`: event từ `getSegment` hoặc `getBlock`.
- `bsky.raw.jetstream.dlq`: envelope không thể serialize, quá lớn hoặc bị broker từ chối, kèm trường `error`.

Cấu trúc rút gọn:

```json
{
  "schema_version": 1,
  "ingest": {
    "source": "jetstream",
    "mode": "realtime",
    "interface": "network.bsky.jetstream.subscribeEvents",
    "host": "jetstream.us-west.bsky.network",
    "ingest_time": "2026-11-10T00:00:00.000000Z",
    "job_id": 1
  },
  "message": {
    "$type": "message",
    "payload": {
      "$type": "...#commit",
      "seq": 123,
      "did": "did:plc:...",
      "time": "2026-11-10T00:00:00Z"
    }
  }
}
```

Kafka key là `payload.did`, giúp event cùng DID đi vào cùng partition. Header gồm `mode`, `kind` và `collection`. Producer cấu hình `enable.idempotence=true`, `acks=all`, retry 10 lần và giới hạn message 8 MB. `flush` phải nhận delivery error hoặc timeout thì runner mới coi batch thất bại.

`ingest_time` là thời điểm collector nhận/publish event, không thay thế `payload.time` hoặc `payload.witnessedAt`. Downstream phải sắp xếp theo `payload.seq`, không theo Kafka offset hay `ingest_time`.

## G. Lỗi, retry và khôi phục

- Lỗi xác thực Jetstream làm backfill chuyển `failed`; sửa API key rồi dùng `job retry`.
- Lỗi 5xx/mạng được retry ở HTTP client; lỗi task sau đó có thể vào `retry_wait` và thử lại tối đa `max_attempts`.
- Segment bị compact hoặc không tồn tại được ghi lỗi task; không thể khôi phục dữ liệu từ nguồn đó.
- Kafka lỗi delivery làm runner lỗi; batch chưa checkpoint sẽ được phát lại khi job chạy lại.
- Worker chết làm lease job hết hạn; worker khác có thể nhận job. Realtime dùng cursor; backfill dùng task chưa hoàn tất.
- `pause` và `cancel` là yêu cầu bất đồng bộ. Realtime kiểm tra khoảng 30 giây một lần khi có event; backfill kiểm tra giữa các task.

Collector cung cấp at-least-once, không cung cấp exactly-once xuyên PostgreSQL và Kafka. Downstream phải deduplicate theo `host` + `payload.seq` hoặc định danh record phù hợp; event từ live và gap backfill có thể chồng nhau.

## H. Cấu hình và vận hành

| Biến                   | Mặc định                                              | Ý nghĩa                                                   |
| ---------------------- | ----------------------------------------------------- | --------------------------------------------------------- |
| `JETSTREAM_API_KEY`    | rỗng                                                  | Bearer token cho backfill.                                |
| `JETSTREAM_HOST`       | `jetstream.us-west.bsky.network`                      | Host Jetstream v2.                                        |
| `KAFKA_BOOTSTRAP`      | `localhost:9092`                                      | Khi worker chạy trên host Compose, dùng `localhost:9094`. |
| `KAFKA_TOPIC_LIVE`     | `bsky.raw.jetstream.live`                             | Topic realtime.                                           |
| `KAFKA_TOPIC_BACKFILL` | `bsky.raw.jetstream.backfill`                         | Topic lịch sử.                                            |
| `KAFKA_TOPIC_DLQ`      | `bsky.raw.jetstream.dlq`                              | Topic lỗi.                                                |
| `POSTGRES_DSN`         | `postgresql://bluesky:bluesky@localhost:5432/bluesky` | Control plane.                                            |
| `WORKER_TYPES`         | `backfill,realtime`                                   | Loại job worker nhận.                                     |
| `WORKER_CONCURRENCY`   | `4`                                                   | Số job đồng thời.                                         |
| `WORKER_LEASE_SECONDS` | `60`                                                  | Thời hạn lease.                                           |
| `WORKER_POLL_INTERVAL` | `2.0`                                                 | Khoảng poll job, tính bằng giây.                          |
| `STAGING_DIR`          | `data/staging`                                        | File tạm khi tải segment.                                 |
| `LOG_LEVEL`            | `INFO`                                                | Mức log.                                                  |

Các lệnh chính:

```text
bluesky-collector db migrate
bluesky-collector job create-realtime --name NAME [filters]
bluesky-collector job create-backfill --name NAME [filters]
bluesky-collector job list | show ID | pause ID | resume ID | cancel ID | retry ID
bluesky-collector worker run --types backfill,realtime --concurrency 4
bluesky-collector jss FILE [--info] [--limit N]
```

Kafka và PostgreSQL chạy trong Compose; worker chạy trên host. Backfill có thể gặp lỗi DNS ở hostname CDN sau redirect, dù `planSnapshot` thành công; cần kiểm tra DNS của máy chạy worker.

## I. Bảo đảm dữ liệu và giới hạn

### I.1. Bảo đảm

- Cùng một DID được dùng làm Kafka key để giữ thứ tự trong partition.
- Checkpoint realtime chỉ ghi sau khi flush Kafka.
- Backfill task có checksum, khoảng seq và metadata segment để truy vết.
- PostgreSQL claim dùng `SKIP LOCKED`, tránh hai worker cùng nhận một job/task đang hợp lệ.
- Envelope live và backfill giữ message v2 tương thích để downstream dùng chung parser.

### I.2. Giới hạn hiện tại

- Delivery là at-least-once; reconnect, retry và gap-fill có thể tạo bản ghi trùng.
- `operations` được lọc ở client, nên không giảm bandwidth hoặc quota backfill.
- Job backfill xử lý task tuần tự; concurrency nằm ở cấp job/worker.
- Task đang `running` chưa được claim lại tự động chỉ bằng việc lease task hết hạn; cần giám sát và xử lý vận hành.
- Lỗi giải mã block/segment hiện được log; cần nâng cấp thành trạng thái lỗi có thể quan sát đầy đủ trước khi coi pipeline chịu lỗi hoàn toàn.
- Collector không kiểm tra overlap giữa các job; người vận hành phải tránh tạo các job có phạm vi trùng không cần thiết.

## J. Kiểm thử

Chạy từ thư mục `collector/`:

```bash
python3.11 -m pytest tests/ -v
```

| Nhóm test                | Phạm vi                                                         |
| ------------------------ | --------------------------------------------------------------- |
| `test_jss.py`            | Giải mã JSS/block, chuyển row thành message v2 và exact filter. |
| `test_params.py`         | Kiểm tra filter và giới hạn job params.                         |
| `test_http_api.py`       | Endpoint archive, lỗi 401/404/429/5xx và retry.                 |
| `test_kafka_producer.py` | Cấu hình idempotent, flush, delivery error và DLQ.              |
| `test_scheduler.py`      | Claim/dispatch, pause và operation filter/cursor.               |
| `test_kafka_producer.py` | Kích thước message, serialize, delivery error và route lỗi.     |

Các khoảng trống cần bổ sung: integration test PostgreSQL cho claim/lease, test đầy đủ `BackfillRunner` nhiều trang, test reconnect/`CursorTooOld`, kiểm tra envelope với JSON Schema và đối chiếu một khoảng `seq` nhỏ với Jetstream client chính thức.
