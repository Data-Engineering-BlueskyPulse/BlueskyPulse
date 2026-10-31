# Tài Liệu Thiết Kế BlueskyPulse — ClickHouse runtime

**Phiên bản:** 1.0.0

**Ngày cập nhật:** 2026-10-31

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Schema hiện tại](#a-schema-hiện-tại)
- [B. Khởi tạo](#b-khởi-tạo)

## Lịch sử thay đổi

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| 1.0.0 | 2026-10-31 | Triển khai post_changes nhận dữ liệu chuẩn hóa trực tiếp từ Kafka/Spark. |

## A. Schema hiện tại

[001_normalized_tables.sql](migrations/001_normalized_tables.sql) tạo `post_changes` bằng MergeTree, khóa sắp xếp `(record_uri, event_time)`. Schema giữ field nghiệp vụ theo [thiết kế phục vụ](../docs/04_serving_vi.md) và metadata source/sequence/Kafka/tiếp nhận để truy vết về raw Bronze. Các mốc thời gian dùng `DateTime64(6, 'UTC')`, giữ microsecond.

Spark chuẩn hóa Kafka micro-batch trong bộ nhớ rồi insert synchronous `JSONEachRow`; không đọc/ghi Silver Parquet. `non_replicated_deduplication_window=10000` cho phép nhận diện lại token của run/batch/chunk khi retry; không phải unique constraint hay dedup sự kiện nghiệp vụ vô hạn. Rollup BR1–BR6, `interaction_changes` và `post_watchlist_checks` chưa triển khai.

## B. Khởi tạo

Compose mount migration read-only vào container processing. Database lấy từ cấu hình Compose; khởi tạo bảng sau khi ClickHouse healthy:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml up -d clickhouse processing
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
```

Lệnh dùng `CREATE TABLE IF NOT EXISTS`, không sửa bảng cũ có schema khác. Xem [hướng dẫn processing](../processing/README.md#f2-chạy-bằng-docker-compose) để chạy mới từ latest hoặc tiếp tục checkpoint.
