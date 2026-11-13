# Tài Liệu Thiết Kế BlueskyPulse — Data Collector

**Phiên bản:** 1.0.4

**Ngày cập nhật:** 2026-11-13

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Mô tả implementation hiện tại của `collector/` (đối chiếu commit `6ab176a`) kèm các hạn chế đã biết ở [mục K](#k-hạn-chế-đã-biết-và-đề-xuất-cải-tiến).

Tài liệu [02 — Thu thập và tiếp nhận dữ liệu](02_ingestion_vi.md) trả lời câu hỏi **lấy dữ liệu gì và vì sao**. Tài liệu này trả lời câu hỏi **collector lấy và bàn giao dữ liệu đó như thế nào**: các thành phần, control plane trên PostgreSQL, hai luồng realtime và backfill, hợp đồng dữ liệu ghi vào Kafka, cách xử lý lỗi, cách vận hành và các hạn chế đã biết.

Lệnh chạy từng bước nằm trong [collector/README.md](../collector/README.md); hạ tầng Docker Compose (các profile `init`, `tools`, `pipeline`) nằm trong [infra/README.md](../infra/README.md). Collector dừng ở Kafka; hệ thống **không** dùng MinIO hay Kafka Connect, lớp raw Bronze do processing ghi (xem [F.6](#f6-bàn-giao-cho-processing)). Khi README và mã nguồn mô tả khác nhau, tài liệu này theo **mã nguồn** và ghi lại điểm khác biệt ở [mục K](#k-hạn-chế-đã-biết-và-đề-xuất-cải-tiến).

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Mục tiêu, phạm vi và thuật ngữ](#a-mục-tiêu-phạm-vi-và-thuật-ngữ)
- [B. Kiến trúc tổng thể](#b-kiến-trúc-tổng-thể)
- [C. Control plane trên PostgreSQL](#c-control-plane-trên-postgresql)
- [D. Luồng realtime](#d-luồng-realtime)
- [E. Luồng backfill](#e-luồng-backfill)
- [F. Hợp đồng dữ liệu đầu ra trên Kafka](#f-hợp-đồng-dữ-liệu-đầu-ra-trên-kafka)
- [G. Xử lý lỗi, retry và quota](#g-xử-lý-lỗi-retry-và-quota)
- [H. Bảo đảm dữ liệu: trùng lặp, thứ tự, mất mát](#h-bảo-đảm-dữ-liệu-trùng-lặp-thứ-tự-mất-mát)
- [I. Cấu hình và vận hành](#i-cấu-hình-và-vận-hành)
- [J. Kiểm thử](#j-kiểm-thử)
- [K. Hạn chế đã biết và đề xuất cải tiến](#k-hạn-chế-đã-biết-và-đề-xuất-cải-tiến)
- [L. Hướng phát triển](#l-hướng-phát-triển)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.0.0 | 2026-10-30 | Nhóm BlueskyPulse | Tổng hợp thiết kế collector từ mã nguồn: kiến trúc, control plane, realtime, backfill, hợp đồng Kafka, lỗi/retry, vận hành, kiểm thử và danh sách hạn chế. |
| 1.0.1 | 2026-10-30 | Nhóm BlueskyPulse | Sắp lại sơ đồ thành phần theo chiều đọc từ trên xuống: hai nhánh realtime và backfill song song, hội tụ tại Kafka. |
| 1.0.2 | 2026-11-10 | Nhóm BlueskyPulse | Đồng bộ với mã tại `2c9eafe`: service Compose profile `collector`, staging `.part` (một phần), làm rõ poll job so với `LISTEN/NOTIFY` chưa triển khai. |
| 1.0.3 | 2026-11-12 | Nhóm BlueskyPulse | Đồng bộ với mã tại `6ab176a`: bỏ MinIO/Kafka Connect (Bronze do processing ghi Parquet), retention Kafka 7 ngày, service `collector` (profile `tools`) và `collector-worker` (profile `pipeline`), realtime flush theo thời gian 1 giây và kiểm tra `desired_state` không phụ thuộc sự kiện, xử lý SIGTERM, backend đọc bảng `job`, L4 đã có ở processing, test mới, sửa link hỏng. |
| 1.0.4 | 2026-11-13 | Nhóm BlueskyPulse | Backend Spring Boot ghi control plane collector (`/api/v1/collector/jobs`, `CollectorJobParamsValidator`); dashboard trang Pipeline status có bảng **Data collection jobs** (tạo realtime, pause/resume/cancel/retry). Collector vẫn không có HTTP API riêng. Bổ sung [I.6](#i6-điều-khiển-qua-backend-và-dashboard); cập nhật A.2, B.1, C.4, L.2. |

## A. Mục tiêu, phạm vi và thuật ngữ

### A.1. Mục tiêu

1. Thu thập sự kiện từ **Jetstream v2** theo bộ lọc của từng job (`collections`, `dids`, `kinds`, `operations`, khoảng `seq`) ở hai chế độ:
   - **Realtime:** nghe WebSocket `subscribeEvents` liên tục.
   - **Backfill:** tải dữ liệu lịch sử từ kho segment đã niêm phong (sealed) qua HTTP.
2. Ghi mọi sự kiện vào Kafka dưới **cùng một envelope** (`raw_jetstream_event`), kèm metadata tiếp nhận để truy vết nguồn gốc từng message.
3. Chạy bền: tạm dừng và tiếp tục được, khôi phục sau khi worker chết nhờ cursor và lease lưu trong PostgreSQL.
4. Tôn trọng giới hạn của Jetstream: quota byte khi tải lịch sử, số collection/DID tối đa trong bộ lọc.
5. Điều khiển hoàn toàn qua các bảng PostgreSQL; CLI, backend API và dashboard dùng chung control plane (xem [I.6](#i6-điều-khiển-qua-backend-và-dashboard)).

### A.2. Ngoài phạm vi

| Hạng mục | Nơi xử lý |
|---|---|
| Chuẩn hóa, khử trùng, liên kết bài–tương tác | Spark, xem [03](03_processing_vi.md). |
| Tổng hợp số liệu nghiệp vụ | ClickHouse, xem [04](04_serving_vi.md). |
| Lưu raw (Bronze) | Processing (Spark) đọc topic live và ghi Parquet cục bộ dưới `processing/data/bronze/jetstream/`, xem [F.6](#f6-bàn-giao-cho-processing) và [03](03_processing_vi.md). Không dùng MinIO hay Kafka Connect. |
| Bổ sung metadata bài đích qua AppView (luồng L4) | Processing gọi AppView `app.bsky.feed.getPosts` (tối đa 25 URI một request), cache metadata bài trong Hazelcast và ghi tương tác đã bổ sung vào topic `bsky.enriched.interactions`. Collector không tham gia. Thiết kế nghiệp vụ ở [02 mục B.3](02_ingestion_vi.md#b3-l4--bổ-sung-bài-đích-trước-khi-nạp-tương-tác). |
| HTTP API trên tiến trình collector | **Không có.** Worker và CLI vẫn là runtime duy nhất của module `collector/`. |
| Điều khiển job qua ứng dụng | **Backend** ghi trực tiếp bảng `job` (cùng schema với CLI) qua `GET/POST /api/v1/collector/jobs/*` và `CollectorJobParamsValidator` (luật tương đương `validate_params` trong Python). **Dashboard** trang Pipeline status (`/status`) liệt kê job và cho phép tạo **realtime** cùng pause/resume/cancel/retry khi có quyền `workspace.update`; xem job cần `analytics.read`. Stage **Collector** trên `GET /api/v1/pipeline/status` vẫn chỉ **đọc** job realtime đang “đáng quan tâm” (lease), không thay thế bảng đầy đủ trên UI. Tạo **backfill** qua API có sẵn; form backfill trên dashboard chưa có. Chi tiết [I.6](#i6-điều-khiển-qua-backend-và-dashboard). CLI và SQL thủ công vẫn hợp lệ. |

### A.3. Thuật ngữ

| Thuật ngữ | Ý nghĩa trong collector |
|---|---|
| **Job** | Một yêu cầu thu thập, là một dòng trong bảng `job`. Có hai loại `realtime` và `backfill`. Tạo job không tự khởi động việc thu thập. |
| **Task** | Một đơn vị công việc của job backfill: cả một segment, hoặc một dải block trong segment. Job realtime không có task. |
| **Worker** | Một tiến trình `bluesky-collector worker run`. Worker tự nhận (claim) job trong PostgreSQL rồi chạy. |
| **Runner** | Đối tượng chạy một job cụ thể trong worker: `RealtimeRunner` hoặc `BackfillRunner`. |
| **Lease** | Quyền sở hữu job/task có thời hạn (`lease_owner`, `lease_expires_at`). Hết hạn mà không được gia hạn thì worker khác được nhận. |
| **`seq`** | Số thứ tự tăng dần Jetstream gán cho mỗi sự kiện. Dùng làm cursor và làm khóa khử trùng ở downstream. |
| **Cursor** | Vị trí `seq` để đọc tiếp. Realtime lưu ở `job.cursor_seq`. |
| **Segment (`.jss`)** | File lưu trữ của Jetstream chứa nhiều block. Segment đã sealed có checksum và không đổi nữa (trừ khi bị compaction). |
| **Block** | Một frame zstd trong segment, chứa nhiều sự kiện theo layout dạng cột. |
| **Sealed tip** | `seq` lớn nhất trong các segment đã sealed tại thời điểm lập kế hoạch backfill. |
| **Envelope** | Message JSON collector ghi vào Kafka, gồm `ingest` (metadata tiếp nhận) và `message` (frame Jetstream v2). |
| **DLQ** | Dead-letter queue, topic `bsky.raw.jetstream.dlq`, nhận message không ghi được vào topic chính. |
| **`status` / `desired_state`** | `status` là việc worker đã làm gần nhất; `desired_state` là điều người vận hành yêu cầu. |

## B. Kiến trúc tổng thể

### B.1. Sơ đồ thành phần

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph Control["Điều khiển"]
        direction LR
        CLI["CLI<br/>create · pause · retry"]
        UI["Dashboard + backend<br/>collector jobs API"]
    end
    subgraph Plane["Control plane"]
        PG[("PostgreSQL<br/>job · task · job_log<br/>rate_limit · worker")]
    end
    subgraph Worker["Worker"]
        direction TB
        SCH["Scheduler<br/>claim · lease · heartbeat"]
        subgraph Live["Realtime"]
            direction TB
            RT["RealtimeRunner"] --> WS["WebSocket<br/>subscribeEvents"]
        end
        subgraph Hist["Backfill"]
            direction TB
            BF["BackfillRunner"] --> HTTP["HTTP archive<br/>planSnapshot · listSegments<br/>getSegment · getBlock<br/>redirect sang CDN"]
        end
        PUB["KafkaPublisher<br/>idempotent + DLQ"]
        SCH --> RT
        SCH --> BF
        WS --> PUB
        HTTP --> PUB
    end
    subgraph Out["Bàn giao"]
        direction TB
        KAFKA[("Kafka<br/>live · backfill · dlq")] -->|chỉ topic live| PROC["Processing Spark<br/>stream"] --> BRONZE[("Bronze Parquet<br/>processing/data/bronze")]
    end
    CLI --> PG
    UI --> PG
    PG --> SCH
    PUB --> KAFKA
    classDef actor fill:#F3E8FF,stroke:#595959,color:#222222
    classDef iface fill:#FBE7C1,stroke:#595959,color:#222222
    classDef internal fill:#D8F8F1,stroke:#595959,color:#222222
    classDef store fill:#DCEBFC,stroke:#595959,color:#222222
    class CLI,UI iface
    class SCH,RT,BF,PUB internal
    class WS,HTTP actor
    class PG,KAFKA,PROC,BRONZE store
    style Control fill:#FBE7C1,stroke:#595959,color:#222222
    style Plane fill:#DCEBFC,stroke:#595959,color:#222222
    style Worker fill:#D8F8F1,stroke:#595959,color:#222222
    style Live fill:#FFFFFF,stroke:#595959,color:#222222
    style Hist fill:#FFFFFF,stroke:#595959,color:#222222
    style Out fill:#DCEBFC,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

Đọc từ trên xuống. CLI hoặc UI chỉ ghi job vào PostgreSQL. Scheduler trong worker nhận job và chạy một trong hai nhánh đặt cạnh nhau: realtime đọc WebSocket, backfill đọc HTTP archive (Jetstream chuyển tiếp sang CDN). Hai nhánh hội tụ ở KafkaPublisher rồi ghi vào Kafka. Collector dừng ở Kafka: processing đọc topic `bsky.raw.jetstream.live` độc lập và tự lưu Bronze; hiện chưa có thành phần nào đọc topic `backfill` và `dlq`. Backend và dashboard **không** gọi HTTP vào container collector; mọi thay đổi job đều là SQL lên PostgreSQL, worker poll như CLI.

### B.2. Mô hình xử lý trong một worker

- Mỗi worker là **một event loop `asyncio`** duy nhất. Mọi I/O mạng và database đều bất đồng bộ.
- `Scheduler` cứ `worker_poll_interval` giây (mặc định 2 giây) lại thử claim job mới cho các slot còn trống. Mỗi job được claim chạy trong một `asyncio.Task` riêng. Hiện chỉ **poll** PostgreSQL; hằng `_NOTIFY_CHANNEL` trong `scheduler.py` dành cho `LISTEN/NOTIFY` sau này và **chưa** được nối vào vòng lặp (pause/cancel vẫn phụ thuộc runner kiểm tra `desired_state` định kỳ).
- Số job chạy đồng thời bị giới hạn bởi một `asyncio.Semaphore(WORKER_CONCURRENCY)`.
- Một task nền gửi heartbeat mỗi 15 giây: cập nhật `worker.heartbeat_at` và gia hạn lease của mọi job đang chạy.
- Toàn bộ worker dùng chung **một** `KafkaPublisher` (một `confluent_kafka.Producer` chạy trong một thread executor) và **một** connection pool PostgreSQL (1–10 kết nối).
- Một job backfill xử lý các task của nó **tuần tự**. Song song chỉ xảy ra giữa các job khác nhau, hoặc giữa các worker khác nhau.
- `worker run` đăng ký handler SIGTERM (tín hiệu Docker gửi khi `stop`) để hủy task chính, giống Ctrl+C. Scheduler khi đó dừng heartbeat, hủy mọi runner, chờ chúng dọn dẹp rồi đóng producer và connection pool (hành vi của từng runner ở D.7 và G.2).

### B.3. Bản đồ mã nguồn

| Module | Trách nhiệm |
|---|---|
| `cli.py` | Lệnh Typer: `db migrate`, `job *`, `worker run`, `jss`. Kiểm tra tham số trước khi ghi job; `worker run` chuyển SIGTERM thành hủy task để worker dọn dẹp như khi Ctrl+C. |
| `config.py` | `Settings` (pydantic-settings) đọc file `.env` ở gốc repo, kể cả khi chạy từ `collector/`. |
| `logging_setup.py` | structlog: hiển thị dạng console khi chạy trong terminal, dạng JSON khi không có TTY. |
| `jobs/params.py` | `validate_params`: luật kiểm tra `job.params`, dùng cho CLI; backend lặp lại logic trong `CollectorJobParamsValidator`. |
| `jobs/repository.py` | `JobRepository`: toàn bộ truy vấn SQL (job, task, rate_limit, worker, job_log) và chạy migration. |
| `jobs/scheduler.py` | `Scheduler`: claim job (poll), giới hạn concurrency, heartbeat, tạo runner theo `job_type`; `LISTEN/NOTIFY` chưa triển khai. |
| `jobs/realtime.py` | `RealtimeRunner`: WebSocket → lọc operation → envelope → Kafka theo batch (đủ 50 hoặc mỗi 1 giây), lưu cursor. |
| `jobs/backfill.py` | `BackfillRunner`: lập kế hoạch → tạo task → tải → giải mã → lọc → Kafka. |
| `jetstream/ws.py` | `JetstreamWsClient`: kết nối WebSocket, tự kết nối lại, xử lý frame lỗi. |
| `jetstream/http_api.py` | `JetstreamHttpClient`: bốn endpoint archive, phân loại lỗi HTTP, retry 5xx/mạng. |
| `jetstream/ratelimit.py` | `ByteTokenBucket`: token bucket tính theo byte. |
| `jetstream/jss.py` | Bộ giải mã thuần Python cho file `.jss`, frame block zstd và DAG-CBOR; tính CID. |
| `jetstream/convert.py` | Chuyển một dòng segment thành message dạng v2 giống hệt frame WebSocket. |
| `jetstream/filters.py` | `EventFilter`: lọc chính xác từng dòng sau giải mã; lọc operation cho realtime. |
| `kafka/envelope.py` | Dựng envelope, key và header Kafka. |
| `kafka/producer.py` | `KafkaPublisher`: producer idempotent, flush có kiểm tra lỗi, chuyển message lỗi vào DLQ. |
| `migrations/001_collector_jobs.sql` | Schema control plane. |

Thư viện chính: `websockets`, `httpx`, `confluent-kafka`, `psycopg` 3 (kèm pool), `zstandard`, `pydantic-settings`, `typer`, `structlog`. Yêu cầu Python ≥ 3.11.

### B.4. Triển khai cục bộ

Mọi service nằm trong `infra/docker-compose.yml`. Bảng chỉ liệt kê phần collector dùng; ClickHouse, Hazelcast và các service `processing*` trong cùng file phục vụ processing.

| Thành phần | Service, profile | Địa chỉ worker dùng |
|---|---|---|
| PostgreSQL 16 | `postgres`, mặc định | Host: `localhost:5432`; container: `postgres:5432`. Database `bluesky`. |
| Kafka 3.8 (KRaft, một broker) | `kafka`, mặc định | Host: `localhost:9094` (listener `EXTERNAL`); container: `kafka:9092`. |
| Tạo topic | `kafka-init`, profile `init`, chạy một lần | — |
| Kafka UI | `kafka-ui`, profile `tools` | http://localhost:8080 |
| Collector shell | `collector`, profile `tools` | `kafka:9092`, `postgres:5432`. Lệnh `sleep infinity`; chạy CLI qua `exec collector bluesky-collector …` hoặc `run --rm --no-deps collector bluesky-collector …`. |
| Collector worker nền | `collector-worker`, profile `pipeline` | `kafka:9092`, `postgres:5432`. Tự chạy `worker run --types realtime --concurrency 1`, `restart: unless-stopped`. |
| Worker trên host | Virtualenv trong `collector/` | `localhost:9094`, `localhost:5432` |

Hai service collector dùng chung image `blueskypulse-collector:local` build từ `collector/Dockerfile` (Python 3.11). Dockerfile có `ENTRYPOINT ["bluesky-collector"]` và `CMD ["worker", "run"]`, nhưng Compose ghi đè `entrypoint: []` nên lệnh phải ghi đầy đủ `bluesky-collector …`. Service chạy với `init: true` và `stop_grace_period: 45s`: `docker compose stop` gửi SIGTERM rồi chờ tối đa 45 giây trước khi SIGKILL. Mount: `collector/src` → `/app/src`, `collector/migrations` → `/app/migrations` (chỉ đọc), `collector/data` → `/app/data`; vì `WORKDIR` là `/app`, `STAGING_DIR` mặc định trở thành `/app/data/staging`. `infra/up.sh --with-pipeline` khởi động hạ tầng, profile `tools`, rồi lần lượt processing stream, sink và `collector-worker`.

`collector-worker` chỉ nhận job `realtime`. Job backfill (kể cả gap-fill do `CursorTooOld` sinh ra) cần một worker khác có `--types backfill`. Compose chỉ truyền `KAFKA_BOOTSTRAP`, `POSTGRES_DSN` và `JETSTREAM_HOST` vào container, còn `.env` không được mount hay copy vào image, nên container không có `JETSTREAM_API_KEY` và backfill chạy trong container sẽ thất bại với `auth_error` (xem K mục 29). Hiện nên chạy worker backfill trên host.

Kafka có hai listener: `kafka:9092` cho container và `localhost:9094` cho tiến trình trên host. Worker trên host phải dùng `9094`; nếu dùng `localhost:9092`, broker trả về địa chỉ `kafka:9092` mà host không phân giải được. Giá trị mặc định trong `config.py` là `localhost:9092`, vì vậy `.env` trên host phải đặt `KAFKA_BOOTSTRAP=localhost:9094` (`.env.example` đã đặt sẵn). Hai service collector trong Compose tự đặt `KAFKA_BOOTSTRAP=kafka:9092` và `POSTGRES_DSN` trỏ `postgres:5432`, không đọc giá trị host trong `.env`.

## C. Control plane trên PostgreSQL

### C.1. Nguyên tắc

- **PostgreSQL là hàng đợi.** Không có broker điều khiển riêng, không có HTTP API. Tạo, dừng, tiếp tục hay chạy lại job đều là thao tác `INSERT`/`UPDATE` trên bảng.
- **Tách ý định và thực tế.** Người vận hành chỉ ghi `desired_state`; chỉ worker ghi `status`. Worker kiểm tra `desired_state` định kỳ rồi tự dừng.
- **Claim nguyên tử.** `SELECT … FOR UPDATE SKIP LOCKED` cộng lease bảo đảm hai worker không cùng chạy một job.
- **Migration idempotent.** `db migrate` chạy các file `migrations/*.sql` theo tên, ghi file đã chạy vào `_migration` và bỏ qua file đã có.

### C.2. Các bảng

**`job`** — một dòng cho mỗi yêu cầu thu thập.

| Cột | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | `BIGSERIAL` | Khóa chính, cũng là thứ tự ưu tiên claim (nhỏ trước). |
| `name` | `TEXT` | Tên dễ đọc. Job gap-fill tự sinh có tên `gap-fill-job-<id>-seq-<seq>`. |
| `job_type` | `TEXT` | `backfill` hoặc `realtime`. |
| `params` | `JSONB` | Bộ lọc và đích ghi, xem C.3. |
| `status` | `TEXT` | `pending`, `planning`, `running`, `paused`, `completed`, `failed`, `cancelled`. |
| `desired_state` | `TEXT` | `running`, `paused`, `cancelled`. Mặc định `running`. |
| `sealed_tip_seq` | `BIGINT` | Backfill: sealed tip được ghim ở trang kế hoạch đầu tiên. |
| `planned_through_seq` | `BIGINT` | Backfill: đã lập kế hoạch tới `seq` nào. |
| `cursor_seq` | `BIGINT` | Realtime: `seq` cuối cùng đã **thấy** và đã flush trước đó. |
| `stats` | `JSONB` | Dự kiến chứa bộ đếm; hiện chưa được ghi. |
| `last_error` | `TEXT` | Lỗi gần nhất làm job dừng. |
| `attempts`, `max_attempts` | `INT` | `max_attempts` (mặc định 8) là số lần thử tối đa của **mỗi task**. `attempts` của job hiện chưa được tăng. |
| `lease_owner`, `lease_expires_at` | | Worker đang giữ job và hạn lease. |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | `updated_at` do trigger `set_updated_at` cập nhật. |

**`task`** — một dòng cho mỗi đơn vị tải của job backfill.

| Cột | Ý nghĩa |
|---|---|
| `job_id` | Job sở hữu; xóa job thì xóa task (`ON DELETE CASCADE`). |
| `segment_name`, `segment_index`, `checksum` | Định danh segment. `checksum` là xxh3 16 ký tự hex lấy từ kế hoạch. |
| `mode` | `segment` (tải cả file) hoặc `blocks` (tải từng block). |
| `block_first`, `block_last` | Dải block cần tải khi `mode = 'blocks'`; `NULL` khi `mode = 'segment'`. |
| `min_seq`, `max_seq` | Biên `seq` của segment, lấy từ kế hoạch. |
| `status` | `pending`, `running`, `retry_wait`, `done`, `failed`. |
| `attempts`, `next_attempt_at`, `last_error` | Tăng `attempts` mỗi lần claim; `next_attempt_at` là lúc được thử lại khi `retry_wait`. |
| `lease_owner`, `lease_expires_at` | Lease của task. |
| `bytes_downloaded` | Số byte đã tải, dự kiến dùng cho header `Range`. |
| `last_published_seq` | `seq` cuối đã publish; khi chạy lại sẽ bỏ qua các dòng có `seq` nhỏ hơn hoặc bằng. |

Ràng buộc `UNIQUE (job_id, segment_name, block_first)` dùng để `INSERT … ON CONFLICT DO NOTHING` khi lập kế hoạch lại.

**Các bảng còn lại**

| Bảng | Nội dung |
|---|---|
| `job_log` | Nhật ký chỉ ghi thêm: `job_id`, `task_id`, `event_type`, `detail` (JSONB), `logged_at`. Hiện ghi hai loại sự kiện: `cursor_too_old` và `error` (lỗi xác thực). |
| `rate_limit` | Mỗi cặp (`host`, `api_key_hash`) một dòng; `blocked_until` là mốc không được gọi host trước đó. `api_key_hash` là 16 ký tự đầu của SHA-256 API key, không lưu key gốc. |
| `worker` | `id` = `hostname:pid`, `capabilities` (loại job nhận), `heartbeat_at`, `started_at`. |
| `_migration` | Tên file migration đã chạy và thời điểm chạy. |

### C.3. Tham số job (`job.params`)

| Khóa | Loại job | Kiểu | Ý nghĩa |
|---|---|---|---|
| `host` | Cả hai | string | Host Jetstream v2, không có scheme. Mặc định `JETSTREAM_HOST`. |
| `topic` | Cả hai | string | Topic Kafka đích. Mặc định `KAFKA_TOPIC_LIVE` hoặc `KAFKA_TOPIC_BACKFILL`. |
| `collections` | Cả hai | string[] | NSID chính xác, hoặc wildcard dạng `app.bsky.feed.*`. Realtime gửi nguyên giá trị cho server; backfill còn tự lọc lại phía client. Chỉ áp dụng cho commit. |
| `dids` | Cả hai | string[] | Lọc theo DID; áp dụng cho mọi loại sự kiện. |
| `kinds` | Cả hai | string[] | `commit`, `identity`, `account`, `sync`. CLI mặc định `commit,sync`. Rỗng nghĩa là mọi loại. |
| `operations` | Cả hai | string[] | `create`, `update`, `delete`. Chỉ áp dụng cho commit; lọc phía client. Rỗng nghĩa là cả ba. |
| `cursor` | Realtime | int | Cursor ban đầu khi job chưa có `cursor_seq`. |
| `zstd` | Realtime | bool | Được lưu nhưng chưa có tác dụng (xem K). |
| `after_seq` | Backfill | int | Biên dưới, **không bao gồm**. |
| `before_seq` | Backfill | int | Biên trên, **bao gồm**. Bỏ trống thì tới sealed tip. |
| `segments` | Backfill | string[] | Danh sách segment chỉ định; bỏ qua `planSnapshot`. |

### C.4. Luật kiểm tra tham số

`validate_params` từ chối job nếu:

- `kinds` hoặc `operations` có giá trị ngoài danh sách hợp lệ.
- Có `operations` hoặc `collections` nhưng `kinds` không rỗng và không chứa `commit` (hai bộ lọc này chỉ tác động lên commit, đặt vào job không nhận commit là cấu hình vô nghĩa).
- Quá 100 collection hoặc quá 10.000 DID (giới hạn của Jetstream).
- `after_seq >= before_seq`.

Luật này chạy ở CLI trước khi `INSERT`. Bản thân bảng `job` không có ràng buộc tương ứng; backend gọi `CollectorJobParamsValidator` trước mọi `INSERT` qua API. Ghi SQL thủ công vẫn phải tự tuân thủ cùng luật.

### C.5. Vòng đời job

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
stateDiagram-v2
    [*] --> pending: job create-realtime / create-backfill
    pending --> running: worker claim
    running --> planning: backfill ghi trang kế hoạch đầu tiên
    planning --> running: lập kế hoạch xong
    running --> completed: backfill hết task chưa xong
    running --> paused: desired_state = paused
    paused --> running: desired_state = running, worker claim lại
    running --> cancelled: desired_state = cancelled, hoặc worker dừng giữa backfill
    running --> failed: HTTP 401 hoặc lỗi không xử lý được
    failed --> running: job retry
    cancelled --> running: job retry
    completed --> [*]
```

</div>

Điểm cần lưu ý khi đọc sơ đồ:

- Realtime không bao giờ tự `completed`; nó chạy tới khi bị pause, cancel, hoặc lỗi.
- Backfill chuyển `completed` khi không còn task ở trạng thái khác `done` và `failed`. Task `failed` **không** làm job `failed`; job vẫn `completed` (xem K).
- `job resume` chỉ đặt `desired_state = running`. Job ở `paused` sẽ được claim lại. Job ở `cancelled` hoặc `failed` không được claim lại; phải dùng `job retry`.
- `job cancel` lên một job `pending` chưa từng được claim chỉ đổi `desired_state`; `status` vẫn là `pending` vì không worker nào chạy nó.

### C.6. Vòng đời task

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
stateDiagram-v2
    [*] --> pending: lập kế hoạch
    pending --> running: claim_task, attempts + 1
    running --> done: publish xong
    running --> retry_wait: 429, lỗi mạng/5xx sau retry nội bộ, lỗi khác
    retry_wait --> running: next_attempt_at <= now()
    running --> failed: 404, hoặc attempts >= max_attempts
    failed --> pending: job retry
    done --> [*]
```

</div>

`retry_wait` chỉ được dùng khi `attempts < max_attempts`; nếu đã chạm ngưỡng, lỗi đưa task thẳng về `failed`. Vì `attempts` tăng ở mỗi lần claim, mọi loại lỗi (kể cả 429) đều tiêu một lượt thử.

### C.7. Claim, lease và heartbeat

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(218,244,239) Worker
        participant Scheduler as Scheduler
        participant Runner as Runner
    end
    box rgb(192,229,232) Control plane
        participant Postgres as PostgreSQL
    end
    loop Mỗi 2 giây, khi còn slot trống
        Scheduler->>Postgres: SELECT job ... FOR UPDATE SKIP LOCKED
        Postgres-->>Scheduler: Job cũ nhất đủ điều kiện
        Scheduler->>Postgres: UPDATE lease_owner, lease_expires_at = now() + 60s
        Scheduler->>Runner: Tạo asyncio.Task chạy runner
    end
    loop Mỗi 15 giây
        Scheduler->>Postgres: UPDATE worker.heartbeat_at
        Scheduler->>Postgres: Gia hạn lease mọi job đang chạy
    end
    Runner->>Postgres: Đọc desired_state định kỳ
    alt desired_state = paused hoặc cancelled
        Runner->>Postgres: Ghi status, cursor_seq
        Runner-->>Scheduler: Kết thúc
    end
```

</div>

Điều kiện để một job được claim:

```sql
SELECT * FROM job
WHERE status IN ('pending', 'planning', 'running', 'paused')
  AND desired_state = 'running'
  AND job_type = ANY(:worker_types)
  AND (lease_owner IS NULL OR lease_expires_at < now())
ORDER BY id
LIMIT 1
FOR UPDATE SKIP LOCKED;
```

Khi claim, `pending` và `paused` được đổi thành `running`; `planning` và `running` giữ nguyên. Nếu worker chết, heartbeat dừng, lease hết hạn sau tối đa `WORKER_LEASE_SECONDS` (mặc định 60 giây) và worker khác nhận lại job. Job realtime tiếp tục từ `cursor_seq`; job backfill tiếp tục với các task chưa xong.

Task cũng có lease riêng khi claim, nhưng lease task **không** được gia hạn trong lúc tải và task ở `running` không được claim lại kể cả khi lease hết hạn (xem K).

## D. Luồng realtime

### D.1. Tổng quan

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Nguồn
        participant Jetstream as Jetstream subscribeEvents
    end
    box rgb(218,244,239) Worker
        participant WsClient as JetstreamWsClient
        participant Runner as RealtimeRunner
    end
    box rgb(192,229,232) Đích
        participant Kafka as Kafka live
        participant Postgres as PostgreSQL
    end
    Runner->>WsClient: Mở kết nối với bộ lọc và cursor
    WsClient->>Jetstream: wss://host/xrpc/...subscribeEvents?collections&dids&kinds&cursor
    loop Mỗi vòng, chờ frame tối đa 1 giây
        opt Có frame
            Jetstream-->>WsClient: Frame JSON
            WsClient-->>Runner: Message dict hoặc CursorTooOldEvent
            Runner->>Runner: Lọc operation, dựng envelope
            opt Đủ 50 envelope
                Runner->>Kafka: Produce batch + flush, chờ ack
            end
            opt Đã thấy 100 sự kiện từ checkpoint trước
                Runner->>Kafka: Flush batch còn lại
                Runner->>Postgres: UPDATE job.cursor_seq = seq cuối đã thấy
            end
        end
        opt Đã qua 1 giây từ lần flush theo thời gian trước
            Runner->>Kafka: Flush batch còn lại
            Runner->>Postgres: UPDATE job.cursor_seq nếu có sự kiện mới
        end
        opt Đã qua 30 giây
            Runner->>Postgres: Đọc desired_state, gia hạn lease
        end
    end
```

</div>

Runner không dùng `async for` trực tiếp trên WebSocket. Mỗi vòng nó chờ lệnh nhận frame đang treo với timeout `FLUSH_INTERVAL` (1 giây); hết giờ mà chưa có frame thì vẫn chạy các bước theo thời gian. Lệnh nhận frame được giữ nguyên qua các vòng chứ không bị hủy, vì hủy sẽ đóng async generator của `JetstreamWsClient` và làm rớt kết nối.

### D.2. Kết nối WebSocket

- URL: `wss://<host>/xrpc/network.bsky.jetstream.subscribeEvents`. Mỗi giá trị lọc là một tham số query lặp lại, ví dụ `?collections=app.bsky.feed.post&collections=app.bsky.feed.like&kinds=commit&kinds=sync&cursor=123`.
- Subprotocol `xrpc.v1.json`; ping mỗi 20 giây, timeout ping 20 giây; frame tối đa 32 MB.
- WebSocket không cần `JETSTREAM_API_KEY`.
- Lọc `collections`, `dids`, `kinds` do server thực hiện. Jetstream không có bộ lọc operation, nên `operations` được lọc ở client bằng `message_matches_operations`: sự kiện không phải commit luôn đi qua; commit chỉ đi qua khi `payload.operation` nằm trong danh sách.

### D.3. Cursor

**Cursor ban đầu** khi runner khởi động:

1. `job.cursor_seq` nếu job đã từng checkpoint.
2. Nếu không có, dùng `params.cursor` người vận hành truyền lúc tạo job.
3. Nếu cũng không có, không gửi cursor: Jetstream phát từ điểm mới nhất (live tip).

**Cursor khi kết nối lại trong cùng tiến trình:** client tự nhớ `seq` lớn nhất đã nhận và dùng nó làm cursor. Cursor của Jetstream là **bao gồm**, nên sự kiện cuối cùng trước khi rớt kết nối có thể được nhận lại.

**Checkpoint:** cứ mỗi 100 sự kiện **đã thấy** (gồm cả sự kiện bị lọc bỏ vì operation), hoặc ở mỗi lần flush theo thời gian (khoảng 1 giây) nếu đã thấy sự kiện mới từ lần ghi trước, runner flush batch đang chờ rồi mới ghi `job.cursor_seq`. Thứ tự flush trước, ghi cursor sau bảo đảm cursor không bao giờ vượt qua một sự kiện chưa được Kafka xác nhận. Lưu `seq` đã thấy thay vì `seq` đã publish giúp job lọc bỏ phần lớn sự kiện vẫn tiến cursor đúng.

### D.4. Batch và flush

- Envelope được gom vào batch trong bộ nhớ. Batch được gửi bằng `publish_batch_and_flush` (produce từng message rồi `flush` và chờ broker ack) khi đủ 50 envelope, hoặc khi đã qua khoảng 1 giây (`FLUSH_INTERVAL`) kể từ lần flush theo thời gian trước, kể cả khi không có frame mới. Nhờ vậy nguồn ít sự kiện (ví dụ job lọc theo vài DID) không bị giữ trong RAM tới khi đủ 50 sự kiện.
- `flush` ném `KafkaDeliveryError` nếu còn message trong hàng đợi sau 30 giây hoặc có callback báo lỗi. Lỗi này làm runner dừng và job chuyển `failed`; cursor chưa vượt qua batch lỗi nên chạy lại không mất dữ liệu.
- Khi runner kết thúc (pause, cancel, tắt worker), khối `finally` dừng client WebSocket, hủy lệnh nhận frame đang chờ, đóng iterator, rồi flush phần còn lại và ghi cursor lần cuối.

### D.5. Frame lỗi và kết nối lại

| Tín hiệu | Hành vi |
|---|---|
| Rớt kết nối, lỗi mạng, lỗi WebSocket | Chờ một khoảng ngẫu nhiên trong `[0, backoff]` rồi kết nối lại với cursor là `seq` cuối đã nhận. `backoff` bắt đầu 0,25 giây, nhân đôi mỗi lần, tối đa 30 giây, và về lại 0,25 giây sau mỗi lần kết nối thành công. |
| Frame lỗi `ConsumerTooSlow` | Đóng và kết nối lại từ `seq` cuối. |
| Frame lỗi `CursorTooOld` | Phát `CursorTooOldEvent`, bỏ cursor và kết nối lại từ live tip (xem D.6). |
| Frame lỗi khác | Ghi log và kết nối lại. |
| Frame không parse được JSON | Bỏ qua frame, ghi log mức debug. |

### D.6. `CursorTooOld` và job gap-fill

WebSocket chỉ phát lại được trong cửa sổ khoảng 36 giờ. Nếu cursor cũ hơn, runner:

1. Ghi `job_log` loại `cursor_too_old`.
2. Tạo một job **backfill** mới tên `gap-fill-job-<id>-seq-<cursor>` với `after_seq = cursor`, cùng `collections`, `dids`, `kinds`, `operations`, `host` và topic `KAFKA_TOPIC_BACKFILL`. Job này không có `before_seq`, nên chạy tới sealed tip.
3. Tiếp tục realtime từ live tip.

Phải có một worker nhận loại `backfill` thì khoảng trống mới được lấp. Dữ liệu nằm giữa sealed tip và live tip tại thời điểm đó có thể không thuộc segment sealed nào; cần kiểm chứng xem có hở dữ liệu ở đoạn này không (xem K).

### D.7. Pause, cancel và tắt worker

- Runner đọc `desired_state` mỗi 30 giây. Vì vòng lặp thức dậy ít nhất mỗi 1 giây kể cả khi không có frame, việc kiểm tra này không còn phụ thuộc sự kiện đến.
- Khi thấy `paused` hoặc `cancelled`: flush batch, ghi `status` và `cursor_seq`, đóng socket, kết thúc.
- Khi worker nhận SIGINT (Ctrl+C) hoặc SIGTERM (`docker compose stop`, xem B.2): runner nuốt `CancelledError`, flush, ghi cursor rồi kết thúc bình thường. Job giữ `status = running` và lease **không** được giải phóng; worker khác (hoặc chính `collector-worker` sau khi khởi động lại) chỉ nhận tiếp từ cursor sau khi lease hết hạn, tối đa `WORKER_LEASE_SECONDS` (xem K mục 28).
- Nếu tiến trình bị kill cưỡng bức (SIGKILL sau 45 giây, máy sập), batch trong RAM chưa tới Kafka. Cursor chưa vượt qua các sự kiện đó, nên lần chạy sau đọc lại từ `cursor_seq` nếu vẫn còn trong cửa sổ phát lại của Jetstream.

### D.8. Ngữ nghĩa giao nhận

Realtime là **at-least-once**. Sự kiện có thể lặp khi: kết nối lại với cursor bao gồm; worker chết sau khi flush nhưng trước khi ghi cursor (các sự kiện từ checkpoint trước: tối đa khoảng 100 sự kiện hoặc khoảng 1 giây dữ liệu, tùy điều kiện nào đến trước); hoặc producer gửi lại. Downstream phải khử trùng (xem H).

Frame WebSocket được parse thành dict rồi serialize lại bằng `json.dumps(ensure_ascii=False)`. Nội dung và thứ tự khóa được giữ, nhưng chuỗi byte có thể khác frame gốc (khoảng trắng, cách escape).

## E. Luồng backfill

### E.1. Tổng quan

Lịch sử không được phát lại qua WebSocket. Jetstream lập kế hoạch xem những segment nào **có thể** chứa dữ liệu khớp bộ lọc, rồi client tải các file đó qua HTTP và tự lọc chính xác.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(218,244,239) Worker
        participant Runner as BackfillRunner
    end
    box rgb(192,229,232) Jetstream
        participant Api as HTTP archive
        participant Cdn as CDN
    end
    box rgb(192,229,232) Đích
        participant Postgres as PostgreSQL
        participant Kafka as Kafka backfill
    end
    alt params.segments có giá trị
        Runner->>Api: GET listSegments (phân trang)
        Api-->>Runner: Metadata các segment được chỉ định
    else Mặc định
        loop Tới khi plannedThroughSeq >= sealedTipSeq
            Runner->>Api: POST planSnapshot
            Api-->>Runner: segments, plannedThroughSeq, sealedTipSeq
            Runner->>Postgres: INSERT task, UPDATE planned_through_seq
        end
    end
    loop Mỗi task, tuần tự
        Runner->>Postgres: Đọc desired_state, claim task
        Runner->>Api: GET getSegment hoặc getBlock
        Api-->>Cdn: 307 redirect
        Cdn-->>Runner: Byte segment hoặc frame block
        Runner->>Runner: Giải mã, lọc chính xác, dựng message v2
        Runner->>Kafka: Produce + flush
        Runner->>Postgres: task done, last_published_seq
    end
    Runner->>Postgres: job completed khi hết task chưa xong
```

</div>

Mọi request HTTP gửi header `Authorization: Bearer <JETSTREAM_API_KEY>` và tự đi theo redirect sang CDN.

### E.2. Lập kế hoạch

**Mặc định — `planSnapshot`:**

- Body gồm các khóa có giá trị trong `collections`, `dids`, `kinds`, `afterSeq`, `beforeSeq`.
- Response chứa danh sách `segments`, `plannedThroughSeq` và `sealedTipSeq`. Một lần gọi có thể chưa phủ hết khoảng yêu cầu; runner gọi tiếp với `afterSeq = plannedThroughSeq` cho tới khi `plannedThroughSeq >= sealedTipSeq`.
- `sealedTipSeq` của trang đầu được ghim vào `job.sealed_tip_seq` và dùng làm điều kiện dừng cho mọi trang sau, để mốc kết thúc không trôi theo các segment mới được seal trong lúc job chạy.
- Sau mỗi trang, `planned_through_seq` được lưu. Nếu tiến trình chết trước khi có task nào, lần chạy sau tiếp tục lập kế hoạch từ mốc đó.
- `planSnapshot` dùng bloom filter nên **chọn thừa**: block được chọn có thể chứa dữ liệu ngoài bộ lọc. Lọc chính xác ở E.7 là bắt buộc.

**Chỉ định segment — `params.segments`:** runner phân trang `listSegments` (1.000 segment một trang) để lấy metadata (`index`, `checksum`, `minSeq`, `maxSeq`) của các tên được chỉ định, tạo một task `segment` cho mỗi tên tìm thấy và ghi log `explicit_segment_not_found` cho tên không tìm thấy.

**Khi nào lập kế hoạch:** runner chỉ lập kế hoạch khi job chưa có task nào ở trạng thái chưa xong. Job đã có task `pending` thì đi thẳng vào xử lý task.

### E.3. Hai loại task

| `mode` | Khi nào planner chọn | Cách tải | Một task tương ứng |
|---|---|---|---|
| `segment` | Phần lớn segment có thể khớp | `GET getSegment?name=<seg>` dạng stream | Cả một file `.jss` |
| `blocks` | Chỉ vài block trong segment có thể khớp | `GET getBlock?segment=<seg>&blockIndex=<i>` cho từng block | Một dải `[first, last]`; một segment có thể sinh nhiều task |

Planner của Jetstream quyết định `mode`; collector làm theo response.

### E.4. Tải dữ liệu

- **Segment:** stream theo chunk, gom toàn bộ file trong bộ nhớ, cứ khoảng 10 MB lại ghi `task.bytes_downloaded`. `BackfillRunner` dùng đường dẫn `STAGING_DIR/<seg>.<task_id>.part`: nếu file đã tồn tại thì nạp vào bộ đệm và đồng bộ offset với `Range: bytes=<offset>-`. Trong lúc stream, chunk **chỉ** append vào RAM; tham số `staging_path` của `get_segment_stream` có trong chữ ký nhưng **chưa** ghi từng chunk ra đĩa — resume đầy đủ vẫn phụ thuộc file `.part` thực sự tồn tại (xem K mục 2).
- **Block:** mỗi block là một response nhỏ chứa đúng một frame zstd, không có tiền tố độ dài.
- Mỗi chunk/response nhận được trừ vào `ByteTokenBucket`; tham số bucket được cập nhật từ header `headwind-quota-burst-bytes` và `headwind-quota-refill-bytes`.

### E.5. Định dạng `.jss` và block

Bộ giải mã viết bằng Python thuần, đối chiếu với mã Go chính thức (`segment/block.go`, `segment/header.go`, `segment/event.go`). Mọi số nguyên là little-endian.

**Header segment (256 byte):**

| Offset | Trường | Ghi chú |
|---|---|---|
| 0–3 | `magic` | Phải là `jss0`. |
| 4–11 | `checksum` (uint64) | xxh3; `0` nghĩa là segment đang mở (chưa sealed). |
| 12–13 | `version` (uint16) | Chỉ hỗ trợ `1`. |
| 14–25 | `block_count`, `event_count`, `unique_did_count` | uint32 mỗi trường. |
| 26–41 | `min_seq`, `max_seq` | uint64. |
| 42–57 | `min_witnessed_at`, `max_witnessed_at` | int64, micro giây Unix. |
| 58–97 | `footer_offset` và bốn offset chỉ mục | Footer chứa bloom filter, chỉ mục collection và chỉ mục block. |
| 98–255 | Dự phòng | Toàn số 0. |

Sau header là chuỗi `[độ dài 8 byte][frame zstd]` lặp lại tới `footer_offset` (segment sealed) hoặc tới hết file. Collector không đọc footer.

**Thân block sau khi giải nén zstd (layout dạng cột):**

| Phần | Kích thước | Nội dung |
|---|---|---|
| `n` | 4 byte | Số sự kiện trong block. |
| `seq[]` | n × 8 | uint64. |
| `witnessed_at[]` | n × 8 | int64 micro giây: lúc Jetstream thấy sự kiện. |
| `indexed_at[]` | n × 8 | int64 micro giây; `0` nghĩa là dùng `witnessed_at`. |
| `kind[]` | n × 1 | Mã loại sự kiện, xem E.6. |
| `collection_len[]`, `did_len[]`, `rkey_len[]`, `rev_len[]`, `payload_len[]` | n × (1, 2, 1, 1, 4) | Độ dài của từng trường biến đổi. |
| Các blob | Tổng độ dài | Collection, DID, rkey, rev, payload DAG-CBOR nối liền theo thứ tự trên. |

Block có byte thừa ở cuối hoặc bị cắt cụt được coi là lỗi giải mã.

### E.6. Ánh xạ loại sự kiện

| Mã | Tên trong segment | `kinds` dùng để lọc | `operation` khi ghi ra |
|---|---|---|---|
| 1 | create | `commit` | `create` |
| 2 | update | `commit` | `update` |
| 3 | delete | `commit` | `delete` |
| 4 | identity | `identity` | — |
| 5 | account | `account` | — |
| 6 | sync | `sync` | — |
| 7 | create_resync | `commit` | `create` (giống hệt create trên WebSocket) |

### E.7. Lọc chính xác

`EventFilter.matches` áp dụng theo thứ tự sau, sai một điều kiện là loại:

| Điều kiện | Phạm vi áp dụng | Ngữ nghĩa |
|---|---|---|
| `after_seq` | Mọi sự kiện | Loại `seq <= after_seq` (biên dưới không bao gồm). |
| `before_seq` | Mọi sự kiện | Loại `seq > before_seq` (biên trên bao gồm). `0` hoặc trống là không giới hạn. |
| `dids` | Mọi sự kiện | DID phải nằm trong tập. |
| `kinds` | Mọi sự kiện | Loại wire (`commit`/`identity`/`account`/`sync`) phải nằm trong tập. |
| `collections` | Chỉ commit | Khớp chính xác, hoặc khớp tiền tố khi giá trị kết thúc bằng `.*`. |
| `operations` | Chỉ commit | `create` cũng khớp `create_resync`. |

Ngoài ra, khi tiếp tục một task, các dòng có `seq <= task.last_published_seq` bị bỏ qua trước khi lọc.

### E.8. Dựng lại message dạng v2

`row_to_v2_message` tạo message có cùng hình dạng với frame WebSocket, để downstream đọc hai topic bằng cùng một parser.

| Field trong `payload` | Cách tạo |
|---|---|
| `$type` | `network.bsky.jetstream.subscribeEvents#commit`, `#identity`, `#account`, `#sync`; mã lạ thành `#unknown` kèm `kindInt`. |
| `seq`, `did` | Lấy từ cột tương ứng. |
| `time` | `indexed_at` nếu khác 0, ngược lại `witnessed_at`; định dạng RFC 3339 có micro giây, hậu tố `Z`. |
| `witnessedAt` | `witnessed_at`, cùng định dạng. |
| `operation`, `collection`, `rkey` | Chỉ có ở commit. |
| `rev` | Commit không phải delete. |
| `cid` | Commit có payload: CIDv1 dag-cbor sha2-256 tính từ byte payload, mã hóa base32 thường, tiền tố `b`. |
| `record` | Commit có payload: DAG-CBOR giải mã thành JSON. |
| `identity` | `did`, và `handle`, `time` nếu có. |
| `account` | `did`, `active` (mặc định `true`), `status`, `time` nếu có. |
| `sync` | `did` cộng toàn bộ map giải mã từ payload. |

Quy ước chuyển DAG-CBOR sang JSON theo chuẩn AT Protocol: byte string thành `{"$bytes": "<base64>"}`, CID (tag 42) thành `{"$link": "<cid>"}`. Payload không giải mã được thì `record` là `{"$cbor_decode_error": "<thông báo>"}` và message vẫn được publish.

### E.9. Publish và điểm tiếp tục

- Task `segment`: gom envelope, cứ 500 envelope publish và flush một lần, phần còn lại publish ở cuối.
- Task `blocks`: publish và flush sau mỗi block.
- Envelope backfill ghi thêm `task_id`, `segment`, `segment_checksum`, `block_index` và `interface` là `getSegment` hoặc `getBlock` tùy `mode`.
- Kết thúc task: `status = done`, ghi `last_published_seq`. Giá trị này chỉ được lưu khi task xong, nên task chết giữa chừng sẽ publish lại từ đầu ở lần thử sau.
- Pause/cancel được kiểm tra **giữa các task**; task đang chạy luôn chạy hết.

## F. Hợp đồng dữ liệu đầu ra trên Kafka

### F.1. Topic

| Topic | Nguồn ghi | Consumer hiện tại | Partition | Replication | Retention | Kích thước message tối đa |
|---|---|---|---|---|---|---|
| `bsky.raw.jetstream.live` | Job realtime | Processing `stream` (Spark) | 6 | 1 (local) | 7 ngày | 8 MB |
| `bsky.raw.jetstream.backfill` | Job backfill, kể cả gap-fill | Chưa có | 6 | 1 | 7 ngày | 8 MB |
| `bsky.raw.jetstream.dlq` | Cả hai, khi không ghi được topic chính | Chưa có | 6 | 1 | 7 ngày | 8 MB |

Topic được tạo bởi service `kafka-init` (profile `init`) với `--if-not-exists`, `retention.ms=604800000` và `max.message.bytes=8388608`; broker cũng đặt `KAFKA_LOG_RETENTION_HOURS=168`. Cùng service này tạo topic `bsky.enriched.interactions` của processing, collector không dùng topic đó. Mỗi job có thể ghi vào topic khác qua `params.topic`, nhưng `kafka-init` chỉ tạo ba tên raw cố định ở trên, và job realtime muốn vào processing phải ghi đúng topic mà `KAFKA_TOPIC_LIVE` của processing đang đọc.

### F.2. Key, header và value

- **Key:** `payload.did` dạng UTF-8. Mọi sự kiện của một DID vào cùng partition, nên thứ tự theo DID được giữ trong một topic.
- **Header:** `mode` (`realtime`/`backfill`), `kind` (suy từ hậu tố `$type`), `collection` (chuỗi rỗng nếu không phải commit).
- **Value:** envelope JSON UTF-8, theo schema [`contracts/schemas/raw_jetstream_event.schema.json`](../contracts/schemas/raw_jetstream_event.schema.json).
- **Timestamp Kafka:** thời điểm producer gửi (CreateTime). Processing lưu nguyên giá trị này vào cột `kafka_timestamp` của Bronze.

Cấu hình producer: `enable.idempotence=true`, `acks=all`, `retries=10`, `max.in.flight.requests.per.connection=5`, `linger.ms=5`, `batch.size=512 KB`, `message.max.bytes=8 MB`.

### F.3. Envelope

```json
{
  "schema_version": 1,
  "ingest": {
    "source": "jetstream",
    "mode": "backfill",
    "interface": "network.bsky.jetstream.getBlock",
    "host": "jetstream.us-west.bsky.network",
    "ingest_time": "2026-10-27T00:00:00.123456Z",
    "job_id": 2,
    "task_id": 14,
    "segment": "seg_0000000601.jss",
    "segment_checksum": "0a522e319d705949",
    "block_index": 583
  },
  "message": {
    "$type": "message",
    "payload": {
      "$type": "network.bsky.jetstream.subscribeEvents#commit",
      "seq": 26412690492,
      "did": "did:plc:<...>",
      "time": "2026-10-20T02:00:02.000000Z",
      "witnessedAt": "2026-10-20T02:00:02.000000Z",
      "operation": "create",
      "collection": "app.bsky.feed.post",
      "rkey": "<rkey>",
      "rev": "<rev>",
      "cid": "bafyrei<...>",
      "record": {}
    }
  }
}
```

| Field `ingest` | Realtime | Backfill |
|---|---|---|
| `source` | `jetstream` | `jetstream` |
| `mode` | `realtime` | `backfill` |
| `interface` | `network.bsky.jetstream.subscribeEvents` | `network.bsky.jetstream.getSegment` hoặc `getBlock` |
| `host` | Host Jetstream của job | Host Jetstream của job |
| `ingest_time` | Lúc collector dựng envelope | Lúc collector dựng envelope |
| `job_id` | Có | Có |
| `task_id`, `segment`, `segment_checksum`, `block_index` | `null` | Có giá trị |

`schema_version` hiện là `1`. Mọi thay đổi không tương thích ngược (đổi tên, bỏ field, đổi kiểu) phải tăng giá trị này và cập nhật schema trong `contracts/`.

### F.4. Các mốc thời gian

| Field | Ý nghĩa | Ai đặt |
|---|---|---|
| `payload.time` | Mốc nguồn của thay đổi. Backfill lấy `indexed_at`, nếu bằng 0 thì lấy `witnessed_at`. | Jetstream |
| `payload.witnessedAt` | Lúc Jetstream thấy sự kiện. Luôn có ở backfill; realtime có nếu server gửi. | Jetstream |
| `payload.record.createdAt` | Giờ tạo do client người dùng khai báo; có thể sai hoặc bị giả. | Client Bluesky |
| `ingest.ingest_time` | Lúc collector xử lý sự kiện. Với backfill, có thể muộn hơn `payload.time` nhiều ngày. | Collector |
| Timestamp Kafka | Lúc produce, gần `ingest_time`. Processing lưu thành `kafka_timestamp` trong Bronze. | Producer |

Phân tích theo thời gian sự kiện phải dùng `payload.time`; không dùng `ingest_time`, timestamp Kafka hay phân vùng `ingest_date` của Bronze (phân vùng này lấy theo lúc Spark xử lý).

### F.5. DLQ

Message được chuyển vào `bsky.raw.jetstream.dlq` khi:

| Lý do | Tiền tố `error` |
|---|---|
| Envelope không serialize được | `serialise:` |
| Value lớn hơn 8 MB | `too_large:<số byte>` |
| `produce()` ném `KafkaException` | `produce:` |

Value DLQ là `{"error": "<lý do>", "original": <envelope>}`, không có key và header. Task/job vẫn tiếp tục sau khi chuyển DLQ. Lỗi giao nhận phát hiện lúc `flush` **không** đi vào DLQ mà làm batch thất bại (xem G).

### F.6. Bàn giao cho processing

Collector không ghi dữ liệu ra ngoài Kafka. Hệ thống không có MinIO, object storage hay Kafka Connect; điểm bàn giao duy nhất là topic Kafka.

- Lệnh `python -m bluesky_processing stream` (Spark Structured Streaming, chạy tay trong container `processing` hoặc qua service `processing-stream` của profile `pipeline`) subscribe topic `KAFKA_TOPIC_LIVE`, mặc định `bsky.raw.jetstream.live`. Run mới bắt đầu từ offset `latest`; `--checkpoint` tiếp tục từ offset đã lưu của run gần nhất.
- Mỗi micro-batch được ghi nguyên vẹn thành **Bronze Parquet** trên đĩa cục bộ trước mọi bước parse:

```text
processing/data/bronze/jetstream/run_id=<run>/batch_id=<batch>/ingest_date=YYYY-MM-DD/*.parquet
```

- Mỗi dòng Bronze giữ `kafka_key`, `raw_value` (byte gốc), `raw_json`, `kafka_topic`, `kafka_partition`, `kafka_offset`, `kafka_timestamp`, `kafka_headers` và `ingested_at`. Envelope của collector nằm nguyên trong `raw_value`/`raw_json`.
- Topic `backfill` và `dlq` chưa có consumer. Dữ liệu backfill, kể cả job gap-fill, hiện chưa đi vào processing và chỉ nằm trong Kafka tới khi hết retention 7 ngày.

Vì run processing mới đọc từ `latest`, processing phải được bật **trước** collector, nếu không các message ghi trong khoảng giữa sẽ bị bỏ qua. Chi tiết ở [processing/README.md mục F](../processing/README.md#f-chạy-kafka--bronze-parquet) và [infra/README.md](../infra/README.md).

## G. Xử lý lỗi, retry và quota

### G.1. Các lớp retry của backfill

Backfill có hai lớp retry lồng nhau:

1. **Trong `JetstreamHttpClient`** (một request): lỗi kết nối, timeout, `ReadError` và HTTP 5xx được thử lại tối đa 8 lần, chờ ngẫu nhiên trong `[0, min(1 s × 2^(lần-1), 300 s)]`. Hết 8 lần thì ném lỗi lên runner.
2. **Ở mức task** (`fail_task`): runner bắt lỗi, đưa task về `retry_wait` với `next_attempt_at` rồi chuyển sang task khác. Task chỉ được thử tối đa `job.max_attempts` (mặc định 8) lần claim.

Trường hợp xấu nhất một task có thể gửi tới 8 × 8 request trước khi `failed`.

### G.2. Bảng xử lý lỗi

| Tình huống | Lớp phát hiện | Hành vi |
|---|---|---|
| HTTP 401 | HTTP client | `JetstreamAuthError`; job `failed` với `last_error = auth_error: …`, ghi `job_log`. Chạy lại vô ích cho tới khi sửa `JETSTREAM_API_KEY`. |
| HTTP 404 | HTTP client | Segment đã bị compaction hoặc block không tồn tại. Task `failed` ngay, không thử lại. Cần tạo job mới cho khoảng `seq` đó. |
| HTTP 429 | HTTP client | `JetstreamRateLimited` với `Retry-After` (mặc định 60 giây). Task về `retry_wait` sau `Retry-After`; ghi `rate_limit.blocked_until`; runner ngủ `Retry-After` giây rồi mới claim tiếp. |
| HTTP 5xx, lỗi mạng | HTTP client rồi runner | Retry nội bộ; hết lượt thì task `retry_wait` 30 giây. |
| Mã HTTP khác | HTTP client | `JetstreamError`; task `retry_wait` 30 giây. |
| Header segment hỏng, segment quá ngắn | Runner | Ghi log, coi như không có sự kiện, task vẫn `done`. |
| Một block không giải mã được | Runner | Ghi log `block_decode_error`, bỏ block đó, tiếp tục block sau. |
| Envelope lớn, không serialize được, produce lỗi | Producer | Chuyển DLQ, tiếp tục. |
| `flush` timeout hoặc broker từ chối | Producer | `KafkaDeliveryError`. Realtime: job `failed`. Backfill: task `retry_wait` 30 giây. |
| 429, 5xx hoặc lỗi mạng khi đang lập kế hoạch | Scheduler | Không có xử lý riêng; job `failed`, cần `job retry` (xem K). |
| Lỗi không bắt được trong runner | Scheduler | Job `failed`, ghi `last_error`. |
| Worker bị dừng (SIGINT, hoặc SIGTERM từ `docker compose stop`) | Scheduler | Realtime: flush, ghi cursor, giữ `running`; worker khác nhận lại sau khi lease hết hạn. Backfill: job chuyển `cancelled` (xem K). |

### G.3. Quota byte

Jetstream tính quota theo **số byte tải về**, không theo số request. Mức thường gặp là burst 1 GB và nạp lại khoảng 2 MB/s, công bố qua header `headwind-quota-*`. Hết quota thì trả HTTP 429 với body `byte limit exceeded` và header `Retry-After`.

Thiết kế có ba lớp bảo vệ:

| Lớp | Thiết kế | Trạng thái trong mã |
|---|---|---|
| Token bucket trong tiến trình | Chờ trước khi tải để không chạm 429. | Bucket có đếm byte, nhưng request chỉ gọi `acquire(0)` nên không bao giờ phải chờ. |
| `rate_limit.blocked_until` dùng chung | Mọi worker dùng chung database cùng dừng sau một lần 429. | Có ghi, chưa có chỗ đọc. |
| Tôn trọng `Retry-After` | Runner ngủ và hoãn task. | Đã hoạt động. |

Hệ quả thực tế: hiện chỉ lớp thứ ba có tác dụng. Khi chạy backfill trên khoảng `seq` rộng, nên dùng ít job song song và chấp nhận việc gặp 429 định kỳ.

## H. Bảo đảm dữ liệu: trùng lặp, thứ tự, mất mát

### H.1. Trùng lặp

Collector bảo đảm **at-least-once**, không bảo đảm exactly-once. Các nguồn gây trùng:

| Nguồn | Phạm vi |
|---|---|
| Cursor WebSocket bao gồm | Sự kiện cuối trước mỗi lần kết nối lại. |
| Worker realtime chết giữa hai checkpoint | Tối đa khoảng 100 sự kiện hoặc khoảng 1 giây dữ liệu. |
| Task backfill chết giữa chừng | Toàn bộ phần đã publish của task đó. |
| Gap-fill chồng lên phần realtime đã có | Phụ thuộc khoảng `seq`. |
| Hai job có bộ lọc chồng nhau | Không giới hạn; collector không kiểm tra. |

Producer idempotent chỉ loại trùng do producer tự gửi lại trong một phiên; nó không loại được các trường hợp trên.

**Khóa khử trùng đề xuất cho downstream:** `payload.seq` cho một sự kiện. `seq` do từng instance Jetstream cấp; chưa xác nhận hai host `us-west` và `us-east` dùng chung dãy `seq`, nên khóa nên kèm `ingest.host`, hoặc toàn hệ thống chỉ dùng một host. Định danh bản ghi là `at://{did}/{collection}/{rkey}`; phiên bản bản ghi phân biệt bằng `rev`/`cid`.

### H.2. Thứ tự

- Trong một topic, các sự kiện cùng DID nằm cùng partition và theo thứ tự collector produce.
- Giữa các DID, giữa hai topic live/backfill và giữa các job, **không** có thứ tự toàn cục. Retry và gap-fill còn làm `seq` cũ xuất hiện sau `seq` mới.
- Downstream phải sắp xếp theo `payload.seq`, không theo offset Kafka hay `ingest_time`.

### H.3. Các điểm có thể mất dữ liệu

| Điểm | Có ghi nhận không? |
|---|---|
| Block hoặc header segment không giải mã được | Chỉ có log; không có DLQ, task vẫn `done`. |
| Task `failed` (404, hết lượt thử) | Có `task.last_error`; job vẫn `completed`. |
| Tải lại segment sau khi bị ngắt giữa chừng | Không phát hiện được; xem K. |
| Message nằm trong Kafka quá retention 7 ngày mà chưa được đọc | Không; Kafka xóa và không có bản sao nào khác. Topic `backfill`/`dlq` hiện không có consumer. |
| Processing chạy run mới (đọc từ `latest`) sau khi collector đã ghi | Không; các message ghi trước lúc stream khởi động không vào Bronze. |
| Đoạn giữa sealed tip và live tip khi `CursorTooOld` | Cần kiểm chứng. |

## I. Cấu hình và vận hành

### I.1. Biến môi trường

`Settings` đọc `.env` ở gốc repo (tìm theo vị trí `config.py`, nếu không có thì thử `.env` trong thư mục chạy lệnh). Mọi field của `Settings` đều đặt được qua biến môi trường cùng tên viết hoa. Trong container không có `.env`; chỉ các biến khai báo trong `environment:` của service Compose có hiệu lực, còn lại dùng mặc định trong mã.

| Biến | Mặc định trong mã | Ý nghĩa |
|---|---|---|
| `JETSTREAM_API_KEY` | rỗng | Bearer token cho các endpoint archive. Chỉ backfill cần. |
| `JETSTREAM_HOST` | `jetstream.us-west.bsky.network` | Phải là host v2 (`us-west`/`us-east`); `jetstream1`/`jetstream2` là v1, không backfill được. |
| `KAFKA_BOOTSTRAP` | `localhost:9092` | Worker trên host phải đặt `localhost:9094`. |
| `KAFKA_TOPIC_LIVE`, `KAFKA_TOPIC_BACKFILL`, `KAFKA_TOPIC_DLQ` | `bsky.raw.jetstream.live` / `.backfill` / `.dlq` | Topic mặc định. |
| `POSTGRES_DSN` | `postgresql://bluesky:bluesky@localhost:5432/bluesky` | Control plane. |
| `WORKER_TYPES` | `backfill,realtime` | Loại job worker nhận. |
| `WORKER_CONCURRENCY` | `4` | Số job chạy đồng thời trong một worker. |
| `WORKER_LEASE_SECONDS` | `60` | Thời hạn lease job/task. |
| `WORKER_POLL_INTERVAL` | `2.0` | Giây giữa hai lần thử claim. |
| `STAGING_DIR` | `data/staging` | Đường dẫn **tương đối với thư mục chạy lệnh**. Trong container là `/app/data/staging`, mount từ `collector/data/staging`. |
| `LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING`, `ERROR`. |

### I.2. Hằng số trong mã

| Hằng số | Giá trị | Vị trí |
|---|---|---|
| Heartbeat worker và gia hạn lease job | 15 giây | `scheduler.py` |
| Batch realtime | 50 envelope | `realtime.py` |
| Flush realtime theo thời gian (`FLUSH_INTERVAL`) | 1 giây | `realtime.py` |
| Checkpoint realtime | 100 sự kiện đã thấy, hoặc ở mỗi lần flush theo thời gian | `realtime.py` |
| Kiểm tra `desired_state` realtime | 30 giây, không phụ thuộc sự kiện đến | `realtime.py` |
| Backoff WebSocket | 0,25 → 30 giây, full jitter | `ws.py` |
| Ping WebSocket, frame tối đa | 20 giây / 20 giây, 32 MB | `ws.py` |
| HTTP timeout | 30 giây; **không** có timeout đọc | `http_api.py` |
| Retry HTTP nội bộ | 8 lần, 1 → 300 giây, full jitter | `http_api.py` |
| Retry task sau lỗi chung | 30 giây | `backfill.py` |
| Flush backfill segment | 500 envelope | `backfill.py` |
| Flush producer | timeout 30 giây | `producer.py` |
| Message tối đa | 8 MB | `producer.py`, broker (`KAFKA_MESSAGE_MAX_BYTES`), topic (`max.message.bytes`) |

### I.3. CLI

```text
bluesky-collector db migrate
bluesky-collector job create-realtime --name NAME [--cursor N] [--collections a,b]
    [--dids d1,d2] [--kinds commit,sync] [--operations create,update,delete]
    [--zstd | --no-zstd] [--host HOST] [--topic TOPIC]
bluesky-collector job create-backfill --name NAME [--after-seq N] [--before-seq N]
    [--collections a,b] [--dids d1,d2] [--kinds commit,sync]
    [--operations create,update,delete] [--segments seg_a.jss,seg_b.jss]
    [--host HOST] [--topic TOPIC]
bluesky-collector job list | show ID | pause ID | resume ID | cancel ID | retry ID
bluesky-collector worker run [--types backfill,realtime] [--concurrency N]
bluesky-collector jss FILE [--info] [--limit N] [--collection NSID] [--kind K] [--did DID] [--out FILE]
```

Trong Docker, chạy cùng lệnh qua service `collector`, ví dụ `docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps collector bluesky-collector job list`, hoặc `exec collector bluesky-collector …` khi container đã bật bằng profile `tools`.

`job show` in dòng job cùng toàn bộ task: nơi xem `cursor_seq`, `planned_through_seq`, `sealed_tip_seq`, `last_error`, `bytes_downloaded`, `last_published_seq`. `jss` giải mã một segment hoặc frame block trên đĩa và in JSONL dạng dòng thô (chưa chuyển sang v2), không ghi Kafka. Hiện chỉ `--info` dùng được; in sự kiện sẽ lỗi (xem K).

Pipeline chính không nên dùng `--operations` để bỏ `delete`: bước xử lý cần delete để gỡ bài, like và repost (xem [02](02_ingestion_vi.md)). Bộ lọc operation dành cho job phân tích hoặc thử nghiệm riêng. Bộ lọc này cũng không giảm băng thông hay quota vì việc lọc diễn ra sau khi tải.

### I.4. Quan sát

**Log.** structlog xuất JSON khi không chạy trong terminal, ví dụ ở `collector-worker` (xem bằng `docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline logs -f collector-worker`). Các sự kiện log quan trọng:

| Nhóm | Tên sự kiện |
|---|---|
| Scheduler | `scheduler_start`, `scheduler_shutdown`, `job_claimed`, `job_cancelled`, `job_unhandled_error`, `heartbeat_error` |
| Realtime | `realtime_start`, `realtime_stopped` (kèm `published`, `skipped`), `realtime_cursor_too_old`, `realtime_gap_backfill_created`, `realtime_final_flush_error` |
| WebSocket | `ws_connect`, `ws_error_frame`, `ws_consumer_too_slow`, `ws_connection_closed`, `ws_error`, `ws_reconnect_wait` |
| Backfill | `backfill_start`, `backfill_planning`, `backfill_plan_page`, `backfill_planning_done`, `backfill_task_start`, `backfill_task_done`, `backfill_rate_limited`, `backfill_segment_not_found`, `backfill_task_error`, `backfill_completed`, `backfill_suspended` |
| Giải mã | `segment_too_small`, `segment_header_error`, `block_decode_error`, `explicit_segment_not_found` |
| HTTP | `jetstream_http_5xx_retry`, `jetstream_http_network_error` |
| Kafka | `envelope_serialise_error`, `message_too_large`, `kafka_produce_error`, `kafka_delivery_error`, `dlq_publish_error` |

**Truy vấn kiểm tra nhanh:**

```sql
-- Trạng thái và tiến độ các job
SELECT id, name, job_type, status, desired_state, cursor_seq,
       planned_through_seq, sealed_tip_seq, lease_owner, lease_expires_at, last_error
FROM job ORDER BY id DESC;

-- Số task theo trạng thái
SELECT job_id, status, count(*) FROM task GROUP BY job_id, status ORDER BY job_id, status;

-- Worker còn sống
SELECT id, capabilities, heartbeat_at FROM worker
WHERE heartbeat_at > now() - interval '1 minute';

-- Task kẹt ở running sau khi worker chết
SELECT id, job_id, segment_name, lease_owner, lease_expires_at FROM task
WHERE status = 'running' AND lease_expires_at < now();
```

Kafka UI (http://localhost:8080, bật bằng profile `tools`) cho xem message và offset theo partition.

**Trạng thái trên backend.** `GET /api/v1/pipeline/status` của backend đọc job realtime "đáng quan tâm" trong bảng `job` (ưu tiên job `running`, bỏ qua `completed`/`cancelled`) và suy ra trạng thái collector:

| Điều kiện trong bảng `job` | Trạng thái | Lý do |
|---|---|---|
| Chưa có bảng `job` | `UNKNOWN` | `NOT_INITIALISED` |
| Không có job realtime phù hợp | `UNKNOWN` | `NO_REALTIME_JOB` |
| `status = failed` | `STOPPED` | `JOB_FAILED`, kèm `last_error` rút gọn |
| `status` hoặc `desired_state` là `paused` | `PAUSED` | `PAUSED` |
| `lease_expires_at` trống hoặc đã qua | `STOPPED` | `WORKER_STOPPED` |
| Lease còn hạn | `HEALTHY` | — |

Vì lease là bằng chứng worker còn sống, heartbeat 15 giây và `WORKER_LEASE_SECONDS` quyết định độ trễ phát hiện worker dừng trên dashboard.

### I.5. Xử lý sự cố thường gặp

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| `getBlock` lỗi `nodename nor servname provided` sau `307` | DNS cục bộ không phân giải host CDN (ví dụ `headwind-pop1.b-cdn.net`). | Đổi sang DNS công cộng; xem [collector/README.md](../collector/README.md#backfill-lỗi-dns-sau-redirect-307). |
| Worker không kết nối được Kafka | Worker trên host dùng `localhost:9092` thay vì `9094`. | Sửa `KAFKA_BOOTSTRAP`. |
| Job `failed` với `auth_error` | API key sai hoặc thiếu; worker backfill chạy trong container luôn thiếu key (B.4). | Sửa `.env`, chạy worker backfill trên host, rồi `job retry <id>`. |
| Dashboard báo collector `WORKER_STOPPED` | Không worker nào giữ lease job realtime: `collector-worker` chưa bật hoặc vừa dừng. | Bật `collector-worker` (profile `pipeline`) hoặc chạy `worker run --types realtime`; kiểm tra `job list`. |
| Processing không thấy message mới | Job realtime ghi vào topic khác `KAFKA_TOPIC_LIVE` của processing, hoặc stream mới bật sau collector và bắt đầu từ `latest`. | Đối chiếu `params.topic`; bật stream trước collector. |
| Backfill `cancelled` sau khi tắt worker | Hành vi hiện tại khi dừng worker giữa backfill. | `job retry <id>`, rồi xử lý task kẹt (dòng dưới). |
| Job backfill không bao giờ `completed`, log lặp `backfill_suspended` | Task kẹt `running` sau khi worker chết. | Chạy câu lệnh SQL bên dưới. |
| 429 liên tục | Hết quota byte. | Thu hẹp khoảng `seq`/bộ lọc, giảm số job backfill song song, chờ quota nạp lại. |
| Realtime báo `CursorTooOld` | Job dừng lâu hơn khoảng 36 giờ. | Bảo đảm có worker `backfill` để chạy job gap-fill tự sinh. |

Đưa task kẹt về hàng đợi (đặt lại `bytes_downloaded` để tránh gửi `Range` sai, xem K):

```sql
UPDATE task
SET status = 'pending', lease_owner = NULL, lease_expires_at = NULL, bytes_downloaded = 0
WHERE status = 'running' AND lease_expires_at < now();
```

### I.6. Điều khiển qua backend và dashboard

Collector không lộ HTTP; **control plane vẫn là PostgreSQL**. Backend (`modules/collector/`) và dashboard là lớp thao tác thay cho một phần CLI.

**Quyền**

| Thao tác | Quyền workspace |
|---|---|
| Liệt kê / xem chi tiết job | `analytics.read` |
| Tạo realtime hoặc backfill, pause, resume, cancel, retry | `workspace.update` |

**REST API** (session đăng nhập như các route analytics khác), prefix `/api/v1/collector/jobs`:

| Phương thức | Đường dẫn | Tương đương CLI |
|---|---|---|
| `GET` | `/` | `job list` (có thêm cột hiển thị trên UI) |
| `GET` | `/{id}` | `job show ID` (phần job; task chi tiết vẫn CLI/SQL) |
| `POST` | `/realtime` | `job create-realtime …` |
| `POST` | `/backfill` | `job create-backfill …` |
| `POST` | `/{id}/pause` | `job pause ID` |
| `POST` | `/{id}/resume` | `job resume ID` |
| `POST` | `/{id}/cancel` | `job cancel ID` |
| `POST` | `/{id}/retry` | `job retry ID` |

Body tạo job gửi `name`, tùy chọn `collections`, `dids`, `kinds`, `operations`, `topic`, `host`, `cursor` (realtime) hoặc `after_seq` / `before_seq` / `segments` (backfill). Giá trị mặc định (`JETSTREAM_HOST`, topic live/backfill) lấy từ cấu hình backend `CollectorSettings` (env tương tự collector).

**Dashboard:** mục **Data collection jobs** trên trang **Pipeline status** gọi API trên; form chỉ tạo **realtime** (preset collections post/like/repost, `kinds=commit`, `operations=create`). Cột **Last error** hiển thị `job.last_error` rút gọn; stage **Collector** trong bảng pipeline vẫn phản ánh **một** job realtime được chọn bởi logic `PipelineStatusService` (lease), không phải từng dòng trong bảng jobs.

**Vận hành không đổi so với CLI:** sau khi tạo job cần `collector-worker` (profile `pipeline`, chỉ `--types realtime`) hoặc `bluesky-collector worker run` trên host; nên bật `processing-stream` trước khi job realtime mới đọc `latest` trên Kafka (xem [F.6](#f6-bàn-giao-cho-processing)). Script `./infra/run-pipeline-flow.sh` vẫn tạo job realtime mẫu nếu chưa có.

**Chưa có trên UI:** tạo backfill, xem task/segment, đọc `job_log` và `worker`, metrics Prometheus. Pipeline status chi tiết processing/ClickHouse mô tả ở [docs/app/README.md](app/README.md) và [infra/README.md](../infra/README.md), không thuộc phạm vi collector.

## J. Kiểm thử

Chạy từ `collector/`: `python3.11 -m pytest tests/ -v`. Các test hiện có không cần PostgreSQL, Kafka hay mạng; phụ thuộc ngoài được mock.

| File | Nội dung kiểm |
|---|---|
| `test_jss.py` | CBOR cơ bản, tính CID, giải mã block tự dựng, chọn `indexed_at`/`witnessed_at`, chuyển commit/delete/create_resync/identity sang v2, toàn bộ luật `EventFilter` và lọc operation cho realtime. |
| `test_params.py` | Luật kiểm tra `job.params`. |
| `test_http_api.py` | `planSnapshot` thành công, 401, 429; `getBlock` thành công, 404, 5xx retry rồi lỗi; hành vi `ByteTokenBucket`. |
| `test_kafka_producer.py` | Cấu hình kích thước tối đa, `flush` báo lỗi khi còn message hoặc có delivery error, produce lỗi chuyển DLQ. |
| `test_scheduler.py` | Claim và dispatch, pause dừng runner, lọc operation vẫn tiến cursor. |
| `test_realtime_idle.py` | Nguồn ít sự kiện: một sự kiện đơn lẻ vẫn được flush trong khi WebSocket còn mở; pause được nhận ra khi không có sự kiện nào đến. |
| `test_worker_shutdown.py` | Gửi SIGTERM cho tiến trình `worker run` thật (subprocess): phần dọn dẹp của scheduler chạy hết và tiến trình thoát mã 0. Bỏ qua trên Windows. |

**Kiểm tra đối chiếu (oracle check)** với client Go chính thức: chạy `jetstream-client subscribe --backfill-only` trên một khoảng `seq` nhỏ, chạy job backfill cùng khoảng, so sánh tập `payload.seq`. Nên chạy lại mỗi khi sửa `jss.py` hoặc `convert.py`. README hiện chưa có lệnh mẫu cho bước này.

**Khoảng trống kiểm thử:** chưa có test cho `BackfillRunner` (lập kế hoạch nhiều trang, tiếp tục task, chế độ `segment`), cho kết nối lại và `CursorTooOld` của WebSocket, cho câu SQL claim/lease trên PostgreSQL thật, và cho việc envelope khớp JSON Schema trong `contracts/`. Luồng Jetstream → collector live chưa được benchmark.

## K. Hạn chế đã biết và đề xuất cải tiến

Các mục dưới đây rút ra khi đối chiếu mã với thiết kế và README. Mục đánh dấu **(README khác)** là chỗ README mô tả hành vi mà mã chưa làm.

### K.1. Mức cao — có thể mất dữ liệu hoặc làm job kẹt

| # | Hạn chế | Ảnh hưởng | Đề xuất |
|---|---|---|---|
| 1 | Task ở `running` không bao giờ được claim lại: `claim_task` chỉ chọn `pending`/`retry_wait`, còn `job retry` chỉ đặt lại task `failed`. | Worker chết giữa task thì job backfill không bao giờ `completed`; worker khác nhận job, không có task để chạy, log `backfill_suspended`, lặp lại mỗi lần lease hết hạn. | Cho `claim_task` chọn cả `running` có `lease_expires_at < now()`; gia hạn lease task trong lúc tải; cho `job retry` đặt lại cả task `running` hết lease. |
| 2 | Resume segment chưa an toàn **(README khác)**. Đã có đường dẫn `.part` và đọc file khi tồn tại, nhưng stream **không** append chunk ra đĩa (`staging_path` chưa được dùng trong `http_api.py`). `bytes_downloaded` vẫn được lưu mỗi ~10 MB trong DB. Nếu worker chết sau khi cập nhật DB mà không có `.part` tương ứng, lần sau có thể gửi `Range` sai, header JSS lỗi và task vẫn `done` mà không publish. Retry nội bộ khi stream bị `ReadError` có thể nối dữ liệu trùng vào bộ đệm. | Mất dữ liệu âm thầm cho cả segment hoặc phần sau điểm ngắt. | Ghi từng chunk vào `.part` trong `get_segment_stream` hoặc `BackfillRunner`; chỉ gửi `Range` khi offset khớp kích thước file; kiểm tra checksum/độ dài trước giải mã; coi lỗi header là `failed` thay vì `done`. |
| 3 | Dừng worker (SIGINT/SIGTERM) trong lúc chạy backfill làm job chuyển `cancelled`. Job `cancelled` không được claim lại kể cả sau `job resume`. | Khởi động lại worker không tự chạy tiếp backfill; kết hợp với mục 1, task đang chạy cũng bị kẹt. `docker compose stop` cũng gửi SIGTERM nên gây hiệu ứng như vậy với worker backfill chạy trong container. | Khi tắt worker, giải phóng lease và giữ `status`; chỉ ghi `cancelled` khi `desired_state = cancelled`. |
| 4 | Lập kế hoạch bị ngắt sau khi đã chèn một phần task sẽ không được tiếp tục: runner bỏ qua lập kế hoạch khi đã có task chưa xong. | Các trang kế hoạch còn lại không bao giờ được tạo; job `completed` nhưng thiếu dữ liệu. | Quyết định lập kế hoạch dựa trên `planned_through_seq < sealed_tip_seq`, không dựa trên số task đang chờ. |
| 5 | Lỗi giải mã block/header chỉ ghi log, task vẫn `done`. | Mất dữ liệu không để lại dấu vết trong database hay Kafka. | Ghi DLQ hoặc `job_log` kèm `segment`/`block_index`; tùy mức độ, đánh task `failed`. |
| 6 | Message lớn hơn 8 MB không vào được DLQ: value DLQ chứa nguyên envelope nên còn lớn hơn giới hạn, `produce` vào DLQ thất bại và ném lỗi. | Realtime: job `failed` và kẹt lại ở sự kiện đó mỗi lần chạy lại. Backfill: task lặp lỗi tới `failed`. | Với `too_large`, chỉ ghi định danh (`seq`, `did`, `collection`, `rkey`, kích thước) vào DLQ thay vì toàn bộ envelope. |

### K.2. Mức trung bình — sai lệch vận hành, quota, hiệu năng

| # | Hạn chế | Ảnh hưởng | Đề xuất |
|---|---|---|---|
| 7 | Token bucket không chặn trước request (chỉ gọi `acquire(0)`; stream segment không gọi `acquire`) **(README khác)**. | Không giảm được số lần chạm 429. | Gọi `acquire` theo kích thước dự kiến (độ dài block từ kế hoạch, hoặc từng chunk trước khi đọc tiếp). |
| 8 | `rate_limit.blocked_until` được ghi nhưng không ai đọc **(README khác)**. | Các worker khác không biết đã có 429, tiếp tục tiêu quota. | Đọc `get_blocked_until` trước mỗi request HTTP (hoặc trước khi claim task). |
| 9 | 429 tiêu một lượt thử của task **(README khác)**. | Khoảng lịch sử lớn chạm quota nhiều lần có thể biến task thành `failed`. | Không tăng `attempts` khi lý do là 429, hoặc tách bộ đếm riêng. |
| 10 | Task `failed` không làm job `failed`; job vẫn `completed` **(README khác)**. | Người vận hành dễ tưởng backfill đã đầy đủ. | Kết thúc job ở `failed` (hoặc trạng thái mới như `completed_with_errors`) khi còn task `failed`. |
| 11 | Không có timeout đọc HTTP (`read=None`). | Kết nối treo giữa chừng làm runner treo vô hạn, giữ lease. | Đặt timeout đọc theo chunk, ví dụ 60 giây. |
| 12 | Scheduler có thể claim vượt `WORKER_CONCURRENCY`: semaphore chỉ được giữ sau khi task bắt đầu chạy, nên một vòng poll có thể claim thêm job, job đó chờ semaphore nhưng vẫn được gia hạn lease. | Job realtime không bao giờ kết thúc, nên job claim dư bị giữ vô thời hạn và worker khác không lấy được. | Acquire semaphore trước khi claim, hoặc đếm số runner đang hoạt động thay vì đọc `_sem._value`. |
| 13 | Segment được giữ toàn bộ trong bộ nhớ (danh sách chunk rồi nối lại, tốn khoảng 2 lần kích thước file). | Nhiều job song song với segment lớn có thể gây thiếu bộ nhớ. | Giải mã dần từng frame khi đọc stream hoặc đọc từ file `.part`. |
| 14 | `last_published_seq` chỉ được lưu khi task xong. | Task chết giữa chừng sẽ publish lại toàn bộ, tạo trùng lặp lớn. | Lưu `last_published_seq` sau mỗi lần flush. |
| 15 | Ràng buộc `UNIQUE (job_id, segment_name, block_first)` không chặn trùng task `segment` vì `block_first` là `NULL` và PostgreSQL coi `NULL` là khác nhau. | Lập kế hoạch lại có thể tạo task trùng, tải và publish trùng. | Dùng `UNIQUE NULLS NOT DISTINCT` (PostgreSQL 15+) hoặc `COALESCE(block_first, -1)` trong unique index. |
| 16 | Pause/cancel phản hồi chậm: realtime kiểm tra 30 giây một lần (đã độc lập với luồng sự kiện); backfill chỉ kiểm tra giữa các task. LISTEN/NOTIFY được nhắc trong docstring nhưng chưa làm. | Realtime dừng chậm tối đa khoảng 30 giây; một task segment lớn có thể chạy nhiều phút sau khi pause. | Thêm LISTEN/NOTIFY trên kênh `collector_job_change`, hoặc cho backfill kiểm tra `desired_state` trong lúc tải/giải mã. |
| 17 | `CursorTooOld` tạo gap-fill tới sealed tip, còn realtime tiếp từ live tip. | Có thể hở dữ liệu nằm trong segment chưa sealed. | Kiểm chứng với Jetstream; nếu có hở, đặt `before_seq` cho gap-fill và cho realtime bắt đầu từ sealed tip thay vì live tip. |
| 18 | Một `KafkaPublisher` và một thread executor dùng chung cho mọi job; `flush` chờ message của mọi job, danh sách lỗi giao nhận cũng dùng chung. | Lỗi của job này có thể được báo cho job khác; job chậm làm chậm job khác. | Theo dõi kết quả giao nhận theo từng batch, hoặc tách producer cho từng loại job. |
| 19 | Realtime flush đồng bộ mỗi 50 sự kiện (hoặc mỗi 1 giây) và gọi executor cho từng message; chưa đo với tải dự kiến khoảng 1.250 message/s. | Có thể không theo kịp, dẫn tới `ConsumerTooSlow`. | Benchmark; nếu cần, tăng batch, produce cả batch trong một lần gọi executor, flush theo thời gian. |
| 20 | Lỗi trong lúc lập kế hoạch (429 từ `planSnapshot`/`listSegments`, 5xx hoặc lỗi mạng sau khi hết retry nội bộ) không được xử lý ở mức runner. | Cả job chuyển `failed`; 429 khi lập kế hoạch không được chờ `Retry-After`. | Xử lý 429 khi lập kế hoạch giống như ở task: ngủ `Retry-After` rồi gọi lại trang đó. |

### K.3. Mức thấp — hiển thị, tài liệu, phần chưa dùng

| # | Hạn chế | Đề xuất |
|---|---|---|
| 21 | Sau khi pause, khối `finally` của realtime có thể ghi đè `status` về `running` (nếu có sự kiện sau checkpoint cuối). `desired_state` vẫn đúng nên job không bị claim lại, nhưng `job list` hiển thị sai. | Không ghi `status` trong khối `finally`, chỉ ghi `cursor_seq`. |
| 22 | `--zstd` được lưu vào `params` nhưng client không gửi tham số nén và không giải nén. | Bỏ tùy chọn, hoặc hiện thực nén zstd theo dictionary của Jetstream. |
| 23 | Không kiểm tra checksum segment; `update_task_checksum` chưa được gọi **(README khác)**. | So `checksum` trong header với `task.checksum`; khác thì đánh task lỗi như compaction. |
| 24 | `job.stats` và `job.attempts` chưa được ghi; `job_log` chỉ có `cursor_too_old` và lỗi xác thực **(README khác)**. | Ghi bộ đếm `published`/`skipped`/`bytes`; ghi `job_log` cho 429, chuyển trạng thái và lỗi task. |
| 25 | `STAGING_DIR` là đường dẫn tương đối với thư mục chạy lệnh. | Neo theo thư mục `collector/` giống cách `config.py` tìm `.env`. |
| 26 | Docstring `ws.py` ghi backoff được đặt lại sau khi có tiến triển; mã đặt lại sau mỗi lần kết nối thành công. Server đóng kết nối ngay sau khi mở sẽ làm client kết nối lại liên tục với độ trễ nhỏ. | Chỉ đặt lại backoff sau khi đã nhận được sự kiện mới. |
| 27 | Lệnh `jss` serialize dòng thô có `payload_raw` kiểu `bytes` (kể cả `b""` của delete), nên lỗi `TypeError` ngay ở sự kiện đầu tiên. | In qua `row_to_v2_message`, hoặc mã hóa `payload_raw` thành base64 trước khi in. |
| 28 | Tắt worker bình thường không giải phóng lease job realtime. Worker mới, kể cả `collector-worker` vừa khởi động lại, phải chờ lease hết hạn (tối đa `WORKER_LEASE_SECONDS` cộng một chu kỳ poll) mới claim lại; trong khoảng đó backend vẫn báo collector `HEALTHY`. | Khi tắt, đặt `lease_owner = NULL` và `lease_expires_at = NULL` cho các job worker đang giữ. |
| 29 | Compose không truyền `JETSTREAM_API_KEY` vào container collector và `.env` không có trong image, nên worker backfill trong container luôn lỗi `auth_error`. | Thêm `JETSTREAM_API_KEY: ${JETSTREAM_API_KEY:-}` vào `environment:` của service collector, hoặc ghi rõ backfill chỉ chạy trên host. |
| 30 | Topic `backfill` và `dlq` chưa có consumer: dữ liệu backfill và gap-fill không vào processing, message DLQ không được ai xem lại. | Xem L mục 1. |

Thứ tự sửa đề xuất: mục 1–4 trước (khôi phục sau crash và toàn vẹn backfill), sau đó 5–6 (không mất dữ liệu âm thầm), rồi 7–9 và 20 (quota), cuối cùng là phần còn lại. Mục 29 nên sửa trước khi chạy backfill trong container. Mỗi bản sửa nên kèm một test vào khoảng trống đã nêu ở mục J.

## L. Hướng phát triển

1. **Consumer cho topic backfill và DLQ.** Processing hiện chỉ đọc topic live. Cần một stream hoặc batch đọc `bsky.raw.jetstream.backfill` (cùng envelope, nên dùng lại parser), khử trùng với dữ liệu live theo `payload.seq` (xem H.1), và một công cụ xem/replay message DLQ. Luồng L4 (AppView `getPosts`) đã được làm ở processing nên không còn là việc của collector.
2. **UI/backend điều khiển.** **Đã có (demo):** API `/api/v1/collector/jobs`, validator Java, bảng jobs trên dashboard; pipeline status đọc lease job realtime. **Còn lại:** form backfill trên UI, chi tiết task/`job_log`/`worker`, đồng bộ schema params dạng JSON Schema dùng chung nếu mở rộng client khác, metrics và NOTIFY thay poll scheduler.
3. **Metrics.** Xuất Prometheus: số sự kiện publish/bỏ qua theo job, độ trễ `ingest_time - payload.time`, số byte tải, số lần 429, số lần kết nối lại, kích thước DLQ.
4. **Kiểm tra schema khi publish.** Kiểm tra envelope với `contracts/schemas/raw_jetstream_event.schema.json` trong test, và tùy chọn khi chạy ở chế độ debug.
5. **Chạy worker trong container.** Service `collector-worker` (profile `pipeline`) đã tự chạy `worker run` cho realtime với restart policy và dừng sạch bằng SIGTERM. Còn thiếu: healthcheck (ví dụ dựa trên `worker.heartbeat_at`), một service worker backfill có `JETSTREAM_API_KEY` (K mục 29), và giải phóng lease khi tắt (K mục 28).
