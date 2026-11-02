# Tài Liệu Thiết Kế BlueskyPulse — ClickHouse runtime

**Phiên bản:** 1.5.0

**Ngày cập nhật:** 2026-11-02

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Schema hiện tại](#a-schema-hiện-tại)
- [B. Khởi tạo](#b-khởi-tạo)
- [C. Rollup hashtag BR1](#c-rollup-hashtag-br1)
- [D. Rollup topic BR1](#d-rollup-topic-br1)
- [E. Watchlist BR2](#e-watchlist-br2)
- [F. Tương tác đã enrichment](#f-tương-tác-đã-enrichment)

## Lịch sử thay đổi

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| 1.5.0 | 2026-11-02 | Gom ba bảng normalized vào 001, tách rollup 002–004; bỏ metadata collector/Kafka khỏi Silver và thêm lệnh nâng cấp schema cũ. |
| 1.4.0 | 2026-11-02 | Migration 005 nhận tương tác đủ metadata từ worker enrichment, retry theo outbox token. |
| 1.3.0 | 2026-11-02 | Thêm post_watchlist_checks và rollup mention mới BR2, migration 004. |
| 1.2.0 | 2026-11-02 | Thêm topic_minute/hour và hai MV BR1, init chạy migration 003. |
| 1.1.0 | 2026-11-02 | Thêm rollup hashtag BR1 phút/giờ từ Silver đã lọc theo dõi; init chạy cả 001/002. |
| 1.0.0 | 2026-10-31 | Triển khai post_changes nhận dữ liệu chuẩn hóa trực tiếp từ Kafka/Spark. |

## A. Schema hiện tại

[001_normalized_tables.sql](migrations/001_normalized_tables.sql) tạo ba bảng normalized thấp nhất: `post_changes`, `interaction_changes` và `post_watchlist_checks`. Các file `002–004` chỉ tạo rollup/materialized view. Schema normalized chỉ giữ field nghiệp vụ theo [thiết kế phục vụ](../docs/04_serving_vi.md); metadata collector/Kafka và giờ xử lý nằm trong Bronze hoặc state nội bộ. Các mốc thời gian dùng `DateTime64(6, 'UTC')`, giữ microsecond. `post_changes` có khóa sắp xếp `(record_uri, event_time)`; không đổi kiểu field nghiệp vụ, khóa hoặc cửa sổ dedup.

Spark chuẩn hóa Kafka micro-batch trong bộ nhớ rồi insert synchronous `JSONEachRow`; không đọc/ghi Silver Parquet. `non_replicated_deduplication_window=10000` cho phép nhận diện lại token của run/batch/chunk khi retry; không phải unique constraint hay dedup sự kiện nghiệp vụ vô hạn. `002_tag_rollups.sql` thêm `tag_minute/hour` và hai MV BR1. Rollup `tag_minute/hour` cũng giữ cửa sổ dedup 10000; writer bật dedup MV để retry không tăng state. Nhánh topic BR1 đã có tại D; BR2 đã có ở E; interaction_changes đã có ở F; rollup BR3–BR6 chưa triển khai. `post_changes.hashtags` mới chỉ giữ hashtag theo dõi đã lọc trong processing, không phải toàn bộ nhãn nguồn; Bronze vẫn giữ nguyên. Chỉ tạo MV không tự tổng hợp Silver đã tồn tại trước đó.

## B. Khởi tạo

Compose mount migration read-only vào container processing. Database lấy từ cấu hình Compose; khởi tạo ba bảng normalized và rollup hashtag/topic/watchlist sau khi ClickHouse healthy:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml up -d clickhouse processing
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
```

Lệnh dùng `CREATE TABLE IF NOT EXISTS`, không sửa bảng cũ có schema khác. Xem [hướng dẫn processing](../processing/README.md#f2-chạy-bằng-docker-compose) để chạy mới từ latest hoặc tiếp tục checkpoint.

Với database có schema cũ, dừng process `stream` và `enrich-pending`, cập nhật source/image, chạy init để tạo bảng còn thiếu rồi nâng cấp:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing migrate-clickhouse
```

Lệnh nâng cấp chạy [upgrades/001_remove_ingestion_metadata.sql](migrations/upgrades/001_remove_ingestion_metadata.sql), dùng `ALTER TABLE ... DROP COLUMN IF EXISTS`, chạy lại được. Không drop/recreate bảng, không tính lại rollup hay xóa dòng nghiệp vụ. Hai ALTER độc lập; nếu lỗi giữa chừng, sửa nguyên nhân rồi chạy lại trước khi mở writers.

- `post_changes` bỏ `source`, `ingest_mode`, `job_id`, `source_seq`, `source_time`, `source_witnessed_at`, `collector_ingest_time`, `kafka_topic`, `kafka_partition`, `kafka_offset`, `kafka_timestamp`, `ingested_at`.
- `interaction_changes` bỏ `kafka_topic`, `kafka_partition`, `kafka_offset`.
- Giữ `source_record_uri`: đây là URI record nghiệp vụ tạo tương tác, cần phân biệt với URI bài đích. Giữ `post_created_at` và `subject_created_at` theo contract thời gian.

Bronze giữ nguyên raw và metadata. Spark/state vẫn giữ tọa độ Kafka để sắp chunk và nhận diện hàng chờ; writer không gửi chúng sang Silver. Outbox cũ được chiếu về field nghiệp vụ lúc gửi, giữ token retry và payload lưu trên đĩa. Pipeline version vẫn là 5: không thay offset, thứ tự/chunk, snapshot hoặc binding; tiếp tục checkpoint hiện có sau khi nâng cấp, không tạo run mới để replay.

## C. Rollup hashtag BR1

[002_tag_rollups.sql](migrations/002_tag_rollups.sql) tạo bảng AggregatingMergeTree theo `(tag, bucket_time)`, partition ngày UTC, chưa có TTL/index phụ. State `sum(UInt64)` đếm một post-create cho mỗi nhãn đã được chuẩn hóa/loại trùng. `mv_tag_minute` đọc `post_changes`; `mv_tag_hour` gộp state từ phút lên giờ. Các mảng rỗng không sinh dòng nhưng post vẫn tồn tại ở Silver. PostgreSQL và snapshot quyết định nhãn hợp lệ trước insert, MV không tự đọc cấu hình.

Tạo hai bảng, MV giờ rồi MV phút trước khi nạp dữ liệu mới. Bỏ qua update/delete theo phạm vi create-only; không tự cộng lại dữ liệu cũ. Replay khác run vẫn có thể tăng số đếm; chưa bảo đảm exactly-once hoặc tự phục hồi mọi lỗi một phần của chuỗi MV.

```sql
SELECT tag, bucket_time, sumMerge(post_count_state) AS new_posts
FROM tag_hour
GROUP BY tag, bucket_time
ORDER BY tag, bucket_time;
```

## D. Rollup topic BR1

[003_topic_rollups.sql](migrations/003_topic_rollups.sql) tạo topic_minute/hour bằng AggregatingMergeTree theo `(topic_id,bucket_time)`, partition ngày UTC, chưa có TTL/index phụ. mv_topic_minute mở topic_ids của post-create; mv_topic_hour gộp state phút lên giờ. Cả hai bảng giữ cửa sổ dedup 10000 để hỗ trợ retry cùng token của writer, không phải dedup nghiệp vụ cross-run.

Topic được processing gắn từ dictionary/text/hashtag đầy đủ trước khi lọc hashtag Silver; MV không đọc PostgreSQL hoặc tự khớp lại nội dung. Một post thuộc nhiều topic đóng góp cho từng topic; không cộng các topic để suy tổng toàn tập. Mảng topic rỗng không tạo dòng rollup và không làm mất post Silver. init-clickhouse chạy 001/002/003 theo thứ tự, không tự tính lại lịch sử hoặc sửa bảng cũ có schema khác.

```sql
SELECT topic_id, bucket_time, sumMerge(post_count_state) AS new_posts
FROM topic_hour
GROUP BY topic_id, bucket_time
ORDER BY topic_id, bucket_time;
```


## E. Watchlist BR2

[001_normalized_tables.sql](migrations/001_normalized_tables.sql) tạo bảng Silver `post_watchlist_checks` theo contract 04/A; [004_watchlist_rollups.sql](migrations/004_watchlist_rollups.sql) chỉ tạo rollup và MV BR2:

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| record_uri | String | URI post nguồn. |
| operation | LowCardinality(String) | create theo phạm vi collector/processing. |
| event_time | DateTime64(6, UTC) | record.createdAt của post, giữ microsecond. |
| matches | Array(Tuple(watchlist_id String, matched_keywords Array(String))) | Mỗi watchlist tối đa một phần tử, giữ các keyword khớp đã loại trùng. |

MergeTree ORDER BY (record_uri,event_time) phục vụ đọc cùng bài; không phải unique constraint. Chưa có partition/TTL/index phụ cho bảng checks, tương ứng thiết kế 04/A. Hai bảng watchlist_minute/hour dùng AggregatingMergeTree theo (watchlist_id,bucket_time), partition ngày UTC; chưa có TTL/index phụ. Field mention_count_state là AggregateFunction(sum, UInt64); MV mở matches một lần để đếm mỗi bài/watchlist một mention, không mở từng keyword.

Cả Silver checks và hai bảng rollup có non_replicated_deduplication_window=10000; writer dùng token ổn định và bật dependent MV dedup. Các insert post/checks riêng biệt, không transaction chung; retry có giới hạn cửa sổ, không thay thế dedup nghiệp vụ cross-run. Init không tự tính lại lịch sử. SQL query ở [processing/K](../processing/README.md#k-watchlist-và-mention-mới-br2); chưa có baseline hoặc cảnh báo BR2.


## F. Tương tác đã enrichment

[001_normalized_tables.sql](migrations/001_normalized_tables.sql) tạo MergeTree `interaction_changes` nhận dữ liệu đủ metadata từ worker, không ghi URI thiếu bài đích vào bảng này. event_time giữ record.createdAt của like/repost hoặc post chứa reply/quote, subject_created_at là giờ tạo bài đích. Hai timestamp DateTime64(6, UTC).

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| source_record_uri | String | URI record tạo tương tác. |
| operation / interaction_type | LowCardinality(String) | create; like/repost/reply/quote. |
| actor_did / subject_uri | String | Người tương tác và URI bài đích. |
| event_time | DateTime64(6, UTC) | Giờ tạo hoạt động nguồn. |
| subject_author_did / subject_text | String | Tác giả/text bài đích từ snapshot chuẩn. |
| subject_created_at | DateTime64(6, UTC) | Giờ tạo bài đích, không thay event_time. |
| subject_lang | LowCardinality(String) | Ngôn ngữ chuẩn hóa, có thể unknown. |
| subject_hashtags / subject_topic_ids | Array(String) | Nhãn theo dõi tại event_time và topic từ metadata đầy đủ trước lọc. |

ORDER BY (source_record_uri,interaction_type,event_time) phục vụ đọc cùng nguồn/quan hệ, không phải unique constraint; chưa partition/TTL/index phụ. Dedup window 10000 hỗ trợ token chunk bền từ outbox, không dedup nghiệp vụ vô hạn. Ghi Silver và ack outbox không cùng transaction; retry giữ đúng token/nội dung sau mất phản hồi. Chưa có MV/rollup BR3–BR6. Hướng dẫn worker và trạng thái pending tại [processing/L](../processing/README.md#l-tương-tác-và-enrichment-l4).
