# BlueskyPulse Collector

Collector là service Python lấy sự kiện Bluesky từ Jetstream v2 và ghi dữ liệu
raw vào Kafka. Collector dừng ở Kafka; chuẩn hóa và phân tích dữ liệu do
processing đảm nhiệm.

## Collector làm gì?

Collector có hai chế độ:

| Chế độ   | Nguồn                                             | Topic Kafka                   |
| -------- | ------------------------------------------------- | ----------------------------- |
| Realtime | WebSocket `subscribeEvents`                       | `bsky.raw.jetstream.live`     |
| Backfill | HTTP `planSnapshot`, `getSegment` hoặc `getBlock` | `bsky.raw.jetstream.backfill` |

Hai topic dùng cùng envelope được định nghĩa tại
[`contracts/schemas/raw_jetstream_event.schema.json`](../contracts/schemas/raw_jetstream_event.schema.json).
Message không thể serialize, quá lớn hoặc bị broker từ chối được gửi tới
`bsky.raw.jetstream.dlq`.

Một **job** là một yêu cầu thu thập được lưu trong PostgreSQL. Tạo job chưa
chạy việc thu thập; cần có worker để claim và chạy job.

## Quick start trên máy host

Yêu cầu Python 3.11+, Docker Compose và một Jetstream API key nếu chạy
backfill. Realtime không cần API key.

### 1. Tạo file môi trường

Chạy từ thư mục gốc repository:

```bash
cp .env.example .env
```

Điền `JETSTREAM_API_KEY` vào `.env` nếu cần backfill. Khi worker chạy trên
host, giữ `KAFKA_BOOTSTRAP=localhost:9094` và
`POSTGRES_DSN=postgresql://bluesky:bluesky@localhost:5432/bluesky`.

### 2. Khởi động hạ tầng

```bash
cd infra
docker compose --env-file ../.env up -d postgres kafka kafka-init kafka-ui
```

Các thành phần được khởi động:

| Thành phần   | Địa chỉ từ host                  | Vai trò                         |
| ------------ | -------------------------------- | ------------------------------- |
| PostgreSQL   | `localhost:5432`                 | Job, task, cursor, lease và log |
| Kafka        | `localhost:9094`                 | Raw topics                      |
| Kafka UI     | http://localhost:8080            | Xem topic và message            |
| Jetstream v2 | `jetstream.us-west.bsky.network` | Nguồn dữ liệu                   |

