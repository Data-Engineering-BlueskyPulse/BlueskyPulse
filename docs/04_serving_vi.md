# Tài Liệu Thiết Kế BlueskyPulse — Bảng chuẩn hóa và MV rollup theo BR

**Phiên bản:** 4.2.1

**Ngày cập nhật:** 2026-11-16

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Đã triển khai normalized, rollup đếm BR1/BR2 và rollup/query xếp hạng BR3, thống kê ngôn ngữ/topic–ngôn ngữ BR4; SQL dữ liệu hoạt động BR5 đã có; rollup/query tác giả–topic BR6 đã có; tính heatmap/xếp hạng BR5 phía backend và các chỉ số/cảnh báo còn thiếu vẫn là thiết kế. Chưa benchmark.

Đọc tài liệu theo hai bước: **A xác định các bảng thấp nhất, mỗi bảng nhận một loại record chuẩn hóa trong file 03; B–G thiết kế riêng từng BR bằng chuỗi bảng nguồn → MV → bảng rollup → kết quả sử dụng**. Quy tắc cập nhật chung được đặt cuối ở H để không ngắt luồng đọc của từng BR.

Thiết kế giữ các quyết định hiện tại: chưa lọc chủ đề/watchlist trước khi lưu L1/L2, chưa chốt dedup hoặc thứ tự phiên bản, không đưa lại L3. Ngữ nghĩa đầu vào theo [file 03](03_processing_vi.md), câu hỏi nghiệp vụ theo [BR1–BR6](blueskypulse_business_data_vi.md#c-sáu-nghiệp-vụ-cốt-lõi).

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Các bảng thấp nhất — Mỗi bảng một loại record chuẩn hóa](#a-các-bảng-thấp-nhất--mỗi-bảng-một-loại-record-chuẩn-hóa)
  - [A.1. Counter theo giờ thu thập](#a1-counter-theo-giờ-thu-thập-tách-khỏi-dữ-liệu-nghiệp-vụ)
- [B. BR1 — Đếm post theo tag và topic ở mức phút và giờ](#b-br1--đếm-post-theo-tag-và-topic-ở-mức-phút-và-giờ)
- [C. BR2 — Tổng hợp mention của watchlist theo phút và giờ](#c-br2--tổng-hợp-mention-của-watchlist-theo-phút-và-giờ)
- [D. BR3 — Xếp hạng bài theo chủ đề và hashtag](#d-br3--xếp-hạng-bài-theo-chủ-đề-và-hashtag)
- [E. BR4 — So sánh hoạt động theo ngôn ngữ ở mức phút/giờ](#e-br4--so-sánh-hoạt-động-theo-ngôn-ngữ-ở-mức-phútgiờ)
- [F. BR5 — Dùng lại rollup để tìm khung giờ hoạt động cao điểm](#f-br5--dùng-lại-rollup-để-tìm-khung-giờ-hoạt-động-cao-điểm)
- [G. BR6 — Bài mới và tương tác mới theo tác giả, chủ đề](#g-br6--bài-mới-và-tương-tác-mới-theo-tác-giả-chủ-đề)
- [H. Cách cập nhật các bảng rollup](#h-cách-cập-nhật-các-bảng-rollup)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 4.2.1 | 2026-11-16 | Nhóm BlueskyPulse | Đổi khóa interaction_changes thành (event_time, subject_uri, interaction_type). |
| 4.2.0 | 2026-11-16 | Nhóm BlueskyPulse | Normalized lưu ingest_time; counter qua MV ATTACH/DETACH runtime, không writer riêng hoặc WHERE. |
| 4.1.0 | 2026-11-16 | Nhóm BlueskyPulse | Đổi khóa post/watchlist, thêm ba bảng counter ingestion tùy chọn và đối chiếu query backend. |
| 4.0.1 | 2026-11-10 | Nhóm BlueskyPulse | Giữ tám sơ đồ phục vụ; đồng bộ nguồn interaction qua Kafka sink, cache eviction và trạng thái triển khai rollup. |
| 4.0.0 | 2026-11-10 | Nhóm BlueskyPulse | Interaction qua Kafka sink, metadata Hazelcast, hashtag enabled không interval; schema/query giữ nguyên. |
| 3.17.0 | 2026-11-03 | Nhóm BlueskyPulse | Triển khai migration 007 BR6, loại self riêng nhánh tác giả, distinct người tương tác, SQL ranking/diễn biến và kiểm thử. |
| 3.16.0 | 2026-11-03 | Nhóm BlueskyPulse | Kiểm chứng SQL BR5 cho toàn tập/ngôn ngữ/hashtag/topic; phần tính heatmap, coverage và xếp hạng để backend/API. |
| 3.15.0 | 2026-11-03 | Nhóm BlueskyPulse | Triển khai migration 006 và query BR4 toàn tập/topic/ngôn ngữ–hashtag; distinct/tỷ lệ theo cửa sổ và diễn biến giờ. |
| 3.14.0 | 2026-11-03 | Nhóm BlueskyPulse | Triển khai migration 005 rollup BR3 phút/giờ theo bài/hashtag/topic, query Top N và kiểm thử storage/Kafka. |
| 3.13.0 | 2026-11-02 | Nhóm BlueskyPulse | Gom DDL ba bảng normalized vào 001, tách rollup 002–004; bỏ field Kafka/collector khỏi Silver, thêm nâng cấp database cũ. |
| 3.12.0 | 2026-11-02 | Nhóm BlueskyPulse | Ghi nhận migration 005 interaction_changes và worker enrichment đủ metadata; rollup tương tác chưa triển khai. |
| 3.11.0 | 2026-11-02 | Nhóm BlueskyPulse | Ghi nhận Silver checks và rollup watchlist BR2 migration 004 đã kiểm thử; baseline/cảnh báo vẫn chưa có. |
| 3.10.0 | 2026-11-02 | Nhóm BlueskyPulse | Ghi nhận runtime dictionary post và rollup topic BR1 qua migration 003; chưa hiện thực rollup các BR khác. |
| 3.9.0 | 2026-11-02 | Nhóm BlueskyPulse | Ghi nhận runtime lọc hashtag trước Silver và migration rollup hashtag BR1; topic vẫn dùng hashtag đầy đủ trước lọc. |
| 3.8.0 | 2026-11-02 | Nhóm BlueskyPulse | BR4 thêm rollup topic–ngôn ngữ, ba MV và query theo một topic; định nghĩa API/UI và giới hạn Top hashtag. |
| 3.7.0 | 2026-11-02 | Nhóm BlueskyPulse | Đồng bộ create-only với 03; BR2 đếm mention mới bằng state UInt64 và query cửa sổ, bỏ thêm/rút và số dư hiện hành. |
| 3.6.2 | 2026-10-31 | Nhóm BlueskyPulse | Silver được insert trực tiếp từ Kafka/Spark vào ClickHouse; chỉ archive raw Bronze, tham chiếu migration runtime của post_changes. |
| 3.6.1 | 2026-10-31 | Nhóm BlueskyPulse | Đồng bộ event_time create-only với file 03: dùng record.createdAt của hoạt động nguồn để gom bucket, tách khỏi các mốc nhận và xử lý. |
| 1.0.0 | 2026-10-20 | Nhóm BlueskyPulse | Tạo khung tài liệu theo layout đã xác nhận. |
| 1.1.0 | 2026-10-21 | Nhóm BlueskyPulse | Thiết kế bảng chi tiết, view trạng thái và tổng hợp cho sáu BR; bổ sung SQL định hướng, JSON output, cách dùng L4 và giới hạn của data unit hiện tại. |
| 2.0.0 | 2026-10-21 | Nhóm BlueskyPulse | Gom data unit vào một bảng đầu vào; thiết kế chuỗi refreshable MV và bảng trung gian/tổng hợp; dashboard đọc bảng đã phi chuẩn hóa để hạn chế JOIN. |
| 2.1.0 | 2026-10-22 | Nhóm BlueskyPulse | Tách ba bảng chuẩn hóa theo file 03; tổ chức từng BR theo bảng nguồn, MV và bảng rollup, bỏ bảng đầu vào gộp và tầng fact chung. |
| 2.2.0 | 2026-10-22 | Nhóm BlueskyPulse | Gỡ phụ thuộc Scylla; bổ sung DDL, MV và query BR1 dựa trên post_changes; các BR2–BR6 giữ nguyên. |
| 2.3.0 | 2026-10-22 | Nhóm BlueskyPulse | Rút gọn BR1 còn hai bảng tag_minute/tag_hour và hai incremental MV nối tiếp, đếm post-create theo hashtag. |
| 2.4.0 | 2026-10-22 | Nhóm BlueskyPulse | Đổi hai bảng BR1 sang AggregatingMergeTree, partition ngày; tạo state ở phút, gộp state lên giờ và đọc bằng sumMerge. |
| 2.5.0 | 2026-10-22 | Nhóm BlueskyPulse | Thiết kế BR2 bằng hai bảng AggregatingMergeTree và hai MV phút/giờ; gộp biến động mention có dấu từ post_watchlist_checks, bổ sung query và các điểm cần làm tiếp. |
| 2.6.0 | 2026-10-22 | Nhóm BlueskyPulse | Thiết kế BR3 bằng hai bảng phút/giờ, hai incremental MV và state UInt64; chỉ đếm create, bỏ qua update/delete, thêm query xếp hạng và các điểm cần làm tiếp. |
| 3.0.0 | 2026-10-22 | Nhóm BlueskyPulse | Đồng bộ tương tác có metadata L4; BR3 lọc nhãn/ngôn ngữ/giờ tạo, loại self, score mặc định hệ số 1; BR4 minute/hour theo cohort bài, giữ distinct và mẫu số gồm bài không có tương tác. |
| 3.0.1 | 2026-10-22 | Nhóm BlueskyPulse | Làm rõ nguồn field từ Bluesky, cấu hình Database và processing; phân biệt tham số query/trọng số với dữ liệu nguồn. |
| 3.1.0 | 2026-10-22 | Nhóm BlueskyPulse | Tách BR3 thành ba cặp minute/hour theo bài, hashtag và chủ đề; bỏ scope tổng quát và state text, chỉ giữ chiều lọc và state số đếm. |
| 3.1.1 | 2026-10-22 | Nhóm BlueskyPulse | Rút gọn field BR3 theo ba schema riêng, đồng bộ bảng giờ/MV/query, đưa bucket_time lên đầu khóa và giữ interaction_type để không gộp lẫn loại. |
| 3.1.2 | 2026-10-22 | Nhóm BlueskyPulse | Bỏ điều kiện loại self-engagement khỏi ba MV nguồn của BR3; giữ nguyên cách cộng số tương tác và score. |
| 3.2.0 | 2026-10-22 | Nhóm BlueskyPulse | Rút gọn BR4 thành hai cặp bảng phút/giờ theo ngôn ngữ và ngôn ngữ–hashtag; bỏ scope tổng quát, giữ state cần cho các chỉ số nghiệp vụ và query trực tiếp. |
| 3.3.0 | 2026-10-22 | Nhóm BlueskyPulse | Đổi BR4 sang event_time; tách bài mới và bài có hoạt động, làm rõ mẫu số và bổ sung query theo giờ có thể dùng cho BR5. |
| 3.4.0 | 2026-10-22 | Nhóm BlueskyPulse | BR5 dùng lại rollup BR1/BR3/BR4; bổ sung query theo ngôn ngữ, hashtag, topic và phép tính heatmap/xếp hạng thứ × giờ tại backend, bỏ bảng/MV BR5 riêng. |
| 3.5.0 | 2026-10-22 | Nhóm BlueskyPulse | Thêm topic_minute/topic_hour và hai MV đếm post-create theo topic ở BR1; BR5 dùng topic_hour cùng rollup tương tác BR3 để có đủ hai chỉ số. |
| 3.6.0 | 2026-10-22 | Nhóm BlueskyPulse | BR6 dùng hai bảng minute/hour và ba incremental MV đếm bài mới, tương tác mới, người tương tác theo topic/tác giả và event_time; bỏ đề xuất refresh cũ. |

## A. Các bảng thấp nhất — Mỗi bảng một loại record chuẩn hóa

Spark nạp từng loại record chuẩn hóa vào bảng riêng cùng tên. Các bảng này lưu **các phát sinh create đã chuẩn hóa**, chưa phải số tổng hợp của BR. Collector lọc operation phía client trước khi publish Kafka; update/delete không đi vào pipeline nghiệp vụ.

Mục A bổ sung metadata bài đích vào từng tương tác theo file 03 và giờ tạo/nhãn chủ đề cho bài L1. Watchlist giữ schema hiện có; BR5 dùng lại rollup đã có, BR6 tổng hợp bài mới/tương tác mới theo topic và tác giả.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Chuẩn hóa trong file 03
        participant Source as Pipeline và Spark nguồn
        participant Buffer as EnrichmentBuffer Python
    end
    box rgb(218,244,239) Bàn giao interaction
        participant Kafka as Kafka enriched topic
        participant Sink as Spark interaction sink
    end
    box rgb(192,229,232) Các bảng thấp nhất trong ClickHouse
        participant Posts as post_changes
        participant Checks as post_watchlist_checks
        participant Interactions as interaction_changes
    end
    Source->>Posts: Post-create theo chunk tối đa 1000 dòng
    opt Post-create khớp ít nhất một watchlist
        Source->>Checks: Checks có matches theo chunk tối đa 1000 dòng
    end
    Source->>Buffer: Like, repost, reply, quote và snapshot nguồn
    Buffer->>Buffer: Dùng Hazelcast hoặc getPosts để enrich
    Buffer->>Kafka: Publish một interaction đủ metadata / message
    Kafka->>Sink: Mặc định tối đa 1000 offset mỗi trigger
    Sink->>Interactions: Validate và insert chunk tối đa 1000 dòng
    Interactions-->>Sink: Thành công hoặc lỗi insert được log và bỏ
```

</div>

| Bảng thấp nhất | Một dòng lưu gì? | Khóa đối tượng nghiệp vụ |
|---|---|---|
| `post_changes` | Một post-create, kể cả bài reply/quote; không lưu lại các URI quan hệ đã tách sang record tương tác. | `record_uri`. |
| `interaction_changes` | Một quan hệ create của like/repost/reply/quote. Post thường không có dòng ở đây. | `(source_record_uri, interaction_type)`. |
| `post_watchlist_checks` | Các watchlist khớp cùng một post-create, lưu trong mảng `matches`. | Bài và mốc tạo; từng watchlist nằm trong mảng, dedup nghiệp vụ chưa chốt. |

**Schema bảng chuẩn hóa**

Silver là dữ liệu chuẩn hóa trong ClickHouse, không phải lớp Parquet trung gian. Spark nguồn ghi post/watchlist trực tiếp từ raw micro-batch; interaction qua buffer Python → Kafka kết quả → Spark sink riêng. Chỉ raw Bronze lưu Parquet. Các DDL dưới đây trình bày field nghiệp vụ; [migration runtime 001](../clickhouse/migrations/001_normalized_tables.sql) tạo cả `post_changes`, `interaction_changes` và `post_watchlist_checks`, giữ cửa sổ dedup cho retry insert. Metadata Kafka và giờ xử lý giữ ở Bronze/state nội bộ; riêng ingest_time collector được lưu trong ba bảng normalized để MV counter đối soát. Tương tác chỉ nhận đủ metadata qua buffer enrichment và Kafka sink tại [processing/L](../processing/README.md#l-tương-tác-và-enrichment-l4); [004_watchlist_rollups.sql](../clickhouse/migrations/004_watchlist_rollups.sql) chỉ tạo rollup watchlist BR2. Database cũ nâng cấp bằng `migrate-clickhouse` theo [hướng dẫn ClickHouse](../clickhouse/README.md#b-khởi-tạo). [002_tag_rollups.sql](../clickhouse/migrations/002_tag_rollups.sql) đã triển khai nhánh hashtag BR1; [003_topic_rollups.sql](../clickhouse/migrations/003_topic_rollups.sql) triển khai nhánh topic BR1 từ dictionary post. Rollup/query BR3 đã có ở D; BR4 đã có ở E; SQL BR5 đã có ở F; BR6 đã có ở G; phần tính toán BR5 ở backend vẫn là thiết kế; baseline/cảnh báo BR2 chưa triển khai.

```sql
CREATE TABLE post_changes
(
    record_uri String,
    operation LowCardinality(String),
    author_did String,
    event_time DateTime64(6, 'UTC'),
    post_created_at Nullable(DateTime64(6, 'UTC')),
    text_raw Nullable(String),
    text_match Nullable(String),
    lang Nullable(String),
    hashtags Array(String),
    topic_ids Array(String),
    ingest_time DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (event_time, record_uri);

CREATE TABLE interaction_changes
(
    source_record_uri String,
    operation LowCardinality(String),
    interaction_type LowCardinality(String),
    actor_did String,
    subject_uri String,
    event_time DateTime64(6, 'UTC'),
    subject_author_did String,
    subject_created_at DateTime64(6, 'UTC'),
    subject_text String,
    subject_lang LowCardinality(String),
    subject_hashtags Array(String),
    subject_topic_ids Array(String),
    ingest_time DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (event_time, subject_uri, interaction_type);

CREATE TABLE post_watchlist_checks
(
    record_uri String,
    operation LowCardinality(String),
    event_time DateTime64(6, 'UTC'),
    matches Array(Tuple(watchlist_id String, matched_keywords Array(String))),
    ingest_time DateTime64(6, 'UTC')
)
ENGINE = MergeTree
ORDER BY (event_time, record_uri);
```

**Nguồn gốc field và cấu hình dùng để tổng hợp**

Database ứng dụng của nhóm (PostgreSQL theo file 01) lưu danh mục/cấu hình do nhóm hoặc người dùng tạo. Các bảng ở A là dữ liệu chuẩn hóa trong ClickHouse; không phải nơi người dùng nhập danh mục chủ đề hoặc watchlist.

| Field / dữ liệu | Nguồn gốc | Xử lý ở đâu? |
|---|---|---|
| URI nguồn, actor, operation, `event_time` | JSON Jetstream L1/L2; URI nguồn được ghép từ DID/collection/rkey. | Chuẩn hóa ở 03. |
| Text, tác giả bài đích, giờ tạo, ngôn ngữ, hashtag bài | Record bài từ L1 hoặc `getPosts` L4; không lấy từ Database cấu hình. | Chuẩn hóa và gắn metadata ở 03. |
| `topic_dictionary`: ID, keyword, hashtag dùng làm rule | Nhóm hoặc người dùng tạo; backend lưu/đọc Database ứng dụng. | Processing đọc bộ rule theo đợt rồi khớp bài. |
| `topic_ids`, `subject_topic_ids` | Kết quả processing chọn các `topic_id` khớp từ cấu hình Database. | Gắn vào record trước khi nạp ClickHouse; MV không tự đọc Database để đoán topic. |
| `matches[].watchlist_id`, `matched_keywords` | ID/keyword ứng viên đọc từ watchlist trong Database; record kết quả chứa các mục thật sự khớp bài. | So khớp ở 03; ClickHouse nhận kết quả để rollup BR2. |
| `lang`, `hashtag` ở BR4 | Ngôn ngữ và hashtag từ bài L1 hoặc metadata bài đích L4, được chuẩn hóa ở 03. | Hai cặp bảng riêng theo ngôn ngữ và ngôn ngữ–hashtag. |
| `{...}` trong SQL, trọng số score | Tham số request do người dùng chọn; backend chỉ đọc Database nếu lựa chọn/cấu hình đã được lưu. Trọng số mặc định là 1. | Backend truyền vào query; không phải field từ Bluesky. |
| State số đếm, distinct, score, tỷ lệ | Kết quả tính từ các record đã chuẩn hóa. | MV hoặc query ở file 04. |

**Bảng bài:** URI nhận diện bài, operation luôn là create, `event_time` là giờ tạo record đã chuẩn hóa UTC. Nội dung/hashtag/ngôn ngữ nằm trong `post_changes`; bảng này không còn `reply_parent_uri` và `quote_post_uri`. Bước xử lý vẫn đọc các tham chiếu từ raw L1 để tạo record cho `interaction_changes`; không loại thông tin đó khỏi dữ liệu nguồn.

Trong phạm vi triển khai create-only, `event_time` là `record.createdAt` của record nguồn theo quy ước ở file 03. Với post-create, `post_created_at` bằng `event_time`; với like/repost/reply/quote, `event_time` là giờ tạo tương tác nguồn, còn `subject_created_at` là giờ tạo bài đích. Các MV gom phút/giờ theo `event_time`, không dùng `payload.time`, giờ nhận, giờ xử lý hoặc `fetched_at`. Đây là thời gian do record khai báo, không phải xác minh độc lập đồng hồ người tạo. Update/delete không được nạp và không điều chỉnh đóng góp đã ghi nhận. `topic_ids` được khớp từ `topic_dictionary` bằng cùng quy tắc với `subject_topic_ids`, mảng không trùng.

Tất cả timestamp và bucket lưu UTC (+00:00). API trả thời gian kèm `Z` hoặc `+00:00`; frontend tự chuyển múi giờ hiển thị. Không gom bucket bằng giờ local của host hay trình duyệt.

**Bảng tương tác:** chỉ nhận create hợp lệ đã gắn metadata đích như 03/B. URI, tác giả đích, text, giờ tạo và ngôn ngữ có giá trị theo contract; hashtag/topic có thể rỗng. Thiếu bài đích thì chờ trong RAM tới lần flush; nếu API lỗi hoặc vẫn thiếu metadata hợp lệ thì log/bỏ interaction ở lần đó, không insert hoặc giữ pending bền. Bảng này là record chuẩn hóa sau enrichment, không phải JSON raw Jetstream. Metadata được lặp theo từng tương tác để MV và query không phải JOIN lại post.

**Bảng watchlist:** mỗi dòng ghi kết quả so khớp của một post-create. `operation` luôn là `create`; `event_time` là `record.createdAt` của post. `matches` có tối đa một phần tử cho mỗi watchlist, chứa ID và các keyword khớp đã loại trùng. Không khớp thì không sinh dòng.

Ví dụ P khớp `wl_spark` và `wl_technology`:

```json
{
  "record_uri": "at://<did-A>/app.bsky.feed.post/<key-P>",
  "operation": "create",
  "event_time": "2026-10-22T02:00:00Z",
  "matches": [
    {"watchlist_id": "wl_spark", "matched_keywords": ["spark", "apache spark"]},
    {"watchlist_id": "wl_technology", "matched_keywords": ["spark"]}
  ]
}
```

MV mở `matches`, mỗi phần tử đóng góp một mention mới cho watchlist tương ứng; không mở tiếp `matched_keywords`. P đóng góp một mention cho từng watchlist. Không rút đóng góp nếu P được sửa hoặc xóa sau đó.

`ORDER BY` là khóa sắp xếp/index: cả ba bảng ưu tiên khoảng event_time; interaction sắp tiếp theo subject_uri và interaction_type. Khóa không phải unique constraint và không tự dedup; source_record_uri vẫn giữ định danh hoạt động. Chưa chốt partition, TTL hoặc index phụ. Retention cần giữ đủ dữ liệu để đối soát và xử lý lại khoảng lịch sử được hỗ trợ.

**Phạm vi hashtag trong Silver:** `post_changes.hashtags` và `interaction_changes.subject_hashtags` chứa giao của hashtag gốc đã chuẩn hóa với tập `tracked_hashtags.enabled=true` trong snapshot batch nguồn. Không có interval hoặc so sánh event_time với thời điểm bật/tắt. Topic dùng metadata đầy đủ trước lọc. Mảng rỗng không loại cả record. Interaction đến CH qua Kafka enriched và sink riêng; không SQLite/outbox hay archive AppView. Schema/query/MV giữ nguyên; cấu hình thay đổi không tự sửa số liệu đã ghi.

**Cách đọc các phần B–G**

Mỗi phần nêu bảng nguồn thực tế, MV nào đọc bảng đó, bảng rollup đích và grain của từng dòng. BR1–BR4 dùng incremental MV: BR1 đếm post-create theo tag/topic, BR2 đếm mention mới, BR3 xếp hạng bài có metadata, BR4 đếm bài mới và tổng hợp bài/tác giả/tương tác theo ngôn ngữ và event_time; BR5 dùng lại rollup ở B/D/E qua query và tính toán backend; BR6 dùng incremental MV theo topic/tác giả tại G. BR1–BR4 và BR6 có bảng phục vụ riêng; BR5 dùng lại các bảng này. Dashboard không JOIN lại lịch sử bài–tương tác mỗi request.

Khi MV cần thông tin của cả bài và tương tác, việc nối diễn ra trong query xây dựng MV. Các bước chuẩn bị trạng thái có thể được viết thành CTE/SQL dùng lại khi hiện thực; chúng không phải một tầng bảng fact dùng chung bắt buộc trong layout này. Không giả định ClickHouse có thể tự suy ra chủ đề/ngôn ngữ từ URI của like.

Bộ rule chủ đề và watchlist do nhóm hoặc người dùng tạo, lưu trong Database ứng dụng của nhóm; backend/processing đọc bộ cấu hình áp dụng cho đợt xử lý ở 03. Chúng phục vụ phân loại dữ liệu đã thu thập, không lọc bỏ nguồn trước khi lưu. BR1 dùng hashtags và topic_ids đã có trong post_changes; BR3 dùng topic_ids đã gắn trong record chuẩn hóa; BR4 hỗ trợ toàn tập hoặc một topic qua các nguồn riêng tại E; Top hashtag chỉ hỗ trợ toàn tập. Nơi lưu cấu hình là Database ứng dụng; runtime giữ metadata đầy đủ theo URI trong Hazelcast LRU 10.000 entry/member, không TTL; không sửa nhãn đã ghi; sau eviction metadata lấy lại có thể dùng dictionary mới.

### A.1. Counter theo giờ thu thập, tách khỏi dữ liệu nghiệp vụ

[Migration 008](../clickhouse/migrations/008_check_counters.sql) giữ ba bảng `MergeTree`; [009](../clickhouse/migrations/009_check_counter_views.sql) thêm ba MV projection 1–1 từ normalized, không WHERE hoặc POPULATE. Ba bảng normalized luôn lưu `ingest_time = ingest.ingest_time` từ collector qua Kafka, UTC/microsecond; rollup BR1–BR6 tiếp tục dùng `event_time`.

| Bảng counter | Field giữ lại | ORDER BY |
|---|---|---|
| `post_changes_check_counter` | `operation`, `record_uri`, `ingest_time` | `(ingest_time, record_uri)` |
| `interaction_changes_check_counter` | `operation`, `source_record_uri`, `interaction_type`, `ingest_time` | `(source_record_uri, interaction_type, ingest_time)` |
| `post_watchlist_checks_check_counter` | `record_uri`, `ingest_time` | `(ingest_time, record_uri)` |

Các URI dùng `String`, operation/interaction_type dùng `LowCardinality(String)`, ingest_time dùng `DateTime64(6, 'UTC')`. Chưa có partition, TTL hoặc index phụ. Writer chỉ ghi normalized; MV ghi counter khi attached. Lệnh `check-counters --enable/--disable` dùng ATTACH TABLE/DETACH TABLE ... PERMANENTLY SYNC, không restart writer. Biến env `PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED` mặc định false chỉ chọn trạng thái MV mới; init/migrate lại giữ trạng thái runtime. Tắt giữ dữ liệu cũ, bật không backfill khoảng tắt. MV đồng bộ nhưng không atomic rollback cùng bảng gốc khi lỗi; sink giữ chính sách log/bỏ hiện tại. Counter không chứng nhận coverage hoặc thay timestamp nghiệp vụ. Watchlist đếm post có match; interaction đếm quan hệ, reply/quote có thể cùng URI nguồn. Dòng lịch sử được thêm cột ingest_time có mặc định Unix epoch, không phải giờ collector đã biết.

Xem [cấu hình, retry và giới hạn](../clickhouse/README.md#k-counter-đối-soát-theo-giờ-thu-thập), [SQL đếm theo cửa sổ ingestion](../clickhouse/queries/check_ingest_counts.sql) và [review query backend](processing_backend_review_vi.md).

## B. BR1 — Đếm post theo tag và topic ở mức phút và giờ

Hai luồng độc lập cùng đọc `post_changes`:

- Hashtag: `mv_tag_minute` → `tag_minute` → `mv_tag_hour` → `tag_hour`.
- Topic: `mv_topic_minute` → `topic_minute` → `mv_topic_hour` → `topic_hour`.

`tag` lấy từ mảng `hashtags`; `topic_id` lấy từ mảng `topic_ids` do processing khớp cấu hình Database ở 03. Cả hai mảng đã chuẩn hóa trong `post_changes`. Trước mắt đếm **post lúc tạo** (`operation='create'`) theo `event_time`; chưa điều chỉnh số đếm khi post sửa/xóa và chưa xử lý dedup/replay. Đây là số bài tạo có chứa tag, chưa phải số bài hiện hành.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Bảng nguồn
        participant Posts as post_changes
    end
    box rgb(218,244,239) Tổng hợp theo phút
        participant MinuteMV as mv_tag_minute hoặc mv_topic_minute
        participant Minute as tag_minute hoặc topic_minute
    end
    box rgb(192,229,232) Tổng hợp theo giờ
        participant HourMV as mv_tag_hour hoặc mv_topic_hour
        participant Hour as tag_hour hoặc topic_hour
    end
    Posts->>MinuteMV: Block post mới insert
    MinuteMV->>MinuteMV: Mở hashtags hoặc topic_ids và tính sumState
    MinuteMV->>Minute: State số post theo nhãn và phút
    Minute->>HourMV: Block state vừa được ghi
    HourMV->>Hour: Gộp state theo nhãn và giờ bằng sumMergeState
```

</div>

**Hai bảng rollup theo hashtag**

Mỗi bảng chỉ có ba field: `tag`, `bucket_time` và `post_count_state`. Một nhóm dữ liệu tương ứng một tag trong một phút hoặc một giờ UTC. `post_count_state` lưu state tổng số post, chưa phải số để hiển thị. `AggregatingMergeTree` gộp state của các dòng cùng khóa `(tag, bucket_time)`; partition chia theo ngày UTC.

```sql
CREATE TABLE tag_minute
(
    tag String,
    bucket_time DateTime('UTC'),
    post_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (tag, bucket_time);

CREATE TABLE tag_hour
(
    tag String,
    bucket_time DateTime('UTC'),
    post_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (tag, bucket_time);
```

**Hai MV nối tiếp theo hashtag**

```sql
CREATE MATERIALIZED VIEW mv_tag_minute
TO tag_minute AS
SELECT
    arrayJoin(hashtags) AS tag,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(if(operation = 'create', toUInt64(1), toUInt64(0))) AS post_count_state
FROM post_changes
GROUP BY tag, bucket_time;

CREATE MATERIALIZED VIEW mv_tag_hour
TO tag_hour AS
SELECT
    tag,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.post_count_state) AS post_count_state
FROM tag_minute AS m
GROUP BY tag, bucket_time;
```

MV đầu mở mảng `hashtags` bằng `arrayJoin`. Mảng này cần được loại trùng ở bước chuẩn hóa, để mỗi post chỉ đóng góp một lần cho mỗi tag. `create` đóng góp 1, operation khác đóng góp 0; post không có tag không tạo dòng rollup.

MV giờ nhận **block state mới ghi vào bảng phút**, không chờ bảng phút merge. `sumMergeState` gộp các state phút và vẫn trả state để ghi vào bảng giờ. Khi đọc kết quả số mới dùng `sumMerge`. Hai MV là incremental MV, chạy khi insert, không có lịch refresh. [Cascading MV](https://clickhouse.com/docs/guides/developer/cascading-materialized-views), [State và MergeState](https://clickhouse.com/docs/sql-reference/aggregate-functions/combinators)

**Hai bảng và hai MV theo topic**

```sql
CREATE TABLE topic_minute
(
    topic_id String,
    bucket_time DateTime('UTC'),
    post_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (topic_id, bucket_time);

CREATE TABLE topic_hour AS topic_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (topic_id, bucket_time);

CREATE MATERIALIZED VIEW mv_topic_minute
TO topic_minute AS
SELECT
    arrayJoin(topic_ids) AS topic_id,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(if(operation = 'create', toUInt64(1), toUInt64(0))) AS post_count_state
FROM post_changes
GROUP BY topic_id, bucket_time;

CREATE MATERIALIZED VIEW mv_topic_hour
TO topic_hour AS
SELECT
    topic_id,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.post_count_state) AS post_count_state
FROM topic_minute AS m
GROUP BY topic_id, bucket_time;
```

`topic_ids` phải loại trùng ở 03: một bài chỉ đóng góp một lần cho mỗi topic. Bài khớp nhiều topic được tính trong từng topic; không cộng các topic để suy tổng toàn tập. Mảng rỗng không sinh dòng. Update/delete đã bị lọc trước Kafka; không đếm lại bài khi đổi cấu hình topic.

**Query sử dụng**

Đọc số post theo phút của một tag trong `[from, to)`:

```sql
SELECT bucket_time, sumMerge(post_count_state) AS post_count
FROM tag_minute
WHERE tag = {tag:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY bucket_time
ORDER BY bucket_time;
```

Đọc theo giờ dùng cùng query, thay `tag_minute` bằng `tag_hour`. Biên thời gian căn phút hoặc giờ tương ứng. Luôn dùng `sumMerge(post_count_state)` cùng `GROUP BY` khi đọc để gộp đủ state, kể cả khi các dòng cùng khóa chưa được merge nền. [AggregatingMergeTree](https://clickhouse.com/docs/engines/table-engines/mergetree-family/aggregatingmergetree)

Đọc số bài mới theo topic ở mức giờ:

```sql
SELECT bucket_time, sumMerge(post_count_state) AS new_post_count
FROM topic_hour
WHERE topic_id = {topic_id:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY bucket_time
ORDER BY bucket_time;
```

Mức phút dùng `topic_minute`. BR5 dùng kết quả giờ này cho số bài mới theo topic.

Ví dụ `ai` có 3 post lúc 09:00 và 2 post lúc 09:01 thì query bảng giờ trả 5 post ở bucket 09:00.

Tạo đủ bốn bảng và bốn MV của hai nhánh trước khi nạp dữ liệu mới; dữ liệu đã tồn tại trước khi tạo MV chưa tự được tổng hợp. Runtime BR1 đã có tại migration 002/003 và được kiểm thử storage; SQL trong mục này minh họa thiết kế, đối chiếu file migration khi chạy. Phần xếp hạng tăng trưởng và các chỉ số BR1 khác để sau.

**Nhận xét và các điểm cần tính tiếp**

Hai cặp bảng phút/giờ làm nền đếm post theo tag và topic; chuỗi `sumState → sumMergeState → sumMerge` phục vụ rollup nối tiếp.

- `hashtags` phải được chuẩn hóa và loại trùng trước khi nạp bảng thấp: `["ai", "ai"]` phải thành `["ai"]` để một post chỉ đóng góp một lần cho mỗi tag.
- Số đếm hiện tại là số post-create đã thu thập; update/delete không thuộc đầu vào. Cùng một create được insert lại vẫn bị cộng thêm; cơ chế dedup/replay chưa chốt.
- Các bảng hiện tại cung cấp số đếm nền cho BR1. Bước tiếp theo là query so sánh cửa sổ hiện tại với các cửa sổ trước để phát hiện tăng trưởng, chưa cần thêm bảng.
- Yêu cầu đếm tác giả khác nhau của BR1 chưa thể trả lời từ schema hiện tại; sẽ cân nhắc bổ sung sau.

## C. BR2 — Tổng hợp mention của watchlist theo phút và giờ

Luồng: `post_watchlist_checks` → `mv_watchlist_minute` → `watchlist_minute` → `mv_watchlist_hour` → `watchlist_hour`.

Watchlist và keyword đã được so khớp ở 03/C. MV mở mảng `matches` để lấy `watchlist_id`; mỗi post-create đóng góp một mention cho mỗi watchlist khớp. Không rút đóng góp khi update/delete.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Bảng nguồn
        participant Checks as post_watchlist_checks
    end
    box rgb(218,244,239) Tổng hợp theo phút
        participant MinuteMV as mv_watchlist_minute
        participant Minute as watchlist_minute
    end
    box rgb(192,229,232) Tổng hợp theo giờ
        participant HourMV as mv_watchlist_hour
        participant Hour as watchlist_hour
    end
    Checks->>MinuteMV: Block kết quả khớp post-create
    MinuteMV->>MinuteMV: Mở matches và tính sumState một mention
    MinuteMV->>Minute: State số mention mới theo watchlist và phút
    Minute->>HourMV: Block state vừa được ghi
    HourMV->>Hour: Gộp state theo watchlist và giờ bằng sumMergeState
```

</div>

**Hai bảng rollup**

Mỗi bảng có ba field: `watchlist_id`, `bucket_time` và `mention_count_state`. Một nhóm tương ứng một watchlist trong một phút hoặc một giờ UTC. `bucket_time` lấy từ `event_time` của post-create. Khóa `(watchlist_id, bucket_time)` phục vụ đọc watchlist theo thời gian; partition chia theo ngày.

Dùng `AggregateFunction(sum, UInt64)` để đếm mention phát sinh mới. State không có đóng góp âm và không biểu diễn số bài hiện còn khớp.

```sql
CREATE TABLE watchlist_minute
(
    watchlist_id String,
    bucket_time DateTime('UTC'),
    mention_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (watchlist_id, bucket_time);

CREATE TABLE watchlist_hour
(
    watchlist_id String,
    bucket_time DateTime('UTC'),
    mention_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (watchlist_id, bucket_time);
```

**Hai MV nối tiếp**

```sql
CREATE MATERIALIZED VIEW mv_watchlist_minute
TO watchlist_minute AS
SELECT
    matched.watchlist_id AS watchlist_id,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS mention_count_state
FROM post_watchlist_checks
ARRAY JOIN matches AS matched
GROUP BY watchlist_id, bucket_time;

CREATE MATERIALIZED VIEW mv_watchlist_hour
TO watchlist_hour AS
SELECT
    watchlist_id,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.mention_count_state) AS mention_count_state
FROM watchlist_minute AS m
GROUP BY watchlist_id, bucket_time;
```

MV phút chỉ mở mảng watchlist, không mở tiếp `matched_keywords`: một bài khớp nhiều keyword trong cùng watchlist vẫn đóng góp một mention. Mảng `matches` phải có tối đa một phần tử cho mỗi `watchlist_id`.

MV giờ nhận block state mới ghi vào bảng phút và gộp bằng `sumMergeState`; query đọc kết quả số dùng `sumMerge`. Hai MV chạy khi insert, không có lịch refresh. [Cascading MV](https://clickhouse.com/docs/guides/developer/cascading-materialized-views), [State và MergeState](https://clickhouse.com/docs/sql-reference/aggregate-functions/combinators)

**Query sử dụng**

Đọc số mention mới từng phút của một watchlist trong `[from, to)`:

```sql
SELECT bucket_time, sumMerge(mention_count_state) AS new_mentions
FROM watchlist_minute
WHERE watchlist_id = {watchlist_id:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY bucket_time
ORDER BY bucket_time;
```

Đọc theo giờ dùng cùng query, thay `watchlist_minute` bằng `watchlist_hour`. Biên thời gian căn phút hoặc giờ tương ứng.

Đọc tổng mention mới trong cửa sổ để hiển thị KPI:

```sql
SELECT sumMerge(mention_count_state) AS new_mentions
FROM watchlist_minute
WHERE watchlist_id = {watchlist_id:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')};
```

Không cần số dư đầu kỳ. Nếu P và Q khớp `wl_spark` lúc 09:00 và 09:01 thì từng phút có 1 mention, bucket giờ 09:00 có 2. P sửa/xóa sau đó không thay đổi kết quả. Đây là số bài mới khớp trong tập đã quan sát, không phải số mention còn hiệu lực.

Tạo hai bảng và hai MV trước khi nạp dữ liệu mới. Dữ liệu đã có trước khi tạo MV chưa tự được tổng hợp. Runtime BR2 đã có tại migration 004 và được kiểm thử storage; SQL trong mục này minh họa thiết kế, đối chiếu file migration khi chạy.

**Nhận xét và các điểm cần tính tiếp**

- Contract khớp post-create tại A và 03/C thống nhất; không cần phát record thêm/rút hoặc lưu trạng thái mention hiện hành.
- Dedup/replay nghiệp vụ chưa chốt; insert lại cùng event vẫn làm tăng số đếm. Trộn live/backfill cần loại trùng trước khi đóng góp vào MV.
- Cảnh báo dùng số mention mới theo cửa sổ so với baseline. Cần chốt baseline, ngưỡng và cơ chế phát/lưu cảnh báo. Khoảng thiếu dữ liệu không được coi là 0.
- Tổng tương tác của các bài khớp watchlist, bài làm căn cứ, bộ lọc ngôn ngữ và cơ chế phát/lưu cảnh báo chưa nằm trong hai bảng này; sẽ thiết kế tiếp theo yêu cầu BR2. Chưa JOIN thêm `post_changes` hoặc `interaction_changes` trong MV.

## D. BR3 — Xếp hạng bài theo chủ đề và hashtag

Từ `interaction_changes` đã có metadata, tạo **ba cặp bảng minute/hour riêng**. Mỗi cặp dùng `sumState` ở phút, `sumMergeState` lên giờ và `sumMerge` khi query. Chỉ đếm create; không trừ delete.

| Cách nhóm | Bảng phút | Bảng giờ |
|---|---|---|
| Theo bài | `post_interaction_minute` | `post_interaction_hour` |
| Theo hashtag và bài | `post_interaction_by_hashtag_minute` | `post_interaction_by_hashtag_hour` |
| Theo chủ đề và bài | `post_interaction_by_topic_minute` | `post_interaction_by_topic_hour` |

Mỗi bảng phút có một MV từ `interaction_changes`; mỗi bảng giờ có một MV gộp state từ bảng phút tương ứng.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Bảng nguồn
        participant Input as interaction_changes
    end
    box rgb(218,244,239) Các bảng phút
        participant PostMinute as post_interaction_minute
        participant HashtagMinute as post_interaction_by_hashtag_minute
        participant TopicMinute as post_interaction_by_topic_minute
    end
    box rgb(192,229,232) Các bảng giờ
        participant PostHour as post_interaction_hour
        participant HashtagHour as post_interaction_by_hashtag_hour
        participant TopicHour as post_interaction_by_topic_hour
    end
    Input->>PostMinute: MV nhóm theo bài và loại tương tác và phút
    Input->>HashtagMinute: MV mở hashtag rồi nhóm theo hashtag và bài
    Input->>TopicMinute: MV mở topic rồi nhóm theo topic và bài
    PostMinute->>PostHour: MV gộp state lên giờ
    HashtagMinute->>HashtagHour: MV gộp state lên giờ
    TopicMinute->>TopicHour: MV gộp state lên giờ
```

</div>

`bucket_time` là đầu phút/giờ phát sinh tương tác, lấy từ `event_time`. Các bảng chỉ giữ URI bài, loại tương tác, mốc thời gian và state số đếm; bảng hashtag/topic thêm cột nhãn tương ứng.

**Các bảng**

```sql
CREATE TABLE post_interaction_minute
(
    subject_uri String,
    interaction_type LowCardinality(String),
    bucket_time DateTime('UTC'),
    interaction_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, subject_uri, interaction_type);

CREATE TABLE post_interaction_hour AS post_interaction_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, subject_uri, interaction_type);

CREATE TABLE post_interaction_by_hashtag_minute
(
    hashtag String,
    subject_uri String,
    interaction_type LowCardinality(String),
    bucket_time DateTime('UTC'),
    interaction_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, hashtag, subject_uri, interaction_type);

CREATE TABLE post_interaction_by_hashtag_hour AS post_interaction_by_hashtag_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, hashtag, subject_uri, interaction_type);

CREATE TABLE post_interaction_by_topic_minute
(
    topic_id String,
    subject_uri String,
    interaction_type LowCardinality(String),
    bucket_time DateTime('UTC'),
    interaction_count_state AggregateFunction(sum, UInt64)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, subject_uri, interaction_type);

CREATE TABLE post_interaction_by_topic_hour AS post_interaction_by_topic_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, subject_uri, interaction_type);
```

**MV theo bài**

```sql
CREATE MATERIALIZED VIEW mv_post_interaction_minute
TO post_interaction_minute AS
SELECT
    subject_uri, interaction_type,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS interaction_count_state
FROM interaction_changes
GROUP BY bucket_time, subject_uri, interaction_type;

CREATE MATERIALIZED VIEW mv_post_interaction_hour
TO post_interaction_hour AS
SELECT
    subject_uri, interaction_type,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.interaction_count_state) AS interaction_count_state
FROM post_interaction_minute AS m
GROUP BY bucket_time, subject_uri, interaction_type;
```

**MV theo hashtag**

```sql
CREATE MATERIALIZED VIEW mv_post_interaction_by_hashtag_minute
TO post_interaction_by_hashtag_minute AS
SELECT
    arrayJoin(subject_hashtags) AS hashtag,
    subject_uri, interaction_type,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS interaction_count_state
FROM interaction_changes
GROUP BY bucket_time, hashtag, subject_uri, interaction_type;

CREATE MATERIALIZED VIEW mv_post_interaction_by_hashtag_hour
TO post_interaction_by_hashtag_hour AS
SELECT
    hashtag, subject_uri, interaction_type,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.interaction_count_state) AS interaction_count_state
FROM post_interaction_by_hashtag_minute AS m
GROUP BY bucket_time, hashtag, subject_uri, interaction_type;
```

**MV theo chủ đề**

```sql
CREATE MATERIALIZED VIEW mv_post_interaction_by_topic_minute
TO post_interaction_by_topic_minute AS
SELECT
    arrayJoin(subject_topic_ids) AS topic_id,
    subject_uri, interaction_type,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS interaction_count_state
FROM interaction_changes
GROUP BY bucket_time, topic_id, subject_uri, interaction_type;

CREATE MATERIALIZED VIEW mv_post_interaction_by_topic_hour
TO post_interaction_by_topic_hour AS
SELECT
    topic_id, subject_uri, interaction_type,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.interaction_count_state) AS interaction_count_state
FROM post_interaction_by_topic_minute AS m
GROUP BY bucket_time, topic_id, subject_uri, interaction_type;
```

BR3 đếm cả tương tác của chính tác giả trên bài của mình (self-engagement). Các mảng nhãn đã loại trùng ở 03. `interaction_type` phải nằm trong khóa sắp xếp của cả ba cặp bảng để merge không gộp lẫn các loại tương tác.

**Query Top N theo chủ đề**

```sql
SELECT
    subject_uri,
    sumMergeIf(interaction_count_state, interaction_type = 'like') AS likes,
    sumMergeIf(interaction_count_state, interaction_type = 'repost') AS reposts,
    sumMergeIf(interaction_count_state, interaction_type = 'reply') AS replies,
    sumMergeIf(interaction_count_state, interaction_type = 'quote') AS quotes,
    likes + reposts + replies + quotes AS score
FROM post_interaction_by_topic_minute
WHERE topic_id = {topic_id:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY subject_uri
ORDER BY score DESC, subject_uri ASC
LIMIT {top_n:UInt32};
```

- Theo hashtag: dùng `post_interaction_by_hashtag_minute`, thay điều kiện topic bằng `hashtag = {hashtag:String}`.
- Toàn bộ bài: dùng `post_interaction_minute`, bỏ điều kiện nhãn.
- Đọc mức giờ: dùng bảng `_hour` tương ứng khi biên quan sát căn giờ. Các phép đọc vẫn là `sumMerge`/`sumMergeIf`.

`[from,to)` chọn khoảng phát sinh tương tác, căn phút hoặc giờ theo bảng đọc. Không cộng số giữa các hashtag/topic để suy ra tổng toàn tập vì một bài có thể thuộc nhiều nhãn.

Score mặc định là tổng bốn loại, mọi hệ số bằng 1; trọng số người dùng nếu có chỉ nằm trong query. Text/tác giả có trong metadata bảng thấp. Lấy thêm hồ sơ hoặc làm mới metadata theo danh sách URI Top N là thiết kế backend, chưa có trong runtime processing hiện tại.

```json
{
  "subject_uri": "at://<did-A>/app.bsky.feed.post/<key-P>",
  "likes": 10,
  "reposts": 3,
  "replies": 2,
  "quotes": 1,
  "score": 16
}
```

**Các điểm để tính tiếp**

- Chưa xử lý dedup/replay và không rút đóng góp khi delete. Chỉ đếm create đã thu thập, không dùng counter API bù vào tổng.
- Các bảng hiện chỉ lọc nhãn và thời gian tương tác. Lọc ngôn ngữ, giờ tạo bài hoặc giao nhiều nhãn để thiết kế tiếp từ metadata bảng thấp; chưa có các bộ lọc đó trong query trên.
- Runtime BR3 đã có [migration 005](../clickhouse/migrations/005_interaction_rollups.sql) và [query Top N](../clickhouse/queries/br3_top_topic.sql); kiểm chứng xem [processing/M](../processing/README.md#m-rollup-tương-tác-và-xếp-hạng-br3). Tạo bảng/MV trước khi nạp dữ liệu mới; backfill dữ liệu cũ làm riêng. Chưa có TTL/index phụ hoặc API/UI BR3.

## E. BR4 — So sánh hoạt động theo ngôn ngữ ở mức phút/giờ

**Câu hỏi:** Trong toàn tập hoặc một topic đã chọn, ngôn ngữ nào có nhiều bài, nhiều tác giả, tương tác trung bình và tỷ lệ phản hồi cao hơn? Top hashtag hiện chỉ có ở chế độ toàn tập.

Ba cặp bảng, mỗi cặp phục vụ một đầu ra:

| Bảng phút → bảng giờ | Nhóm theo | Dùng để |
|---|---|---|
| `language_minute` → `language_hour` | Ngôn ngữ, thời gian | Số bài mới, bài có hoạt động, tác giả của các bài đó, tương tác và tỷ lệ phản hồi. |
| `language_topic_minute` → `language_topic_hour` | Topic, ngôn ngữ, thời gian | Cùng bộ chỉ số ngôn ngữ trong một topic. |
| `language_hashtag_minute` → `language_hashtag_hour` | Ngôn ngữ, hashtag, thời gian | Top hashtag trong từng ngôn ngữ. |

`bucket_time` lấy từ **`event_time` của từng sự kiện**, cho cả post-create và tương tác. Query chỉ tính hoạt động phát sinh trong `[from, to)`. Ví dụ P đăng lúc 09:00, nhận like lúc 20:00: post-create thuộc 09:00, like thuộc 20:00. Chờ L4 không làm đổi thời gian tương tác; không dùng giờ gọi API hoặc giờ tạo bài đích để gom like.

Phân biệt hai số đếm:

- **Bài mới (`new_post_count`):** số post-create từ L1 trong cửa sổ.
- **Bài có hoạt động (`active_post_count`):** tập URI bài được tạo mới **hoặc nhận tương tác** trong cửa sổ, đếm mỗi URI một lần. Bài cũ không có hoạt động trong cửa sổ không thuộc tập này.

Tương tác trung bình và tỷ lệ phản hồi lấy **bài có hoạt động trong cùng cửa sổ** làm mẫu số. Tác giả có hoạt động là tác giả của các bài trong tập đó, không phải toàn bộ người like/repost. Top hashtag cũng đếm bài có hoạt động chứa hashtag. Đây là số distinct trên cả cửa sổ, không cộng distinct từng phút.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Bảng cấp thấp
        participant Posts as post_changes
        participant Interactions as interaction_changes
    end
    box rgb(218,244,239) MV nguồn và bảng phút
        participant Language as language_minute
        participant Hashtag as language_hashtag_minute
    end
    box rgb(192,229,232) MV giờ và bảng giờ
        participant LanguageHour as language_hour
        participant HashtagHour as language_hashtag_hour
    end
    Posts->>Language: MV ghi tập bài và tác giả
    Interactions->>Language: MV ghi tập bài, tác giả, tương tác và bài có phản hồi
    Posts->>Hashtag: MV ghi tập bài theo ngôn ngữ và hashtag
    Interactions->>Hashtag: MV ghi tập bài đích theo ngôn ngữ và hashtag
    Language->>LanguageHour: MV gộp state lên giờ
    Hashtag->>HashtagHour: MV gộp state lên giờ
```

</div>

**Bảng theo ngôn ngữ**

```sql
CREATE TABLE language_minute
(
    lang LowCardinality(String),
    bucket_time DateTime('UTC'),
    new_post_count_state AggregateFunction(sum, UInt64),
    active_post_count_state AggregateFunction(uniqExact, String),
    author_count_state AggregateFunction(uniqExact, String),
    interaction_count_state AggregateFunction(sum, UInt64),
    responded_post_count_state AggregateFunction(uniqExact, Nullable(String))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, lang);

CREATE TABLE language_hour AS language_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, lang);
```

State `new_post_count_state` cộng số post-create. Ba state distinct lần lượt giữ URI bài có hoạt động, DID tác giả của các bài đó và URI bài nhận ít nhất một reply/quote trong cửa sổ. `NULL` không đóng góp vào tập bài có phản hồi. State sum đếm toàn bộ like/repost/reply/quote, mỗi tương tác bằng 1, kể cả của chính tác giả.

**MV theo ngôn ngữ**

```sql
CREATE MATERIALIZED VIEW mv_language_posts_minute
TO language_minute AS
SELECT
    ifNull(nullIf(lang, ''), 'unknown') AS lang,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS new_post_count_state,
    uniqExactState(record_uri) AS active_post_count_state,
    uniqExactState(author_did) AS author_count_state,
    sumState(toUInt64(0)) AS interaction_count_state,
    uniqExactState(CAST(NULL AS Nullable(String))) AS responded_post_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY bucket_time, lang;

CREATE MATERIALIZED VIEW mv_language_interactions_minute
TO language_minute AS
SELECT
    subject_lang AS lang,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(0)) AS new_post_count_state,
    uniqExactState(subject_uri) AS active_post_count_state,
    uniqExactState(subject_author_did) AS author_count_state,
    sumState(toUInt64(1)) AS interaction_count_state,
    uniqExactState(if(
        interaction_type IN ('reply', 'quote'),
        CAST(subject_uri AS Nullable(String)),
        CAST(NULL AS Nullable(String))
    )) AS responded_post_count_state
FROM interaction_changes
GROUP BY bucket_time, lang;

CREATE MATERIALIZED VIEW mv_language_hour
TO language_hour AS
SELECT
    lang,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.new_post_count_state) AS new_post_count_state,
    uniqExactMergeState(m.active_post_count_state) AS active_post_count_state,
    uniqExactMergeState(m.author_count_state) AS author_count_state,
    sumMergeState(m.interaction_count_state) AS interaction_count_state,
    uniqExactMergeState(m.responded_post_count_state) AS responded_post_count_state
FROM language_minute AS m
GROUP BY bucket_time, lang;
```

Hai MV nguồn cùng ghi vào bảng phút: nhánh post-create đóng góp 1 bài mới, URI/DID và 0 tương tác; nhánh tương tác đóng góp 0 bài mới, URI/DID bài đích, 1 tương tác và URI bài có phản hồi nếu là reply/quote. Distinct gộp URI bài mới và bài nhận tương tác trên cùng cửa sổ. Bài chỉ biết qua L4 không được tính thành post-create. Không JOIN hai nguồn.

**Bảng theo ngôn ngữ và hashtag**

```sql
CREATE TABLE language_hashtag_minute
(
    lang LowCardinality(String),
    hashtag String,
    bucket_time DateTime('UTC'),
    active_post_count_state AggregateFunction(uniqExact, String)
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, lang, hashtag);

CREATE TABLE language_hashtag_hour AS language_hashtag_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, lang, hashtag);
```

**MV theo ngôn ngữ và hashtag**

```sql
CREATE MATERIALIZED VIEW mv_language_hashtag_posts_minute
TO language_hashtag_minute AS
SELECT
    ifNull(nullIf(lang, ''), 'unknown') AS lang,
    arrayJoin(hashtags) AS hashtag,
    toStartOfMinute(event_time) AS bucket_time,
    uniqExactState(record_uri) AS active_post_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY bucket_time, lang, hashtag;

CREATE MATERIALIZED VIEW mv_language_hashtag_interactions_minute
TO language_hashtag_minute AS
SELECT
    subject_lang AS lang,
    arrayJoin(subject_hashtags) AS hashtag,
    toStartOfMinute(event_time) AS bucket_time,
    uniqExactState(subject_uri) AS active_post_count_state
FROM interaction_changes
GROUP BY bucket_time, lang, hashtag;

CREATE MATERIALIZED VIEW mv_language_hashtag_hour
TO language_hashtag_hour AS
SELECT
    lang, hashtag,
    toStartOfHour(m.bucket_time) AS bucket_time,
    uniqExactMergeState(m.active_post_count_state) AS active_post_count_state
FROM language_hashtag_minute AS m
GROUP BY bucket_time, lang, hashtag;
```

Bài không có hashtag vẫn thuộc bảng thống kê ngôn ngữ; chỉ không sinh dòng ở bảng hashtag. Bảng hashtag chỉ cần số bài, không cần mang theo state tác giả/tương tác/phản hồi.

**Query so sánh ngôn ngữ**

```sql
SELECT
    lang,
    sumMerge(new_post_count_state) AS new_post_count,
    uniqExactMerge(active_post_count_state) AS active_post_count,
    uniqExactMerge(author_count_state) AS active_authors,
    sumMerge(interaction_count_state) AS interaction_count,
    uniqExactMerge(responded_post_count_state) AS posts_with_response,
    toFloat64(interaction_count) / nullIf(active_post_count, 0) AS avg_interaction_per_active_post,
    toFloat64(posts_with_response) / nullIf(active_post_count, 0) AS response_rate
FROM language_minute
WHERE bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY lang
ORDER BY interaction_count DESC, lang ASC;
```

Backend tính tỷ lệ `unknown = số bài có hoạt động thuộc unknown / tổng số bài có hoạt động của các ngôn ngữ` từ kết quả này, trước khi ẩn/lọc ngôn ngữ ở giao diện.

**Query top hashtag của một ngôn ngữ**

```sql
SELECT hashtag, uniqExactMerge(active_post_count_state) AS active_post_count
FROM language_hashtag_minute
WHERE lang = {lang:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY hashtag
ORDER BY active_post_count DESC, hashtag ASC
LIMIT {top_n:UInt32};
```

Thay bảng `_minute` bằng `_hour` khi biên cửa sổ căn giờ. Dùng `uniqExactMerge` để đếm distinct trên cả cửa sổ; không cộng số distinct từng phút. Các tỷ lệ tính sau khi gộp, không lấy trung bình tỷ lệ từng phút.

```json
{
  "lang": "vi",
  "new_post_count": 2,
  "active_post_count": 4,
  "active_authors": 2,
  "interaction_count": 6,
  "avg_interaction_per_active_post": 1.5,
  "posts_with_response": 2,
  "response_rate": 0.5,
  "top_hashtags": [{"hashtag": "dataengineering", "active_post_count": 3}]
}
```

**Query diễn biến theo giờ — có thể dùng làm đầu vào BR5**

```sql
SELECT
    bucket_time,
    lang,
    sumMerge(new_post_count_state) AS new_post_count,
    sumMerge(interaction_count_state) AS interaction_count
FROM language_hour
WHERE bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY bucket_time, lang
ORDER BY bucket_time, lang;
```

Hai số trên là số phát sinh trong từng giờ, có thể cộng tiếp theo thứ × giờ. Không dùng `active_post_count` thay cho số bài mới của BR5 vì một bài có thể nhận tương tác trong nhiều giờ. Query so sánh ngôn ngữ chỉ trả một tổng cho mỗi ngôn ngữ nên không giữ đủ chiều thời gian để dựng heatmap; dùng query theo giờ này.

**Bảng và MV theo topic–ngôn ngữ**

Giữ hai nguồn trên cho toàn tập và Top hashtag. Nhánh mới giữ nguyên năm state của `language_minute`, thêm `topic_id`; grain là `(bucket_time, topic_id, lang)`. Khóa `ORDER BY` phục vụ truy vấn, không phải unique constraint. Partition theo ngày UTC; chưa chốt TTL hoặc index phụ.

```sql
CREATE TABLE language_topic_minute
(
    topic_id String,
    lang LowCardinality(String),
    bucket_time DateTime('UTC'),
    new_post_count_state AggregateFunction(sum, UInt64),
    active_post_count_state AggregateFunction(uniqExact, String),
    author_count_state AggregateFunction(uniqExact, String),
    interaction_count_state AggregateFunction(sum, UInt64),
    responded_post_count_state AggregateFunction(uniqExact, Nullable(String))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, lang);

CREATE TABLE language_topic_hour AS language_topic_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, lang);
```

```sql
CREATE MATERIALIZED VIEW mv_language_topic_posts_minute
TO language_topic_minute AS
SELECT
    arrayJoin(topic_ids) AS topic_id,
    ifNull(nullIf(lang, ''), 'unknown') AS lang,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS new_post_count_state,
    uniqExactState(record_uri) AS active_post_count_state,
    uniqExactState(author_did) AS author_count_state,
    sumState(toUInt64(0)) AS interaction_count_state,
    uniqExactState(CAST(NULL AS Nullable(String))) AS responded_post_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY bucket_time, topic_id, lang;

CREATE MATERIALIZED VIEW mv_language_topic_interactions_minute
TO language_topic_minute AS
SELECT
    arrayJoin(subject_topic_ids) AS topic_id,
    subject_lang AS lang,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(0)) AS new_post_count_state,
    uniqExactState(subject_uri) AS active_post_count_state,
    uniqExactState(subject_author_did) AS author_count_state,
    sumState(toUInt64(1)) AS interaction_count_state,
    uniqExactState(if(
        interaction_type IN ('reply', 'quote'),
        CAST(subject_uri AS Nullable(String)),
        CAST(NULL AS Nullable(String))
    )) AS responded_post_count_state
FROM interaction_changes
GROUP BY bucket_time, topic_id, lang;

CREATE MATERIALIZED VIEW mv_language_topic_hour
TO language_topic_hour AS
SELECT
    topic_id, lang,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.new_post_count_state) AS new_post_count_state,
    uniqExactMergeState(m.active_post_count_state) AS active_post_count_state,
    uniqExactMergeState(m.author_count_state) AS author_count_state,
    sumMergeState(m.interaction_count_state) AS interaction_count_state,
    uniqExactMergeState(m.responded_post_count_state) AS responded_post_count_state
FROM language_topic_minute AS m
GROUP BY bucket_time, topic_id, lang;
```

Post dùng `topic_ids`/`lang`; tương tác dùng `subject_topic_ids`/`subject_lang` của bài đích. Ví dụ quote tiếng Anh nhắm bài tiếng Việt thuộc Data Engineering: nhánh bài mới dùng topic/ngôn ngữ của bài quote, nhánh tương tác dùng topic Data Engineering và ngôn ngữ vi của bài đích. Cả hai dùng event_time của post quote nguồn. BR4 vẫn tính self-engagement.

Mảng topic đã loại trùng ở 03; mỗi bài/tương tác đóng góp một lần cho từng topic khớp. Bài chưa khớp topic vẫn thuộc thống kê toàn tập nhưng không sinh dòng topic. Không cộng các topic để suy toàn tập vì nhãn có thể chồng lấn. Sơ đồ phía trên mô tả các nhánh toàn tập; ba MV topic bổ sung chạy song song từ cùng hai bảng chuẩn hóa, không JOIN các tổng ngôn ngữ với tổng topic.

**Query trong một topic**

```sql
SELECT
    lang,
    sumMerge(new_post_count_state) AS new_post_count,
    uniqExactMerge(active_post_count_state) AS active_post_count,
    uniqExactMerge(author_count_state) AS active_authors,
    sumMerge(interaction_count_state) AS interaction_count,
    uniqExactMerge(responded_post_count_state) AS posts_with_response,
    toFloat64(interaction_count) / nullIf(active_post_count, 0) AS avg_interaction_per_active_post,
    toFloat64(posts_with_response) / nullIf(active_post_count, 0) AS response_rate
FROM language_topic_minute
WHERE topic_id = {topic_id:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY lang
ORDER BY interaction_count DESC, lang ASC;
```

Dùng bảng giờ khi biên căn giờ; mọi state distinct merge trên cả cửa sổ. Tỷ lệ unknown tính từ active_post_count của mọi ngôn ngữ trong chính topic được chọn trước khi ẩn ngôn ngữ; mẫu số 0 trả null.

**Query diễn biến trong topic**

```sql
SELECT
    bucket_time,
    lang,
    sumMerge(new_post_count_state) AS new_post_count,
    sumMerge(interaction_count_state) AS interaction_count
FROM language_topic_hour
WHERE topic_id = {topic_id:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY bucket_time, lang
ORDER BY bucket_time, lang;
```

**Contract backend và giao diện BR4**

| Tham số / kết quả | Quy tắc |
|---|---|
| `topic_id` | Tùy chọn, tối đa một ID trong danh mục đã áp dụng. Không truyền: query `language_*`; có truyền: query `language_topic_*`. ID không hợp lệ báo lỗi; topic hợp lệ chưa được xử lý trả trạng thái chưa có dữ liệu, không tự chuyển sang toàn tập. |
| `from`, `to`, bucket, ngôn ngữ | Khoảng UTC `[from,to)`, căn phút/giờ. Áp dụng cùng scope cho bảng, bar, line, KPI và tỷ lệ unknown. Tỷ lệ unknown tính trước khi lọc ngôn ngữ hiển thị. |
| Scope response | Trả `scope.type=all` hoặc `topic`, ID topic thực áp dụng, khoảng thực tế và trạng thái dữ liệu; các row giữ field theo query BR4. |
| Top hashtag | Toàn tập đọc `language_hashtag_*`. Khi chọn topic, trả `top_hashtags=null`, `top_hashtags_status=unsupported_for_topic`; UI ẩn chart và hiện “Top hashtag theo topic chưa hỗ trợ”. Không dùng danh sách toàn tập hoặc mảng rỗng để giả lập kết quả theo topic. |
| Cấu hình | Chọn một topic chỉ query kết quả đã phân loại; không tự tạo topic, đổi rule hay xử lý lại lịch sử. |

Runtime BR4 đã có [migration 006](../clickhouse/migrations/006_language_rollups.sql) với sáu bảng/chín MV và [query so sánh topic–ngôn ngữ](../clickhouse/queries/br4_compare_topic_languages.sql); kiểm chứng xem [processing/N](../processing/README.md#n-hoạt-động-theo-ngôn-ngữ-br4). Tạo đủ bảng/MV trước khi nạp dữ liệu mới; lịch sử cần backfill có kiểm soát, không cộng trùng live/backfill. Post và tương tác đã có metadata từ processing/enrichment. API/UI và tỷ lệ unknown phía backend chưa triển khai. Nếu cần Top hashtag theo topic sau này phải thêm nguồn topic–ngôn ngữ–hashtag, chưa thuộc phạm vi này.

**Các điểm để tính tiếp**

- Đây là tập bài đã biết qua L1/L4 của demo. L4 thiên về bài đang nhận tương tác; backend cần nguồn độ phủ riêng, runtime hiện chưa có metric pending bền. Thiếu ngôn ngữ là `unknown`; thiếu bài đích chờ trong RAM tới lần flush, sau đó API lỗi/thiếu metadata thì log/bỏ theo 03.
- Metadata gốc cùng URI giữ nguyên khi entry còn trong Hazelcast; sau eviction/mất cache có thể lấy hoặc phân loại lại bằng rule mới. Hashtag output còn phụ thuộc labels snapshot của từng batch, nên không cam kết mọi dòng cùng URI có cùng nhãn mãi mãi. Sự kiện đến muộn hoặc chờ metadata được ghi về bucket `event_time` gốc, nên số của cửa sổ cũ có thể được bổ sung; tương tác phát sinh sau cửa sổ không cộng ngược vào đó. Chưa hỗ trợ snapshot as-of; lọc một topic dùng riêng `language_topic_*`, không dùng `language_*`.
- Bỏ qua update/delete; retry cùng token được kiểm chứng trong cửa sổ dedup 10000, chưa dedup nghiệp vụ cross-run hoặc bảo đảm exactly-once cho lỗi một phần MV. State distinct tránh lặp URI/DID nhưng state sum vẫn có thể đếm trùng khi replay khác run. Chi phí state exact, TTL và backfill chưa benchmark; SQL runtime đã được kiểm thử trên ClickHouse.

## F. BR5 — Dùng lại rollup để tìm khung giờ hoạt động cao điểm

**Câu hỏi:** Vào thứ và giờ nào một chủ đề, hashtag hoặc nhóm ngôn ngữ có nhiều bài mới hoặc tương tác phát sinh?

BR5 **query các bảng của BR1/BR3/BR4 rồi tính toán tại backend**, không tạo `activity_hour` hoặc MV riêng. Các nguồn đều đã gom theo `event_time`; lấy kết quả theo từng giờ, không lấy kết quả Top N hay tổng của cả cửa sổ.

**Dùng lại dữ liệu nào?**

| Phạm vi chọn | Nguồn đã có | Chỉ số lấy được |
|---|---|---|
| Một ngôn ngữ hoặc toàn tập | BR4: `language_hour` | Số bài mới và số tương tác theo giờ. |
| Một hashtag | BR1: `tag_hour` + BR3: `post_interaction_by_hashtag_hour` | BR1 cung cấp số bài mới; BR3 cung cấp số tương tác theo giờ. |
| Một topic | BR1: `topic_hour` + BR3: `post_interaction_by_topic_hour` | BR1 cung cấp số bài mới; BR3 cung cấp số tương tác theo giờ. |

BR2 không dùng cho phép tính này vì đếm bài mới khớp watchlist, không cung cấp toàn bộ bài mới và tương tác theo ngôn ngữ/hashtag/topic. `language_hashtag_hour` của BR4 cũng không thay thế hai nguồn hashtag trên: bảng đó đếm bài có hoạt động, không đếm số bài mới và tổng tương tác.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Người dùng
        participant User as Người dùng
    end
    box rgb(218,244,239) Tính toán BR5
        participant Backend as Backend
        participant Coverage as Độ phủ thu thập
    end
    box rgb(192,229,232) Bảng đã có
        participant Rollups as Rollup BR1 hoặc BR3 hoặc BR4
    end
    User->>Backend: Chọn phạm vi, khoảng ngày và múi giờ
    Backend->>Rollups: Query số phát sinh theo từng giờ
    Rollups-->>Backend: Bucket giờ và số bài hoặc tương tác
    Backend->>Coverage: Lấy các khoảng thu thập đủ dữ liệu
    Coverage-->>Backend: Khoảng đầy đủ hoặc thiếu dữ liệu
    Backend->>Backend: Đổi múi giờ và gom thứ cùng giờ
    Backend->>Backend: Tính trung bình và xếp hạng
    Backend-->>User: Heatmap và danh sách khung giờ
```

</div>

**Query theo ngôn ngữ — dùng BR4**

```sql
SELECT
    bucket_time,
    sumMerge(new_post_count_state) AS new_post_count,
    sumMerge(interaction_count_state) AS interaction_count
FROM language_hour
WHERE lang = {lang:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY bucket_time
ORDER BY bucket_time;
```

Toàn tập: bỏ điều kiện `lang`. Mỗi post có một ngôn ngữ chuẩn hóa, nên hai số đếm phát sinh có thể cộng qua các ngôn ngữ. Không lấy `active_post_count` làm số bài mới.

**Query theo hashtag — dùng BR1 và BR3**

```sql
SELECT
    bucket_time,
    sum(new_post_count) AS new_post_count,
    sum(interaction_count) AS interaction_count
FROM
(
    SELECT
        bucket_time,
        sumMerge(post_count_state) AS new_post_count,
        toUInt64(0) AS interaction_count
    FROM tag_hour
    WHERE tag = {hashtag:String}
        AND bucket_time >= {from:DateTime('UTC')}
        AND bucket_time < {to:DateTime('UTC')}
    GROUP BY bucket_time

    UNION ALL

    SELECT
        bucket_time,
        toUInt64(0) AS new_post_count,
        sumMerge(interaction_count_state) AS interaction_count
    FROM post_interaction_by_hashtag_hour
    WHERE hashtag = {hashtag:String}
        AND bucket_time >= {from:DateTime('UTC')}
        AND bucket_time < {to:DateTime('UTC')}
    GROUP BY bucket_time
)
GROUP BY bucket_time
ORDER BY bucket_time;
```

Nhánh BR3 cộng qua mọi `subject_uri` và `interaction_type`, không có `LIMIT Top N`. `UNION ALL` chỉ ghép hai số đếm theo giờ, không JOIN từng bài. Có thể chạy hai SELECT riêng và ghép theo `bucket_time` ở backend với cùng ý nghĩa.

**Query theo topic — dùng BR1 và BR3**

```sql
SELECT
    bucket_time,
    sum(new_post_count) AS new_post_count,
    sum(interaction_count) AS interaction_count
FROM
(
    SELECT
        bucket_time,
        sumMerge(post_count_state) AS new_post_count,
        toUInt64(0) AS interaction_count
    FROM topic_hour
    WHERE topic_id = {topic_id:String}
        AND bucket_time >= {from:DateTime('UTC')}
        AND bucket_time < {to:DateTime('UTC')}
    GROUP BY bucket_time

    UNION ALL

    SELECT
        bucket_time,
        toUInt64(0) AS new_post_count,
        sumMerge(interaction_count_state) AS interaction_count
    FROM post_interaction_by_topic_hour
    WHERE topic_id = {topic_id:String}
        AND bucket_time >= {from:DateTime('UTC')}
        AND bucket_time < {to:DateTime('UTC')}
    GROUP BY bucket_time
)
GROUP BY bucket_time
ORDER BY bucket_time;
```

Nhánh topic đã có đủ số bài mới và tương tác theo giờ; dùng cùng cách tính heatmap/xếp hạng bên dưới. Topic ID lấy từ cùng bộ cấu hình đã áp dụng ở 03 cho bài mới và bài đích. Bộ lọc đồng thời topic + ngôn ngữ hoặc hashtag + ngôn ngữ chưa được các query trên hỗ trợ.

**Tính toán để trả lời nghiệp vụ**

1. Chọn khoảng quan sát tối thiểu 7 ngày theo yêu cầu BR5, cùng bộ lọc và múi giờ cho toàn bộ phép tính. Biên query căn giờ khi đọc bảng giờ. Với múi giờ UTC+7, đổi mỗi bucket sang giờ địa phương rồi lấy `weekday` (1–7, thứ Hai là 1) và `hour` (0–23).
2. Dựng danh sách từng giờ trong khoảng quan sát và đối chiếu độ phủ collector. Giờ đã thu thập đầy đủ nhưng query không có dòng thì điền 0. Giờ thiếu dữ liệu hoặc còn tương tác chờ metadata thì đánh dấu partial; chỉ dùng giờ đủ dữ liệu để xếp hạng chính thức. Cách xác nhận độ đầy đủ là thông tin vận hành cần bổ sung, không suy từ số dòng rollup.
3. Với mỗi ô `(weekday, hour)`, đếm `covered_occurrences`: số lần xuất hiện của ô được quan sát đầy đủ. Cộng số bài mới và tương tác của **cùng các lần này** rồi tính:

   ```text
   avg_posts_per_occurrence = tổng bài mới / covered_occurrences
   avg_interactions_per_occurrence = tổng tương tác / covered_occurrences
   ```

   Ví dụ hai ngày thứ Hai ở khung 20:00–21:00 có 8 và 12 bài mới, 20 và 40 tương tác: trung bình là 10 bài và 30 tương tác mỗi lần xuất hiện. Không có lần đầy đủ thì kết quả là `null`, không phải 0.
4. Tạo hai heatmap hoặc cho người dùng chọn chỉ số: số bài mới trung bình và số tương tác trung bình. Xếp hạng giảm dần theo chỉ số được chọn; không cộng bài và tương tác thành một score tự đặt. Trả kèm số lần quan sát để người dùng biết căn cứ của thứ hạng.

Nếu múi giờ lệch nửa giờ/45 phút, dùng bảng `_minute` tương ứng để gom vào giờ địa phương rồi mới tính; không chia đôi số của bucket giờ. Giờ có DST cần phân biệt các lần xuất hiện bằng thời điểm UTC, không ghi đè hai bucket có cùng nhãn giờ địa phương.

```json
{
  "scope": {"type": "hashtag", "value": "ai"},
  "timezone": "Asia/Ho_Chi_Minh",
  "weekday": 1,
  "hour": 20,
  "covered_occurrences": 2,
  "new_post_count": 20,
  "interaction_count": 60,
  "avg_posts_per_occurrence": 10.0,
  "avg_interactions_per_occurrence": 30.0
}
```

Kết quả trả lời: **trong dữ liệu đã quan sát, khung thứ Hai 20:00–21:00 có mức hoạt động trung bình bao nhiêu và đứng ở đâu so với các khung khác**. Đây là xếp hạng khung giờ thường hoạt động nhiều, chưa phải phát hiện tăng đột biến so với baseline và không chứng minh đăng bài vào giờ đó sẽ nhận nhiều tương tác hơn.

SQL BR5 đã có ở [clickhouse/queries](../clickhouse/queries/br5_activity_all.sql), kiểm chứng ClickHouse cả grain giờ/phút theo [processing/O](../processing/README.md#o-sql-dữ-liệu-hoạt-động-br5). Phạm vi hiện tại chỉ SQL và kiểm thử; heatmap/xếp hạng, dữ liệu độ phủ và timezone để giai đoạn backend/API. BR5 kế thừa giới hạn nguồn: không trừ delete, retry token có giới hạn cửa sổ, chưa dedup nghiệp vụ cross-run; tương tác chờ L4 có thể bổ sung bucket cũ. Không cộng chéo hashtag/topic để suy tổng toàn tập.

## G. BR6 — Bài mới và tương tác mới theo tác giả, chủ đề

**Câu hỏi:** Trong chủ đề và khoảng thời gian đang chọn, tác giả nào đăng nhiều bài mới hoặc nhận nhiều tương tác mới?

Hai bảng `author_topic_minute` và `author_topic_hour`, nhóm theo `(bucket_time, topic_id, author_did)`. Hai MV nguồn ghi vào bảng phút, một MV gộp từ phút lên giờ. Không JOIN bài với tương tác: record tương tác đã có tác giả và topic của bài đích.

`bucket_time` luôn lấy từ **event_time của từng event**. A đăng bài P lúc 09:00, P nhận like lúc 20:00: A có 1 bài mới lúc 09:00 và 1 tương tác mới lúc 20:00, không cộng like về giờ tạo P.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Bảng cấp thấp
        participant Posts as post_changes
        participant Interactions as interaction_changes
    end
    box rgb(218,244,239) MV nguồn và bảng phút
        participant PostMV as mv_author_topic_posts_minute
        participant InteractionMV as mv_author_topic_interactions_minute
        participant Minute as author_topic_minute
    end
    box rgb(192,229,232) MV giờ và bảng giờ
        participant HourMV as mv_author_topic_hour
        participant Hour as author_topic_hour
    end
    Posts->>PostMV: Post create cùng topic và tác giả
    PostMV->>Minute: State bài mới
    Interactions->>InteractionMV: Tương tác cùng topic và tác giả bài đích
    InteractionMV->>Minute: State tương tác và người tương tác
    Minute->>HourMV: Block state mới
    HourMV->>Hour: Gộp state lên giờ
```

</div>

**Hai bảng rollup**

```sql
CREATE TABLE author_topic_minute
(
    topic_id String,
    author_did String,
    bucket_time DateTime('UTC'),
    new_post_count_state AggregateFunction(sum, UInt64),
    interaction_count_state AggregateFunction(sum, UInt64),
    engager_count_state AggregateFunction(uniqExact, Nullable(String))
)
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, author_did);

CREATE TABLE author_topic_hour AS author_topic_minute
ENGINE = AggregatingMergeTree
PARTITION BY toYYYYMMDD(bucket_time)
ORDER BY (bucket_time, topic_id, author_did);
```

Hai state sum đếm bài mới và tương tác mới. State distinct giữ DID người tương tác để trả thêm số người khác nhau theo yêu cầu BR6; `NULL` ở nhánh bài không đóng góp vào tập này. Không thêm ngôn ngữ hoặc metadata hiển thị vào rollup hiện tại.

**Ba MV**

```sql
CREATE MATERIALIZED VIEW mv_author_topic_posts_minute
TO author_topic_minute AS
SELECT
    arrayJoin(topic_ids) AS topic_id,
    author_did,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(1)) AS new_post_count_state,
    sumState(toUInt64(0)) AS interaction_count_state,
    uniqExactState(CAST(NULL AS Nullable(String))) AS engager_count_state
FROM post_changes
WHERE operation = 'create'
GROUP BY bucket_time, topic_id, author_did;

CREATE MATERIALIZED VIEW mv_author_topic_interactions_minute
TO author_topic_minute AS
SELECT
    arrayJoin(subject_topic_ids) AS topic_id,
    subject_author_did AS author_did,
    toStartOfMinute(event_time) AS bucket_time,
    sumState(toUInt64(0)) AS new_post_count_state,
    sumState(toUInt64(1)) AS interaction_count_state,
    uniqExactState(CAST(actor_did AS Nullable(String))) AS engager_count_state
FROM interaction_changes
WHERE actor_did != subject_author_did
GROUP BY bucket_time, topic_id, author_did;

CREATE MATERIALIZED VIEW mv_author_topic_hour
TO author_topic_hour AS
SELECT
    topic_id, author_did,
    toStartOfHour(m.bucket_time) AS bucket_time,
    sumMergeState(m.new_post_count_state) AS new_post_count_state,
    sumMergeState(m.interaction_count_state) AS interaction_count_state,
    uniqExactMergeState(m.engager_count_state) AS engager_count_state
FROM author_topic_minute AS m
GROUP BY bucket_time, topic_id, author_did;
```

`author_did` ở nhánh tương tác là **tác giả bài nhận tương tác**, không phải người like/repost. Nhánh này chỉ đếm create theo contract `interaction_changes`, mỗi tương tác đóng góp 1. Riêng BR6 giữ quy ước loại self-engagement trong tài liệu nghiệp vụ; BR3 vẫn tính self như đã chốt. `topic_ids`/`subject_topic_ids` đã loại trùng ở 03, mảng rỗng không sinh dòng.

**Query xếp hạng tác giả theo tương tác mới**

```sql
SELECT
    author_did,
    sumMerge(new_post_count_state) AS new_post_count,
    sumMerge(interaction_count_state) AS interaction_count,
    uniqExactMerge(engager_count_state) AS distinct_engagers
FROM author_topic_minute
WHERE topic_id = {topic_id:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY author_did
ORDER BY interaction_count DESC, author_did ASC
LIMIT {top_n:UInt32};
```

Xếp theo bài mới thì đổi thành `ORDER BY new_post_count DESC, author_did ASC`; theo số người tương tác thì dùng `distinct_engagers DESC`. Đọc bảng giờ bằng `author_topic_hour` khi biên cửa sổ căn giờ. Không cộng số distinct từng phút; luôn gộp state trên cả cửa sổ.

**Query diễn biến của một tác giả trong topic**

```sql
SELECT
    bucket_time,
    sumMerge(new_post_count_state) AS new_post_count,
    sumMerge(interaction_count_state) AS interaction_count
FROM author_topic_hour
WHERE topic_id = {topic_id:String}
    AND author_did = {author_did:String}
    AND bucket_time >= {from:DateTime('UTC')}
    AND bucket_time < {to:DateTime('UTC')}
GROUP BY bucket_time
ORDER BY bucket_time;
```

```json
{
  "topic_id": "data_engineering",
  "author_did": "<did-A>",
  "new_post_count": 3,
  "interaction_count": 12,
  "distinct_engagers": 7
}
```

**Các điểm để tính tiếp**

- Không chia `interaction_count / new_post_count` rồi gọi là tương tác trung bình mỗi bài: tương tác trong cửa sổ có thể tới bài cũ, kể cả tác giả có 0 bài mới. Chỉ số trung bình trong BR gốc chưa được cung cấp bởi schema này; nếu cần sẽ thiết kế mẫu số riêng, không suy từ hai số đếm hiện tại.
- Backend dự kiến lấy tên/handle theo batch qua L4 khi cần hiển thị, chưa triển khai; thiếu hồ sơ vẫn trả DID. Các bảng hiện chưa lọc ngôn ngữ. Không cộng các topic để suy tổng toàn tập vì một bài có thể thuộc nhiều topic.
- Runtime BR6 đã có [migration 007](../clickhouse/migrations/007_author_topic_rollups.sql), [SQL xếp hạng](../clickhouse/queries/br6_top_authors_by_interactions.sql) và kiểm thử theo [processing/P](../processing/README.md#p-tác-giả-và-topic-br6). Update/delete không rút đóng góp; retry cùng token trong cửa sổ dedup 10000, chưa dedup nghiệp vụ cross-run hoặc bảo đảm exactly-once toàn chuỗi. Tương tác chờ metadata giữ event_time gốc. Tạo đủ bảng/MV trước dữ liệu mới; backfill làm riêng, API/UI chưa triển khai.

## H. Cách cập nhật các bảng rollup

**Tổng hợp ánh xạ theo BR**

| BR | Bảng cấp thấp được đọc | MV | Bảng rollup được ghi |
|---|---|---|---|
| BR1 — phút | `post_changes` | `mv_tag_minute` | `tag_minute` |
| BR1 — giờ | `tag_minute` | `mv_tag_hour` | `tag_hour` |
| BR1 — topic/phút | `post_changes` | `mv_topic_minute` | `topic_minute` |
| BR1 — topic/giờ | `topic_minute` | `mv_topic_hour` | `topic_hour` |
| BR2 — phút | `post_watchlist_checks` | `mv_watchlist_minute` | `watchlist_minute` |
| BR2 — giờ | `watchlist_minute` | `mv_watchlist_hour` | `watchlist_hour` |
| BR3 — phút | `interaction_changes` | `mv_post_interaction_minute` | `post_interaction_minute` |
| BR3 — giờ | `post_interaction_minute` | `mv_post_interaction_hour` | `post_interaction_hour` |
| BR3 — hashtag/phút | `interaction_changes` | `mv_post_interaction_by_hashtag_minute` | `post_interaction_by_hashtag_minute` |
| BR3 — hashtag/giờ | `post_interaction_by_hashtag_minute` | `mv_post_interaction_by_hashtag_hour` | `post_interaction_by_hashtag_hour` |
| BR3 — chủ đề/phút | `interaction_changes` | `mv_post_interaction_by_topic_minute` | `post_interaction_by_topic_minute` |
| BR3 — chủ đề/giờ | `post_interaction_by_topic_minute` | `mv_post_interaction_by_topic_hour` | `post_interaction_by_topic_hour` |
| BR4 — bài | `post_changes` | `mv_language_posts_minute` | `language_minute` |
| BR4 — tương tác | `interaction_changes` | `mv_language_interactions_minute` | `language_minute` |
| BR4 — giờ | `language_minute` | `mv_language_hour` | `language_hour` |
| BR4 — topic/bài | `post_changes` | `mv_language_topic_posts_minute` | `language_topic_minute` |
| BR4 — topic/tương tác | `interaction_changes` | `mv_language_topic_interactions_minute` | `language_topic_minute` |
| BR4 — topic/giờ | `language_topic_minute` | `mv_language_topic_hour` | `language_topic_hour` |
| BR4 — hashtag/bài | `post_changes` | `mv_language_hashtag_posts_minute` | `language_hashtag_minute` |
| BR4 — hashtag/tương tác | `interaction_changes` | `mv_language_hashtag_interactions_minute` | `language_hashtag_minute` |
| BR4 — hashtag/giờ | `language_hashtag_minute` | `mv_language_hashtag_hour` | `language_hashtag_hour` |
| BR5 — đọc lại | Rollup BR1/BR3/BR4 theo phạm vi chọn | Không thêm MV; query và tính toán backend theo F | Không thêm bảng |
| BR6 — bài/phút | `post_changes` | `mv_author_topic_posts_minute` | `author_topic_minute` |
| BR6 — tương tác/phút | `interaction_changes` | `mv_author_topic_interactions_minute` | `author_topic_minute` |
| BR6 — giờ | `author_topic_minute` | `mv_author_topic_hour` | `author_topic_hour` |

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Nguồn chuẩn hóa
        participant Source as Bảng cấp thấp
    end
    box rgb(218,244,239) Rollup phút
        participant Minute as MV nguồn và bảng phút
    end
    box rgb(192,229,232) Rollup giờ
        participant Hour as MV giờ và bảng giờ
    end
    Source->>Minute: Insert block và tạo state
    Minute->>Hour: Insert block state và gộp lên giờ
```

</div>

**Cập nhật và đọc kết quả**

BR1–BR4 và BR6 dùng incremental MV, bảng đích `AggregatingMergeTree`, partition ngày theo `bucket_time`. BR5 query lại các rollup này, không thêm bảng/MV riêng. Không có lịch refresh hay bước dựng trạng thái hiện hành trong thiết kế hiện tại.

- MV nguồn nhận block mới insert vào bảng thấp; MV giờ nhận block state mới insert vào bảng phút. `sumState` tạo state, `sumMergeState` gộp lên giờ và `sumMerge` trả số cuối. State distinct dùng `uniqExactState`, `uniqExactMergeState` và `uniqExactMerge`; không cộng số distinct đã finalize từng bucket.
- BR1/BR3/BR4/BR6 đếm create đã thu thập, không điều chỉnh khi update/delete. BR6 loại self theo nghiệp vụ; BR3/BR4 tính cả self. BR2 đếm post-create khớp watchlist theo contract tại C và 03/C, không rút mention.
- Các cửa sổ là `[from,to)`, UTC; BR1/BR3/BR4/BR6 đặt đóng góp theo event_time của event tương ứng. BR2 theo event_time của post-create, tổng mention mới giới hạn trong cùng cửa sổ như C. BR5 đổi múi giờ rồi gom thứ × giờ như F.
- Truy vấn bảng phút cần biên căn phút, bảng giờ cần biên căn giờ. Sự kiện đến muộn hoặc chờ L4 được bổ sung vào bucket event_time gốc. Không lấy giờ gọi API thay giờ tương tác, không cộng counter API vào số stream và không tạo post-create giả từ L4.
- Tạo bảng/MV trước khi nạp dữ liệu mới; dữ liệu cũ cần backfill riêng, tránh nạp trùng qua cả MV và bước backfill. Dedup/replay chưa chốt; engine không tự bảo đảm mỗi event chỉ cộng một lần.
- Một bài có thể thuộc nhiều topic/hashtag: không cộng các nhóm nhãn để suy tổng toàn tập. Giữ metadata/nhãn nhất quán theo 03; đổi rule hoặc phân loại lại dữ liệu cũ cần xây lại rollup liên quan.
- Giờ có đủ dữ liệu nhưng không có hoạt động là 0; khoảng gián đoạn hoặc còn thiếu metadata phải báo partial. Độ phủ lấy từ collector/quá trình xử lý, không suy từ số dòng rollup.

Các MV không bảo đảm cập nhật đồng thời như một transaction; query đang nạp có thể thấy các nhánh ở tiến độ khác nhau. Runtime đã có normalized/rollup ở migration 001–007 và query BR1–BR6; kiểm thử storage/query ghi trong [processing README](../processing/README.md). Các SQL trong tài liệu là minh họa, không thay file migration/query thực thi. CH dùng token và cửa sổ dedup 10.000 block; sink interaction log/bỏ lỗi insert, source post/watchlist vẫn truyền lỗi cho Spark. Chưa có dedup nghiệp vụ cross-run, TTL/index phụ hoặc benchmark. Lần rà soát này đối chiếu tài liệu với mã nguồn, không chạy thêm SQL/runtime; Mermaid chưa preview trực quan.
