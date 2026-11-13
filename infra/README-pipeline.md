# Pipeline reference (optional, separate from the app)

Use docker-compose.pipeline.yml with project name infra to reuse existing data volumes. Application instructions live in [docs/app](../docs/app/README.md).

# Tài Liệu Thiết Kế BlueskyPulse — Chạy Collector và Processing bằng Docker Compose

**Phiên bản:** 1.2.0

**Ngày cập nhật:** 2026-10-31

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Cách làm việc](#a-cách-làm-việc)
- [B. Build và chuẩn bị](#b-build-và-chuẩn-bị)
- [C. Chạy realtime](#c-chạy-realtime)
- [D. Terminal và dừng dịch vụ](#d-terminal-và-dừng-dịch-vụ)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.2.0 | 2026-10-31 | Nhóm BlueskyPulse | Thống nhất .env root cho nội suy Compose và cấu hình host; Kafka/ClickHouse dùng chung tên biến. |
| 1.1.0 | 2026-10-31 | Nhóm BlueskyPulse | Processing insert Silver trực tiếp ClickHouse; bổ sung migration và option checkpoint tùy chọn resume. |
| 1.0.0 | 2026-10-31 | Nhóm BlueskyPulse | Dùng Compose cho collector và processing trên Linux; VS Code/Git ở host, bỏ workflow Dev Container. |

## A. Cách làm việc

Mở repository bằng VS Code trên Windows như bình thường. Git và extension tiếp tục chạy trên host; collector và processing chạy trong hai container Linux riêng, khai báo tại [docker-compose.pipeline.yml](docker-compose.pipeline.yml). Không dùng Reopen in Container.

Các lệnh dưới đây chạy từ PowerShell tại repository root, với Docker Desktop ở chế độ Linux containers. Người dùng tự build và khởi động; cấu hình không tự chạy khi mở VS Code. Hai service ứng dụng có profile riêng, chỉ được bật khi được chọn rõ ràng. Container chạy `sleep infinity` để chờ; worker và stream chỉ chạy khi người dùng gọi command qua `exec`.

Source `collector/src` và `processing/src` được bind mount; sửa code rồi khởi động lại process/container để dùng thay đổi. Khi đổi dependency hoặc Dockerfile, build lại image. Python và dependency nằm trong từng container, không cài vào Python Windows. Collector giữ Dockerfile Python 3.11 hiện có; processing giữ Python 3.15, Java 25 và các lockfile/audit hiện có. Bước này không thêm debugger hay package mới, không tạo lockfile/audit mới cho collector.

## B. Build và chuẩn bị

Chỉ dùng một file cấu hình: `.env` ở repository root. Tạo từ `.env.example` nếu chưa có, giữ nguyên file đang dùng:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

Mọi lệnh Compose dưới đây chạy từ repository root và có `--env-file .env` để nguồn nội suy được xác định rõ. Không dùng `env_file:` để truyền toàn bộ cấu hình vào mọi container, không mount/copy `.env` vào image. Chỉ các khóa trong `environment:` của service được truyền vào container; biến môi trường của terminal vẫn có ưu tiên cao hơn file.

| Nhóm | Biến trong root `.env` | Khi chạy Docker |
|---|---|---|
| Kafka | Giữ nguyên `KAFKA_BOOTSTRAP`, `KAFKA_TOPIC_LIVE`, `KAFKA_TOPIC_BACKFILL`, `KAFKA_TOPIC_DLQ` của collector | Processing dùng lại tên biến có cùng ý nghĩa. Bootstrap nội bộ Docker giữ `kafka:9092`; không đổi Kafka listener, port hoặc topic initializer. |
| PostgreSQL | Giữ nguyên `POSTGRES_DSN` của collector | Giữ nguyên service PostgreSQL và DSN Docker của collector; không bổ sung bộ biến hoặc đổi hành vi collector. |
| ClickHouse | `CLICKHOUSE_URL`, `CLICKHOUSE_DB`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | Processing dùng chung tên và database/credentials; endpoint nội bộ giữ `http://clickhouse:8123` như trước. |
| Processing | `PROCESSING_*` cho paths, Spark, giới hạn batch/HTTP | Chỉ bổ sung option riêng của processing; cache Docker giữ `.cache/container` như trước. |

Collector giữ nguyên code, giá trị mặc định và cách đọc `.env` đã có. Chỉ đổi processing để đọc cùng `.env` root và dùng lại tên biến chung; không đọc `processing/.env`. Không thêm bộ biến `_DOCKER` riêng. Các địa chỉ nội bộ Docker khác địa chỉ host được giữ tại mapping Compose vốn có; việc gom env không thay đổi port hoặc cấu hình Kafka.

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml build collector processing
docker compose --env-file .env -f infra/docker-compose.pipeline.yml up -d postgres kafka kafka-init clickhouse
docker compose --env-file .env -f infra/docker-compose.pipeline.yml up -d collector processing
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec collector bluesky-collector db migrate
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec processing python -m bluesky_processing prepare-kafka
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec processing python -m bluesky_processing init-clickhouse
```

Chờ PostgreSQL và Kafka sẵn sàng trước khi chạy migration. `prepare-kafka` tải/kiểm tra connector theo lockfile và chính sách audit đã có. Migration SQL của collector được copy vào image và mount tại `/app/migrations`.

Kiểm tra job đã có trước khi tạo job mới:

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec collector bluesky-collector job list
```

Nếu chưa có job phù hợp, tạo một lần:

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec collector bluesky-collector job create-realtime --name processing-realtime-create --collections app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost --kinds commit --operations create --topic bsky.raw.jetstream.live
```

Worker nhận job realtime đang chờ trong PostgreSQL; pause các job cũ không phù hợp trước khi demo. Không cần API key cho luồng realtime này.

## C. Chạy realtime

Tự chạy processing trước vì query mới mặc định đọc từ `latest`. Chờ query bắt đầu đọc Kafka, rồi chạy worker collector ở terminal khác. Log hiển thị ngay trong terminal đang chạy command:

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec processing python -m bluesky_processing stream
```

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec collector bluesky-collector worker run --types realtime --concurrency 1
```

Collector kết nối `kafka:9092` và `postgres:5432`. Processing đọc topic `bsky.raw.jetstream.live`, xử lý micro-batch không có khoảng chờ trigger cố định, chỉ ghi raw Bronze Parquet và insert post đã chuẩn hóa vào ClickHouse. Mọi lần chạy đều lưu checkpoint. Mặc định `stream` tạo run mới từ latest; thêm `--checkpoint` để tiếp tục run gần nhất tại root mặc định, hoặc `--checkpoint data/checkpoints/demo` để override root. Không chạy hai query trên cùng root checkpoint; không dùng checkpoint Bronze/Silver của phiên bản cũ.

ClickHouse cần cho processing; Kafka UI bật thêm khi cần:

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml up -d kafka-ui clickhouse
```

## D. Terminal và dừng dịch vụ

Mở shell trong container đang chạy:

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec collector sh
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec processing bash
```

Chạy lệnh riêng mà không cần mở shell:

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec collector bluesky-collector job list
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec processing python -m bluesky_processing inspect-bronze
docker compose --env-file .env -f infra/docker-compose.pipeline.yml exec processing python -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive and not pipeline_live'
```

Chạy test Spark với container tạm sau khi dừng stream, nếu cần kiểm chứng Linux:

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml stop processing
docker compose --env-file .env -f infra/docker-compose.pipeline.yml run --rm --no-deps --entrypoint python -e PROCESSING_SPARK_TESTS=1 processing -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive and not pipeline_live'
```

Muốn mở container tạm để thao tác thủ công:

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml run --rm --no-deps --entrypoint sh collector
docker compose --env-file .env -f infra/docker-compose.pipeline.yml run --rm --no-deps --entrypoint bash processing
```

Dừng riêng ứng dụng, giữ hạ tầng và dữ liệu:

```powershell
docker compose --env-file .env -f infra/docker-compose.pipeline.yml stop collector processing
```

Đã kiểm tra cấu hình Compose và đường dẫn tĩnh. Chưa build/chạy image hoặc kiểm chứng end-to-end. Cấu hình F5 attach debugger không nằm trong bước Compose này.


## E. Backend và dashboard

Backend/dashboard không còn chạy trong `docker-compose.pipeline.yml`. Chạy app theo [local runtime](../docs/app/local-runtime.md): `APP_ANALYTICS_MODE=live` đọc ClickHouse khi đã cấu hình URL/tài khoản, nếu không thì báo nguồn chưa kết nối; `fixture` chỉ dùng khi đặt tường minh (test Compose đặt sẵn). Kiểm chứng **ứng dụng** (backend/dashboard) chỉ qua `python3 infra/scripts/verify_app.py` / GitHub [app-ci](../.github/workflows/app-ci.yml) trên project một lần `bluesky-test` — **không** gắn verifier vào stack collector/processing; xem [verification](../docs/app/verification.md).
