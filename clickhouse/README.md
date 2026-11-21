# Tài Liệu Thiết Kế BlueskyPulse — ClickHouse runtime

**Phiên bản:** 2.2.1

**Ngày cập nhật:** 2026-11-16

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Schema hiện tại](#a-schema-hiện-tại)
- [B. Khởi tạo](#b-khởi-tạo)
- [C. Rollup hashtag BR1](#c-rollup-hashtag-br1)
- [D. Rollup topic BR1](#d-rollup-topic-br1)
- [E. Watchlist BR2](#e-watchlist-br2)
- [F. Tương tác đã enrichment](#f-tương-tác-đã-enrichment)
- [G. Rollup và xếp hạng BR3](#g-rollup-và-xếp-hạng-br3)
- [H. Thống kê ngôn ngữ BR4](#h-thống-kê-ngôn-ngữ-br4)
- [I. SQL dữ liệu hoạt động BR5](#i-sql-dữ-liệu-hoạt-động-br5)
- [J. Tác giả và topic BR6](#j-tác-giả-và-topic-br6)
- [K. Counter đối soát theo giờ thu thập](#k-counter-đối-soát-theo-giờ-thu-thập)
- [L. Index cho bài làm căn cứ BR1](#l-index-cho-bài-làm-căn-cứ-br1)

## Lịch sử thay đổi

| Phiên bản | Ngày | Nội dung |
|---|---|---|
| 2.2.1 | 2026-11-16 | Đổi ORDER BY interaction_changes sang (event_time, subject_uri, interaction_type). |
| 2.2.0 | 2026-11-16 | Thêm ingest_time vào normalized; counter qua MV 009, bật/tắt runtime bằng ATTACH/DETACH PERMANENTLY. |
| 2.1.0 | 2026-11-16 | Đổi khóa post/watchlist sang event_time trước; thêm ba counter ingestion bật/tắt qua env, migration 008. |
| 2.0.1 | 2026-11-10 | Đồng bộ hai đường ghi CH, hashtag enabled theo snapshot batch và giới hạn lỗi sink; schema/MV không đổi. |
| 1.9.0 | 2026-11-03 | Migration 007 thêm hai bảng/ba MV BR6, distinct người tương tác và SQL xếp hạng/diễn biến; loại self riêng BR6. |
| 1.8.0 | 2026-11-03 | Bốn query BR5 dùng lại rollup, kiểm chứng grain giờ/phút; không thêm bảng/MV, tính heatmap/xếp hạng để backend. |
| 1.7.0 | 2026-11-03 | Migration 006 thêm sáu bảng/chín MV BR4; SQL so sánh ngôn ngữ, topic, Top hashtag và diễn biến giờ. |
| 1.6.0 | 2026-11-03 | Thêm migration 005 rollup tương tác BR3 và SQL Top N theo bài/hashtag/topic; init tạo đủ sáu bảng/sáu MV. |
| 1.5.0 | 2026-11-02 | Gom ba bảng normalized vào 001, tách rollup 002–004; bỏ metadata collector/Kafka khỏi Silver và thêm lệnh nâng cấp schema cũ. |
| 1.4.0 | 2026-11-02 | Migration 005 nhận tương tác đủ metadata từ worker enrichment, retry theo outbox token. |
| 1.3.0 | 2026-11-02 | Thêm post_watchlist_checks và rollup mention mới BR2, migration 004. |
| 1.2.0 | 2026-11-02 | Thêm topic_minute/hour và hai MV BR1, init chạy migration 003. |
| 1.1.0 | 2026-11-02 | Thêm rollup hashtag BR1 phút/giờ từ Silver đã lọc theo dõi; init chạy cả 001/002. |
| 1.0.0 | 2026-10-31 | Triển khai post_changes nhận dữ liệu chuẩn hóa trực tiếp từ Kafka/Spark. |

## A. Schema hiện tại

[001_normalized_tables.sql](migrations/001_normalized_tables.sql) tạo ba bảng normalized thấp nhất: `post_changes`, `interaction_changes` và `post_watchlist_checks`. Các file `002–007` chỉ tạo rollup/materialized view. Schema normalized giữ field nghiệp vụ và ingest_time để đối soát theo [thiết kế phục vụ](../docs/04_serving_vi.md); metadata collector/Kafka khác và giờ xử lý nằm trong Bronze hoặc state nội bộ. Các mốc thời gian dùng `DateTime64(6, 'UTC')`, giữ microsecond. `post_changes` và `post_watchlist_checks` có khóa sắp xếp `(event_time, record_uri)`; `interaction_changes` dùng `(event_time, subject_uri, interaction_type)`. Kiểu field nghiệp vụ và cửa sổ dedup giữ nguyên.

Spark nguồn chuẩn hóa raw micro-batch rồi insert post/watchlist; buffer Python publish interaction đã enrich lên Kafka để Spark sink riêng ghi CH. Cả hai đường ghi dùng synchronous `JSONEachRow`; không đọc/ghi Silver Parquet. `non_replicated_deduplication_window=10000` cho phép nhận diện lại token của run/batch/chunk khi retry; không phải unique constraint hay dedup sự kiện nghiệp vụ vô hạn. `002_tag_rollups.sql` thêm `tag_minute/hour` và hai MV BR1. Rollup `tag_minute/hour` cũng giữ cửa sổ dedup 10000; writer bật dedup MV để retry không tăng state. Nhánh topic BR1 đã có tại D; BR2 đã có ở E; interaction_changes đã có ở F; rollup BR3 đã có ở G; BR4 đã có ở H; SQL BR5 đã có ở I; rollup/query BR6 đã có ở J; phần tính toán BR5 phía backend chưa triển khai. `post_changes.hashtags` mới chỉ giữ hashtag theo dõi đã lọc trong processing, không phải toàn bộ nhãn nguồn; Bronze vẫn giữ nguyên. Chỉ tạo MV không tự tổng hợp Silver đã tồn tại trước đó.

## B. Khởi tạo

Compose mount migration read-only vào container processing. Database lấy từ cấu hình Compose; khởi tạo ba bảng normalized, rollup BR1–BR4/BR6 ở 001–007, ba bảng counter ở 008, ba MV tùy chọn ở 009 và index phụ của `post_changes` ở 010 sau khi ClickHouse healthy (BR5 dùng lại rollup, không thêm migration):

```powershell
docker compose --env-file .env -f infra/docker-compose.yml up -d clickhouse processing
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
```

Lệnh dùng `CREATE TABLE IF NOT EXISTS`, không sửa bảng cũ có schema khác. Xem [hướng dẫn processing](../processing/README.md#f2-chạy-bằng-docker-compose) để chạy mới từ latest hoặc tiếp tục checkpoint.

Với database có schema cũ, dừng process `stream` và `stream-interactions`, cập nhật source/image, chạy init để tạo bảng còn thiếu rồi nâng cấp:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing migrate-clickhouse
```

Lệnh nâng cấp chạy [upgrades/001_remove_ingestion_metadata.sql](migrations/upgrades/001_remove_ingestion_metadata.sql) và [upgrades/002_add_ingest_time.sql](migrations/upgrades/002_add_ingest_time.sql), rồi bảo đảm bảng counter/MV đã tồn tại. ALTER chạy lại được. Dòng lịch sử chưa biết ingest_time nhận mặc định Unix epoch, không lấy giờ migration thay giờ collector và không tự backfill counter. Không drop/recreate bảng, không tính lại rollup hay xóa dòng nghiệp vụ. Hai ALTER độc lập; nếu lỗi giữa chừng, sửa nguyên nhân rồi chạy lại trước khi mở writers.

- `post_changes` bỏ `source`, `ingest_mode`, `job_id`, `source_seq`, `source_time`, `source_witnessed_at`, `collector_ingest_time`, `kafka_topic`, `kafka_partition`, `kafka_offset`, `kafka_timestamp`, `ingested_at`.
- `interaction_changes` bỏ `kafka_topic`, `kafka_partition`, `kafka_offset`.
- Giữ `source_record_uri`: đây là URI record nghiệp vụ tạo tương tác, cần phân biệt với URI bài đích. Giữ `post_created_at` và `subject_created_at` theo contract thời gian.

Bronze giữ raw Kafka và metadata tiếp nhận. Writer gửi cột nghiệp vụ và ingest_time vào CH; không gửi Kafka offset hoặc giờ xử lý. Runtime mới dùng Hazelcast và Kafka enriched topic, manifest pipeline version 6; không có SQLite/outbox hay migration dữ liệu cũ trong phạm vi demo. Script nâng schema CH phía trên là công cụ độc lập đã có, không phải bước chuyển đổi bắt buộc cho luồng mới.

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

Topic được processing gắn từ dictionary/text/hashtag đầy đủ trước khi lọc hashtag Silver; MV không đọc PostgreSQL hoặc tự khớp lại nội dung. Một post thuộc nhiều topic đóng góp cho từng topic; không cộng các topic để suy tổng toàn tập. Mảng topic rỗng không tạo dòng rollup và không làm mất post Silver. init-clickhouse chạy 001–010 theo thứ tự, không tự tính lại lịch sử hoặc sửa bảng cũ có schema khác.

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

[001_normalized_tables.sql](migrations/001_normalized_tables.sql) tạo MergeTree `interaction_changes` nhận dữ liệu đủ metadata từ Spark sink Kafka kết quả, không ghi URI thiếu bài đích vào bảng này. event_time giữ record.createdAt của like/repost hoặc post chứa reply/quote, subject_created_at là giờ tạo bài đích. Hai timestamp DateTime64(6, UTC).

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| source_record_uri | String | URI record tạo tương tác. |
| operation / interaction_type | LowCardinality(String) | create; like/repost/reply/quote. |
| actor_did / subject_uri | String | Người tương tác và URI bài đích. |
| event_time | DateTime64(6, UTC) | Giờ tạo hoạt động nguồn. |
| subject_author_did / subject_text | String | Tác giả/text bài đích từ snapshot chuẩn. |
| subject_created_at | DateTime64(6, UTC) | Giờ tạo bài đích, không thay event_time. |
| subject_lang | LowCardinality(String) | Ngôn ngữ chuẩn hóa, có thể unknown. |
| subject_hashtags / subject_topic_ids | Array(String) | Hashtag giữ theo tập enabled trong snapshot batch nguồn, không xét event_time/interval; topic từ metadata đầy đủ trước lọc. |

ORDER BY (event_time,subject_uri,interaction_type) ưu tiên đọc khoảng thời gian, rồi bài đích và loại quan hệ; không phải unique constraint. Sink Kafka kết quả gửi chunk tối đa 1.000, token run/batch/chunk và dedup window 10.000 block. urllib không retry native: insert interaction lỗi được log/bỏ để checkpoint tiến tiếp. Không có ack/outbox SQLite. Chi tiết tại [processing/L](../processing/README.md#l-tương-tác-và-enrichment-l4).


## G. Rollup và xếp hạng BR3

[005_interaction_rollups.sql](migrations/005_interaction_rollups.sql) tạo các bảng/MV dưới đây. Tên migration 005 cũ cho bảng `interaction_changes` đã được thay bằng normalized 001; 005 hiện tại chỉ chứa rollup.

| Phạm vi | Bảng phút | Bảng giờ |
|---|---|---|
| Theo bài | post_interaction_minute | post_interaction_hour |
| Theo bài và hashtag | post_interaction_by_hashtag_minute | post_interaction_by_hashtag_hour |
| Theo bài và topic | post_interaction_by_topic_minute | post_interaction_by_topic_hour |

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| subject_uri | String | URI bài nhận tương tác. |
| interaction_type | LowCardinality(String) | like/repost/reply/quote, giữ riêng trong khóa. |
| bucket_time | DateTime(UTC) | Đầu phút/giờ của event_time hoạt động nguồn. |
| interaction_count_state | AggregateFunction(sum, UInt64) | State số tương tác create; đọc bằng sumMerge. |
| hashtag / topic_id | String | Chỉ có ở nhánh tương ứng; nhãn lấy từ metadata đích đã chuẩn hóa. |

Các bảng dùng AggregatingMergeTree, partition ngày UTC. ORDER BY là `(bucket_time, subject_uri, interaction_type)`; nhánh nhãn chèn `hashtag`/`topic_id` ngay sau bucket. Khóa phục vụ tổng hợp và lọc thời gian/nhãn, không bảo đảm unique sự kiện. Chưa có TTL/index phụ; dedup window 10000 hỗ trợ retry token trong giới hạn hiện tại.

Mỗi nhánh tạo bảng phút/giờ, MV giờ rồi MV phút. MV phút đọc `interaction_changes` có operation=create; MV giờ gộp state từ bảng phút. Self-engagement được tính; không dùng counter tích lũy AppView. Một tương tác có nhiều nhãn đóng góp riêng cho từng nhãn, không cộng các nhãn để suy tổng toàn tập. Nhãn rỗng chỉ đóng góp vào nhánh theo bài.

Chạy `init-clickhouse` khi writers đã dừng để tạo đầy đủ bảng/MV rồi mới ingest; không tự backfill interaction đã tồn tại. Không replay Kafka dưới run mới để bù rollup vì có thể cộng trùng normalized. Giới hạn retry/cross-run và lỗi một phần giống BR1/BR2; chưa có exactly-once cho toàn chuỗi.

SQL có tham số ở [br3_top_posts.sql](queries/br3_top_posts.sql), [br3_top_hashtag.sql](queries/br3_top_hashtag.sql), [br3_top_topic.sql](queries/br3_top_topic.sql). Cửa sổ UTC `[date_from,date_to)` căn phút, `top_n` UInt32; query nhãn thêm `hashtag` hoặc `topic_id`. Đổi bảng `_minute` sang `_hour` nếu hai biên căn giờ. Tính riêng bốn loại bằng `sumMergeIf`, score là tổng, sắp score giảm rồi URI tăng; chưa có API/UI.

```sql
SELECT subject_uri, interaction_type, bucket_time,
       sumMerge(interaction_count_state) AS interaction_count
FROM post_interaction_hour
GROUP BY subject_uri, interaction_type, bucket_time
ORDER BY bucket_time, subject_uri, interaction_type;
```

Kiểm chứng storage và Kafka xem [processing/M](../processing/README.md#m-rollup-tương-tác-và-xếp-hạng-br3).


## H. Thống kê ngôn ngữ BR4

[006_language_rollups.sql](migrations/006_language_rollups.sql) tạo ba cặp bảng phút/giờ: `language_*`, `language_topic_*`, `language_hashtag_*`. Mỗi nhánh có MV post-create, MV tương tác và MV từ phút lên giờ; tạo đủ bảng và MV giờ trước MV nguồn. Hai nguồn ghi độc lập, không JOIN. Chạy `init-clickhouse` khi writers dừng; không tự tổng hợp normalized đã tồn tại.

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| lang | LowCardinality(String) | Ngôn ngữ post/bài đích, thiếu ngôn ngữ đã biết về unknown. |
| bucket_time | DateTime(UTC) | Đầu phút/giờ theo event_time của hoạt động nguồn. |
| topic_id / hashtag | String | Chỉ có ở nhánh tương ứng. |
| new_post_count_state | AggregateFunction(sum, UInt64) | Số post-create; tương tác đóng góp 0. |
| active_post_count_state | AggregateFunction(uniqExact, String) | Tập URI bài mới hoặc nhận tương tác. |
| author_count_state | AggregateFunction(uniqExact, String) | DID tác giả các bài có hoạt động. |
| interaction_count_state | AggregateFunction(sum, UInt64) | Số like/repost/reply/quote, giữ self-engagement. |
| responded_post_count_state | AggregateFunction(uniqExact, Nullable(String)) | URI bài nhận reply/quote; NULL không đóng góp. |

Nhánh hashtag chỉ có lang, hashtag, bucket_time và active_post_count_state. Các bảng AggregatingMergeTree partition ngày UTC; ORDER BY lần lượt `(bucket_time,lang)`, `(bucket_time,topic_id,lang)`, `(bucket_time,lang,hashtag)`. Khóa phục vụ merge/truy vấn, không unique sự kiện. Dedup window 10000 như các rollup trước; chưa TTL/index phụ.

Đọc tổng bằng `sumMerge`, distinct bằng `uniqExactMerge` trên cả cửa sổ; tính tỷ lệ sau merge. Bài mới và bài có hoạt động khác nhau: bài L4 tạo từ lâu chỉ đóng góp tập hoạt động khi có tương tác hiện tại, không tăng số bài mới. Reply/quote nhiều lần cùng URI vẫn chỉ tính một bài có phản hồi trong cửa sổ.

SQL: [so sánh ngôn ngữ](queries/br4_compare_languages.sql), [so sánh trong topic](queries/br4_compare_topic_languages.sql), [Top hashtag](queries/br4_top_hashtags.sql), [diễn biến giờ](queries/br4_language_hourly.sql), [diễn biến giờ trong topic](queries/br4_topic_language_hourly.sql). Tham số và phạm vi kiểm chứng ở [processing/N](../processing/README.md#n-hoạt-động-theo-ngôn-ngữ-br4). API/UI và Top hashtag theo topic chưa triển khai; không thay kết quả topic bằng dữ liệu toàn tập.


## I. SQL dữ liệu hoạt động BR5

BR5 chỉ đọc các rollup hiện có, không có migration/bảng/MV mới. [Toàn tập](queries/br5_activity_all.sql) và [ngôn ngữ](queries/br5_activity_language.sql) đọc `language_hour`; [hashtag](queries/br5_activity_hashtag.sql) ghép `tag_hour` + `post_interaction_by_hashtag_hour`; [topic](queries/br5_activity_topic.sql) ghép `topic_hour` + `post_interaction_by_topic_hour`. Hai nhánh nhãn dùng UNION ALL và SUM theo bucket, giữ cả giờ chỉ có bài mới hoặc chỉ có tương tác. Không đọc kết quả Top N BR3 hoặc distinct bài có hoạt động BR4 để thay số bài mới.

Tham số UTC `date_from/date_to`, cửa sổ nửa mở căn giờ; thêm `lang`, `hashtag` hoặc `topic_id` tùy phạm vi. Kết quả gồm bucket_time/new_post_count/interaction_count; không tự tạo dòng 0 cho giờ thiếu. Có thể thay các bảng `_hour` bằng `_minute` khi cần gom giờ địa phương lệch nửa giờ/45 phút; kết quả khi đó là bucket phút, backend mới gom tiếp.

**Đã có SQL và kiểm thử; chưa có tính heatmap/xếp hạng BR5.** Kiểm tra tối thiểu 7 ngày, dữ liệu độ phủ, partial/zero/null, đổi timezone/DST và covered_occurrences sẽ làm ở backend/API. Không có nguồn độ phủ thì không tự kết luận query trống là giờ đầy đủ không hoạt động. Xem [processing/O](../processing/README.md#o-sql-dữ-liệu-hoạt-động-br5).


## J. Tác giả và topic BR6

[007_author_topic_rollups.sql](migrations/007_author_topic_rollups.sql) tạo hai bảng AggregatingMergeTree `author_topic_minute/hour`. Hai MV nguồn đọc post_changes và interaction_changes, một MV gộp state phút lên giờ. Tạo bảng và MV giờ trước hai MV nguồn; chạy init khi writers dừng, không tự backfill normalized cũ.

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| topic_id | String | Topic đã phân loại của post/bài đích. |
| author_did | String | Tác giả bài mới hoặc tác giả bài nhận tương tác. |
| bucket_time | DateTime(UTC) | Đầu phút/giờ theo event_time hoạt động nguồn. |
| new_post_count_state | AggregateFunction(sum, UInt64) | Số post-create; tương tác đóng góp 0. |
| interaction_count_state | AggregateFunction(sum, UInt64) | Số tương tác create của người khác; post đóng góp 0. |
| engager_count_state | AggregateFunction(uniqExact, Nullable(String)) | DID người tương tác distinct; nhánh post đóng góp NULL. |

Partition ngày UTC, ORDER BY `(bucket_time,topic_id,author_did)` phục vụ merge/truy vấn; không unique sự kiện. Dedup window 10000 hỗ trợ retry token trong cửa sổ, chưa dedup nghiệp vụ cross-run hoặc xử lý mọi lỗi một phần MV. Chưa TTL/index phụ.

Nhánh tương tác lọc operation=create và actor_did khác subject_author_did. Đây là loại self riêng BR6; không xóa self khỏi Silver hoặc thay BR3/BR4. Topic rỗng không sinh dòng, nhiều topic đóng góp riêng từng nhãn. Luôn sumMerge/uniqExactMerge trên cả cửa sổ; không cộng distinct từng bucket.

SQL Top tác giả theo [tương tác](queries/br6_top_authors_by_interactions.sql), [bài mới](queries/br6_top_authors_by_posts.sql), [người tương tác](queries/br6_top_authors_by_engagers.sql); [diễn biến giờ](queries/br6_author_hourly.sql). Tham số và kiểm chứng ở [processing/P](../processing/README.md#p-tác-giả-và-topic-br6). API/UI, metadata hồ sơ hiển thị và chỉ số trung bình mỗi bài chưa triển khai; không suy trung bình từ interaction_count/new_post_count.


## K. Counter đối soát theo giờ thu thập

[Migration 008](migrations/008_check_counters.sql) giữ ba bảng audit; [009](migrations/009_check_counter_views.sql) tạo ba MV projection 1–1 từ bảng normalized tương ứng. MV không có WHERE, GROUP BY hoặc POPULATE. Writer chỉ insert normalized kèm ingest_time, không gửi request counter riêng.

| Bảng counter | Field | ORDER BY |
|---|---|---|
| post_changes_check_counter | record_uri, operation, ingest_time | (ingest_time, record_uri) |
| interaction_changes_check_counter | source_record_uri, operation, interaction_type, ingest_time | (source_record_uri, interaction_type, ingest_time) |
| post_watchlist_checks_check_counter | record_uri, ingest_time | (ingest_time, record_uri) |

Ba bảng giữ MergeTree và dedup window 10000; chưa có partition/TTL/index phụ. Field ingest_time trong cả ba bảng gốc dùng DateTime64(6, 'UTC'), lấy từ collector qua Kafka, không dùng giờ insert hoặc giờ enrichment. Writer luôn truyền field này khi counter tắt. Kafka enriched cũ thiếu field bị log/bỏ như malformed input; không tự bù timestamp. Dữ liệu trước migration không phục dựng được giờ ingest: cột mới có mặc định Unix epoch, không tự tạo counter lịch sử.

Bật/tắt runtime bằng một lệnh, không cần restart writer:

```bash
python -m bluesky_processing check-counters --enable
python -m bluesky_processing check-counters --disable
python -m bluesky_processing check-counters
```

Trong container dùng tiền tố docker compose exec processing như mục B. Không có switch thì trả trạng thái attached/detached/missing của từng MV. Bật dùng ATTACH TABLE; tắt dùng DETACH TABLE ... PERMANENTLY SYNC, giữ metadata MV và toàn bộ dữ liệu counter. PERMANENTLY giữ tắt sau restart ClickHouse. Chạy lại cùng switch không đổi dữ liệu; không thao tác MV BR1–BR6.

PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED mặc định false, chỉ chọn trạng thái ban đầu khi init-clickhouse/migrate-clickhouse tạo MV còn thiếu. Init/migrate lại giữ trạng thái attached/detached đã có, không ghi đè bằng env. Ba thao tác không atomic cùng nhau; cần mốc chuyển đồng nhất thì dừng/drain writer. Cài migration lần đầu cũng cần dừng writer cũ để tránh writer trực tiếp và MV cùng ghi counter. Không đổi trạng thái giữa batch đang retry để backfill counter.

Tắt giữ số cũ; bật lại chỉ nhận insert tiếp theo, không tự bù giai đoạn tắt. Quyết định áp dụng theo lúc insert CH: backlog có ingest_time cũ vẫn được tính nếu ghi lúc bật. Không retry batch cũ chỉ để bổ sung counter sau đổi trạng thái; backfill cần đối soát riêng.

MV đồng bộ trên đường insert, không phải worker độc lập và không tạo transaction rollback chung. Lỗi MV có thể để lại dữ liệu một phần. Giữ token/run/batch/chunk và chính sách sink interaction log/bỏ rồi tiến checkpoint hiện có; không thêm retry hoặc bỏ qua lỗi MV. Counter là công cụ kiểm chứng, không bảo đảm exactly-once hoặc chứng nhận đủ dữ liệu Kafka.

[Query đối soát](queries/check_ingest_counts.sql) đếm dòng và distinct hoạt động trong [from,to) theo UTC ingestion. [So sánh normalized với MV](queries/check_ingest_vs_normalized.sql) kiểm tra projection 1–1 (delta = 0 khi MV attached suốt cửa sổ). Watchlist counter đếm post có match, không đếm số watchlist; reply/quote cùng post là hai hoạt động. Nếu MV bật cho toàn bộ cohort và đã xử lý xong, có thể đối chiếu trực tiếp projection cùng ingest_time giữa normalized và counter. Counter không đo input bị loại trước normalized; cần biết lịch bật/tắt và phạm vi nguồn khi so Kafka/Bronze.

Khóa interaction_changes là (event_time, subject_uri, interaction_type); source_record_uri vẫn giữ định danh hoạt động. Backend ranking đã dùng rollup phút/giờ; preview lọc subject_uri có thể đọc nhiều lịch sử. Đánh giá khóa subject_uri và giới hạn migration tại [review B.1](../docs/processing_backend_review_vi.md#b1-uri-nguồn-và-uri-bài-đích-của-br3). CREATE IF NOT EXISTS không tự thay khóa bảng đã tồn tại.

**Kiểm chứng MV 2026-11-16:** suite processing Linux đạt **193 passed, 1 deselected**, không skip; loại hai test pipeline_live khỏi lượt chạy và deselect audit script không có trong runtime image. ClickHouse 26.8.36.3/PostgreSQL riêng, Spark thật; đã test projection từng dòng cả ba cặp bảng, retry, migration và init lặp. Kiểm tra riêng restart CH xác nhận ba MV vẫn detached, CLI bật/tắt/bật lại đúng và không backfill. Dùng source mount chỉ đọc; bổ sung kafka-python đúng phiên bản pin vào thư mục tạm container, không đổi dependency repo. Chưa chạy lại Kafka end-to-end, backend/API/UI hoặc benchmark khóa.

**Kiểm chứng khóa interaction 2026-11-16:** 4 test schema, rollup tương tác và counter MV đạt **4 passed** trên ClickHouse 26.8.36.3 với database riêng. Xác nhận sorting_key mới, retry và counter projection. Chưa áp dụng vào database dự án; bảng đã tồn tại không tự đổi khóa qua CREATE IF NOT EXISTS.

## L. Index cho bài làm căn cứ BR1

Hai drawer "xem bài" (BR1 và watchlist) cần danh sách bài cụ thể nên đọc `post_changes` / `post_watchlist_checks`; tổng số trong drawer lấy từ rollup `tag_minute`/`topic_minute`/`watchlist_minute`, cùng con số với biểu đồ. [010_post_change_indexes.sql](migrations/010_post_change_indexes.sql) thêm hai skip index `bloom_filter` cho `post_changes.hashtags` và `post_changes.topic_ids`, để câu `has(hashtags, nhãn)` bỏ qua các khối không chứa nhãn. Migration chỉ thêm index, không đổi dữ liệu hay luồng ghi, và chạy lại được (`IF NOT EXISTS`). Kết quả query giống nhau khi có hoặc không có index.

Index chỉ áp dụng cho part ghi sau migration. Với dữ liệu đã có, chạy một lần (nền, tốn IO/CPU nên chọn giờ thấp điểm):

```sql
ALTER TABLE post_changes MATERIALIZE INDEX idx_hashtags;
ALTER TABLE post_changes MATERIALIZE INDEX idx_topic_ids;
```

Đo trên dữ liệu giả lập (3 triệu bài trong 7 ngày, ClickHouse 26.8 dùng một lần, cửa sổ một giờ, trang 20 bài): nhãn hiếm giảm từ 3,0 triệu dòng đọc xuống 0 đến 33 nghìn; nhãn chiếm 2–25% bài giảm khoảng một nửa; `count()` của nhãn phổ biến không giảm, vì vậy tổng được lấy từ rollup. Đây không phải benchmark trên dữ liệu thật; thứ tự `ORDER BY (record_uri, event_time)` khiến `event_time` không được tách theo khối, nên không có index theo thời gian.
