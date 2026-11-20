# Processing thay thế bằng Apache Flink

`processing_alt` chạy hai job PyFlink DataStream với các hợp đồng dữ liệu của
[`processing/`](../processing/README.md).

| Job | Luồng |
| --- | --- |
| `stream` | Kafka raw → chuẩn hóa từng sự kiện → Bronze Parquet và ClickHouse. Bài đích được tra qua Hazelcast hoặc AppView. Tương tác đã bổ sung metadata được publish vào Kafka. |
| `stream-interactions` | Kafka tương tác → kiểm tra payload → ghi `interaction_changes` trong ClickHouse. |

Hai job dùng lại bộ chuẩn hóa nội dung, luật hashtag/topic/watchlist, cache,
AppView client, producer tương tác, ClickHouse writer và SQL migrations của
luồng Spark. CLI quản trị và adapter ghi từng dòng nằm trong `processing_alt/`.
Bronze giữ raw bytes, key, headers, timestamp và Kafka offset.
`event_time` lấy theo `record.createdAt` và `ingest_time` lấy từ collector envelope.
ClickHouse tiếp tục dùng các materialized view hiện có cho BR1–BR6 và các bảng đối soát.

Flink đọc sự kiện liên tục. Bộ đệm ghi xả khi đủ
`PROCESSING_ALT_CLICKHOUSE_BATCH_ROWS` dòng hoặc khi đến
`PROCESSING_ALT_FLINK_FLUSH_INTERVAL_MS` kể từ dòng đầu tiên. Cấu hình mặc định
lần lượt là 1.000 dòng và 1 giây. Luồng raw ghi xong Bronze của nhóm trước khi
ghi dữ liệu chuẩn hóa. Mỗi nhóm giữ một snapshot cấu hình để dùng lại khi retry.
Nhóm tương tác thiếu metadata giữ giới hạn 25 URI, 1.000 dòng hoặc 60 giây như
luồng chính. Flink song song hóa việc đọc Kafka và dùng một operator ghi cho
mỗi job, giữ một buffer enrichment và giới hạn gọi AppView chung.

## Chạy với Compose

Từ thư mục gốc của repo, dùng `.env` theo cấu hình hạ tầng của dự án.

```bash
ALT=(docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.processing-alt.yml)
"${ALT[@]}" up -d --wait postgres kafka clickhouse hazelcast
"${ALT[@]}" run --rm kafka-init
"${ALT[@]}" build processing-alt
"${ALT[@]}" run --rm processing-alt prepare-kafka
"${ALT[@]}" run --rm processing-alt init-postgres
"${ALT[@]}" run --rm processing-alt init-clickhouse
"${ALT[@]}" up -d processing-alt-sink processing-alt-stream
"${ALT[@]}" logs -f processing-alt-sink processing-alt-stream
```

Sau khi log source có `query_id`, phát các Kafka event mới hoặc khởi chạy
collector. Lần chạy mới của source bắt đầu ở cuối raw topic. Lần chạy mới
của sink đọc từ đầu enriched topic còn lưu trên Kafka.

Đầu ra mặc định dùng ClickHouse database `bluesky_alt`, Kafka topic
`bsky.enriched.interactions.flink`, Hazelcast map `post-metadata-flink` và
volume Compose `processing-alt-data`. `prepare-kafka` tạo enriched topic.
Nếu dùng raw topic tùy chỉnh, tạo topic đó trên Kafka và đặt
`KAFKA_TOPIC_LIVE` khớp với collector. Nếu dùng tài khoản ClickHouse giới
hạn quyền, quản trị viên cần cấp quyền trên database đích và tạo database
trước khi chạy migrations.

PostgreSQL mặc định dùng các bảng cấu hình và hai tên heartbeat của luồng chính.
Khi chạy đồng thời Spark và Flink, dùng `PROCESSING_ALT_POSTGRES_DSN` trỏ tới
PostgreSQL database riêng đã được seed cùng cấu hình để hai engine có heartbeat
riêng. Khi dùng Flink với backend, cấu hình `APP_CLICKHOUSE_DB` theo database đích.

```bash
"${ALT[@]}" run --rm processing-alt check-flink
"${ALT[@]}" run --rm processing-alt inspect-bronze
"${ALT[@]}" run --rm processing-alt check-counters
"${ALT[@]}" stop processing-alt-stream processing-alt-sink
```

## Checkpoint

`--checkpoint` tiếp tục run gần nhất từ Flink checkpoint hoặc savepoint trong
volume. Hai job dùng các checkpoint root riêng. SIGTERM yêu cầu Flink tạo
savepoint giữ offsets, timer và các dòng đang chờ ghi. Chế độ
`--available-now` đọc tới các offset đã chốt cho lượt đó rồi thoát. Dùng
checkpoint root riêng khi chạy chế độ giới hạn offsets và chế độ live. Khi
một lượt giới hạn hoàn tất, điểm bắt đầu mới là offsets cuối của lượt đó.

Các ghi HTTP dùng token theo nhóm tọa độ Kafka để xử lý retry cùng nhóm.
Khi lỗi tiến trình làm sự kiện được replay và chia nhóm khác, kết quả có thể
được ghi lặp. Buffer tương tác thiếu metadata vẫn nằm trong bộ nhớ như luồng
chính. Sink tương tác bỏ message sai hợp đồng và ghi log khi insert thất bại.

Chạy kiểm thử tích hợp bằng `PROCESSING_ALT_LIVE_TESTS=1 python -m pytest
processing_alt/tests` trong môi trường có PyFlink, connector và các dịch vụ
trên. Đặt `PYTHONPATH=processing_alt/src:processing/src` khi chạy từ source và
`PROCESSING_ALT_FLINK_CONNECTOR_DIR` trỏ tới hai JAR được tạo trong Dockerfile.
Bộ kiểm thử dùng AppView fixture cục bộ.
