# Tài Liệu Thiết Kế BlueskyPulse — Chạy Collector và Processing bằng Docker Compose

**Phiên bản:** 1.0.0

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
| 1.0.0 | 2026-10-31 | Nhóm BlueskyPulse | Dùng Compose cho collector và processing trên Linux; VS Code/Git ở host, bỏ workflow Dev Container. |

## A. Cách làm việc

Mở repository bằng VS Code trên Windows như bình thường. Git và extension tiếp tục chạy trên host; collector và processing chạy trong hai container Linux riêng, khai báo tại [docker-compose.yml](docker-compose.yml). Không dùng Reopen in Container.

Các lệnh dưới đây chạy từ PowerShell tại repository root, với Docker Desktop ở chế độ Linux containers. Người dùng tự build và khởi động; cấu hình không tự chạy khi mở VS Code. Hai service ứng dụng có profile riêng, chỉ được bật khi được chọn rõ ràng. Container chạy `sleep infinity` để chờ; worker và stream chỉ chạy khi người dùng gọi command qua `exec`.

Source `collector/src` và `processing/src` được bind mount; sửa code rồi khởi động lại process/container để dùng thay đổi. Khi đổi dependency hoặc Dockerfile, build lại image. Python và dependency nằm trong từng container, không cài vào Python Windows. Collector giữ Dockerfile Python 3.11 hiện có; processing giữ Python 3.15, Java 25 và các lockfile/audit hiện có. Bước này không thêm debugger hay package mới, không tạo lockfile/audit mới cho collector.

## B. Build và chuẩn bị

```powershell
docker compose -f infra/docker-compose.yml build collector processing
docker compose -f infra/docker-compose.yml up -d postgres kafka kafka-init
docker compose -f infra/docker-compose.yml up -d collector processing
docker compose -f infra/docker-compose.yml exec collector bluesky-collector db migrate
docker compose -f infra/docker-compose.yml exec processing python -m bluesky_processing prepare-kafka
```

Chờ PostgreSQL và Kafka sẵn sàng trước khi chạy migration. `prepare-kafka` tải/kiểm tra connector theo lockfile và chính sách audit đã có. Migration SQL của collector được copy vào image và mount tại `/app/migrations`.

Kiểm tra job đã có trước khi tạo job mới:

```powershell
docker compose -f infra/docker-compose.yml exec collector bluesky-collector job list
```

Nếu chưa có job phù hợp, tạo một lần:

```powershell
docker compose -f infra/docker-compose.yml exec collector bluesky-collector job create-realtime --name processing-realtime-create --collections app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost --kinds commit --operations create --topic bsky.raw.jetstream.live
```

Worker nhận job realtime đang chờ trong PostgreSQL; pause các job cũ không phù hợp trước khi demo. Không cần API key cho luồng realtime này.

## C. Chạy realtime

Tự chạy processing trước vì query mới mặc định đọc từ `latest`. Chờ query bắt đầu đọc Kafka, rồi chạy worker collector ở terminal khác. Log hiển thị ngay trong terminal đang chạy command:

```powershell
docker compose -f infra/docker-compose.yml exec processing python -m bluesky_processing stream-bronze
```

```powershell
docker compose -f infra/docker-compose.yml exec collector bluesky-collector worker run --types realtime --concurrency 1
```

Collector kết nối `kafka:9092` và `postgres:5432`. Processing đọc topic `bsky.raw.jetstream.live`, xử lý micro-batch không có khoảng chờ trigger cố định, ghi Bronze vào `processing/data` và giữ checkpoint khi restart. Không chạy hai query trên cùng output/checkpoint.

Kafka UI và ClickHouse bật riêng khi cần:

```powershell
docker compose -f infra/docker-compose.yml up -d kafka-ui clickhouse
```

## D. Terminal và dừng dịch vụ

Mở shell trong container đang chạy:

```powershell
docker compose -f infra/docker-compose.yml exec collector sh
docker compose -f infra/docker-compose.yml exec processing bash
```

Chạy lệnh riêng mà không cần mở shell:

```powershell
docker compose -f infra/docker-compose.yml exec collector bluesky-collector job list
docker compose -f infra/docker-compose.yml exec processing python -m bluesky_processing inspect-bronze
docker compose -f infra/docker-compose.yml exec processing python -m pytest tests -q -p no:cacheprovider
```

Chạy test Spark với container tạm sau khi dừng stream, nếu cần kiểm chứng Linux:

```powershell
docker compose -f infra/docker-compose.yml stop processing
docker compose -f infra/docker-compose.yml run --rm --no-deps --entrypoint python -e PROCESSING_SPARK_TESTS=1 processing -m pytest tests -q -p no:cacheprovider
```

Muốn mở container tạm để thao tác thủ công:

```powershell
docker compose -f infra/docker-compose.yml run --rm --no-deps --entrypoint sh collector
docker compose -f infra/docker-compose.yml run --rm --no-deps --entrypoint bash processing
```

Dừng riêng ứng dụng, giữ hạ tầng và dữ liệu:

```powershell
docker compose -f infra/docker-compose.yml stop collector processing
```

Đã kiểm tra cấu hình Compose và đường dẫn tĩnh. Chưa build/chạy image hoặc kiểm chứng end-to-end. Cấu hình F5 attach debugger không nằm trong bước Compose này.