Compose chỉ khởi động hạ tầng. Worker mặc định chạy trên host bằng lệnh CLI ở
các bước dưới đây. Nếu chạy trong container Linux, xem phần
[Chạy bằng profile collector](#chạy-bằng-profile-collector).

### 3. Cài package và migrate database

```bash
cd ../collector
python3.11 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
bluesky-collector db migrate
```

Migration có thể chạy lặp lại; các file đã áp dụng sẽ được bỏ qua.

### 4. Chạy realtime

Mở terminal thứ nhất để tạo job:

```bash
bluesky-collector job create-realtime \
  --name "realtime-main" \
  --collections "app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost" \
  --kinds "commit,sync"
```

Mở terminal thứ hai, activate virtualenv rồi chạy worker:

```bash
cd collector
source .venv/bin/activate
bluesky-collector worker run --types realtime --concurrency 1
```

Worker sẽ kết nối WebSocket, bọc từng event thành envelope và publish vào
`bsky.raw.jetstream.live`.

### 5. Chạy backfill

Backfill tải lịch sử từ Jetstream nên cần API key và nên thử với khoảng `seq`
nhỏ trước:

```bash
bluesky-collector job create-backfill \
  --name "backfill-sample" \
  --after-seq 26412690491 \
  --before-seq 26412690496 \
  --collections "app.bsky.feed.post" \
  --kinds "commit"

bluesky-collector worker run --types backfill --concurrency 1
```

`after_seq` là mốc loại trừ; `before_seq` là mốc bao gồm. Backfill có thể tải
nhiều byte hơn số event cuối cùng được giữ vì Jetstream planner chỉ chọn các
segment có khả năng chứa dữ liệu, sau đó collector mới lọc chính xác.

Một worker có thể nhận cả hai loại job:

```bash
bluesky-collector worker run --types backfill,realtime --concurrency 4
```

## Filter và quy tắc quan trọng

Các filter của job được lưu trong `job.params`, không phải biến môi trường:

| Filter                     | Ý nghĩa                                              |
| -------------------------- | ---------------------------------------------------- |
| `collections`              | NSID collection; chỉ áp dụng cho commit              |
| `dids`                     | Giới hạn theo DID                                    |
| `kinds`                    | `commit`, `identity`, `account`, `sync`              |
| `operations`               | `create`, `update`, `delete`; chỉ áp dụng cho commit |
| `after_seq` / `before_seq` | Khoảng `seq`, chỉ dùng cho backfill                  |
| `cursor`                   | Điểm bắt đầu realtime nếu job chưa có cursor đã lưu  |

Giới hạn của Jetstream là tối đa 100 collection và 10.000 DID. Jetstream
không có operation filter phía server; collector phải tải/decode event rồi mới
bỏ operation không phù hợp. Vì vậy `--operations` không làm giảm bandwidth hay
quota backfill.

> Không bỏ `delete` khỏi job chính của pipeline. Processing cần event delete để
> đảo ngược các bài, like và repost đã bị xóa. Chỉ dùng operation filter cho job thử
> nghiệm hoặc phân tích riêng.

## Theo dõi và điều khiển job

```bash
bluesky-collector job list
bluesky-collector job show 2
bluesky-collector job pause 2
bluesky-collector job resume 2
bluesky-collector job cancel 2
bluesky-collector job retry 2
```

`job show` hiển thị:

- Realtime: `cursor_seq`, `status`, `desired_state`, `last_error`.
- Backfill: `sealed_tip_seq`, `planned_through_seq` và danh sách task.
- Task: `status`, `attempts`, `bytes_downloaded`, `last_published_seq`.

Ý nghĩa trạng thái:

```text
pending -> planning -> running -> completed     (backfill)
pending -> running                              (realtime chạy liên tục)
running -> paused -> running
running -> cancelled
running -> failed -> running                    (retry)
```

`status` là trạng thái worker đã ghi; `desired_state` là yêu cầu pause, resume
hoặc cancel của người vận hành. Hai worker không claim cùng một job hợp lệ vì
PostgreSQL dùng `FOR UPDATE SKIP LOCKED` và lease.

## Realtime hoạt động thế nào?

1. Worker chọn cursor theo thứ tự: `job.cursor_seq`, `params.cursor`, rồi live
   tip nếu chưa có cursor.
2. WebSocket gửi các event phù hợp với `collections`, `dids` và `kinds`.
3. Collector lọc `operations` ở phía client, dựng envelope và gom tối đa 50
   event trước khi flush Kafka.
4. Sau mỗi 100 event đã thấy, collector flush batch rồi lưu `cursor_seq`.
5. Khi reconnect, cursor là inclusive nên event cuối có thể lặp. Downstream
   phải chấp nhận at-least-once và khử trùng theo `payload.seq` phù hợp với
   `ingest.host`.

WebSocket tự reconnect với backoff có jitter từ 250 ms đến 30 giây. Khi nhận
`CursorTooOld`, collector tự tạo một job backfill gap với cùng filter rồi tiếp
tục realtime từ live tip. Phải có worker nhận loại `backfill` để job gap được
chạy.

## Backfill hoạt động thế nào?

1. `planSnapshot` được gọi theo từng trang tới `sealedTipSeq`, hoặc
   `listSegments` nếu job chỉ định `--segments`.
2. Mỗi segment hoặc block range trở thành một task trong PostgreSQL.
3. Worker claim task, tải dữ liệu bằng `getSegment` hoặc `getBlock`, rồi giải mã
   JSS/zstd.
4. Collector lọc chính xác theo collection, DID, kind, operation và seq.
5. Row phù hợp được chuyển thành message Jetstream v2, bọc envelope và publish
   vào topic backfill.
6. Task ghi `last_published_seq` và chuyển `done`; khi hết task, job chuyển
   `completed`.

Backfill dùng byte quota của Jetstream. HTTP client retry lỗi mạng/timeout và
HTTP 5xx với exponential backoff; HTTP 401 làm job fail, HTTP 404 thường là
segment đã bị compact, còn HTTP 429 yêu cầu chờ `Retry-After`.

## Hợp đồng message Kafka

Kafka key là `payload.did`, giúp event cùng DID đi vào cùng partition. Header
gồm `mode`, `kind` và `collection`.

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
      "$type": "network.bsky.jetstream.subscribeEvents#commit",
      "seq": 123,
      "did": "did:plc:...",
      "time": "2026-11-10T00:00:00Z"
    }
  }
}
```

`payload.time` là thời gian nguồn; `ingest.ingest_time` là thời điểm collector
nhận/publish event. Processing nên sắp xếp theo `payload.seq`, không theo Kafka
offset hoặc ingest time.

Producer dùng `enable.idempotence=true`, `acks=all`, retry tối đa 10 lần và giới
hạn message 8 MB. Đây vẫn là at-least-once giữa PostgreSQL và Kafka, không phải
exactly-once toàn hệ thống.

## Cấu hình

Collector đọc `.env` ở thư mục gốc repository ngay cả khi lệnh được chạy từ
`collector/`.

| Biến                   | Mặc định                                              | Dùng cho                             |
| ---------------------- | ----------------------------------------------------- | ------------------------------------ |
| `JETSTREAM_API_KEY`    | rỗng                                                  | API archive của backfill             |
| `JETSTREAM_HOST`       | `jetstream.us-west.bsky.network`                      | Jetstream v2                         |
| `KAFKA_BOOTSTRAP`      | `localhost:9092`                                      | Worker host nên đặt `localhost:9094` |
| `KAFKA_TOPIC_LIVE`     | `bsky.raw.jetstream.live`                             | Topic realtime                       |
| `KAFKA_TOPIC_BACKFILL` | `bsky.raw.jetstream.backfill`                         | Topic backfill                       |
| `KAFKA_TOPIC_DLQ`      | `bsky.raw.jetstream.dlq`                              | Topic lỗi                            |
| `POSTGRES_DSN`         | `postgresql://bluesky:bluesky@localhost:5432/bluesky` | Control plane                        |
| `WORKER_TYPES`         | `backfill,realtime`                                   | Loại job worker nhận                 |
| `WORKER_CONCURRENCY`   | `4`                                                   | Số job chạy đồng thời                |
| `WORKER_LEASE_SECONDS` | `60`                                                  | Thời hạn lease                       |
| `WORKER_POLL_INTERVAL` | `2.0`                                                 | Khoảng poll job, tính bằng giây      |
| `STAGING_DIR`          | `data/staging`                                        | File tạm khi tải segment             |
| `LOG_LEVEL`            | `INFO`                                                | `DEBUG`, `INFO`, `WARNING`, `ERROR`  |

Khi worker chạy trong Compose, dùng `kafka:9092` và DSN tới
`postgres:5432`; khi worker chạy trên host, dùng `localhost:9094` và
`localhost:5432`.

## Troubleshooting

### Worker không kết nối được Kafka

Worker trên host phải dùng `KAFKA_BOOTSTRAP=localhost:9094`. Port `9092` quảng
bá hostname Docker `kafka`, host không phân giải được hostname này.

### Backfill lỗi DNS sau redirect 307

Jetstream có thể chuyển `getBlock` sang CDN. Kiểm tra hostname CDN được ghi
trong log:

```bash
nslookup headwind-pop1.b-cdn.net
```

Trên macOS, có thể thử DNS công cộng rồi flush cache:

```bash
sudo networksetup -setdnsservers Wi-Fi 1.1.1.1 8.8.8.8
sudo dscacheutil -flushcache
sudo killall -HUP mDNSResponder
```

### Job báo `CursorTooOld`

Đây là dấu hiệu job realtime đã nằm ngoài cửa sổ replay khoảng 36 giờ. Bảo đảm
có worker chạy `--types backfill,realtime` hoặc có một worker backfill riêng.

### Job không chạy

Kiểm tra `job show ID`, `desired_state`, loại worker và lease. Worker chỉ claim
job có loại nằm trong `WORKER_TYPES` và `desired_state=running`.

## Chạy bằng profile collector

Compose có profile Linux cho collector. Cách này phù hợp khi muốn worker chạy
trong container và dùng địa chỉ nội bộ Docker:

```bash
docker compose --env-file .env -f infra/docker-compose.yml build collector
docker compose --env-file .env -f infra/docker-compose.yml up -d postgres kafka kafka-init collector
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector db migrate
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector worker run --types realtime --concurrency 1
```

Trong container, Compose đã đặt `KAFKA_BOOTSTRAP=kafka:9092` và
`POSTGRES_DSN=postgresql://bluesky:bluesky@postgres:5432/bluesky`.

## CLI đầy đủ

```text
bluesky-collector db migrate
bluesky-collector job create-realtime --name NAME [filters]
bluesky-collector job create-backfill --name NAME [filters]
bluesky-collector job list
bluesky-collector job show ID
bluesky-collector job pause ID | resume ID | cancel ID | retry ID
bluesky-collector worker run --types backfill,realtime --concurrency N
bluesky-collector jss FILE [--info] [--limit N] [--collection NSID] [--kind KIND] [--did DID]
```

Lệnh `jss` chỉ giải mã file segment hoặc block frame đã tải và in JSONL; lệnh
không publish dữ liệu vào Kafka.

## Code map

```text
src/bluesky_collector/
  cli.py                  CLI và các lệnh điều khiển
  config.py               Đọc .env và cấu hình mặc định
  jetstream/ws.py         WebSocket realtime và reconnect
  jetstream/http_api.py   planSnapshot, listSegments, getSegment, getBlock
  jetstream/ratelimit.py  Byte token bucket
  jetstream/jss.py        Giải mã .jss/block
  jetstream/convert.py    Chuyển row archive thành message v2
  jetstream/filters.py    Exact filter theo DID/collection/kind/seq
  jobs/scheduler.py       Claim, lease, dispatch và heartbeat
  jobs/realtime.py        WebSocket -> Kafka và cursor checkpoint
  jobs/backfill.py        Plan -> task -> download -> Kafka
  jobs/repository.py      PostgreSQL DAO và migration
  kafka/envelope.py       Raw envelope, key và header
  kafka/producer.py       Idempotent producer và DLQ
migrations/001_collector_jobs.sql
```

## Kiểm thử

Từ thư mục `collector/`:

```bash
python3.11 -m pytest tests/ -v
```

Test hiện có bao phủ JSS/filter, validate params, HTTP API, Kafka producer và
scheduler. Nên bổ sung integration test PostgreSQL cho claim/lease, test đầy đủ
`BackfillRunner`, reconnect/`CursorTooOld` và kiểm tra envelope với JSON Schema
khi thay đổi các module tương ứng.
