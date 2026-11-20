# Tài Liệu Thiết Kế BlueskyPulse — Record chuẩn hóa và cách gọi L4

**Phiên bản:** 5.2.0

**Ngày cập nhật:** 2026-11-16

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Runtime Hazelcast/RAM/Kafka, theo processing_system_design_vi.md; phục hồi nâng cao và UI để sau.

Tài liệu nối [raw L1/L2/L4 trong file 02](02_ingestion_vi.md) với dữ liệu xử lý: **L1/L2 biến đổi thành record nào để nạp ClickHouse**, và **khi nào/cách nào gọi L4**. Cách sử dụng các record để tổng hợp, xếp hạng và phục vụ từng BR sẽ thiết kế ở [file 04](04_serving_vi.md).

`post_changes` biểu diễn post-create đã quan sát. `interaction_changes` chỉ biểu diễn like/repost/reply/quote, mỗi dòng là một tương tác được nhận diện; tạo post thường không sinh record loại này. `topic_dictionary` và watchlist được lưu trong **Database ứng dụng của nhóm** (PostgreSQL theo file 01); runtime hiện quản lý qua CLI, API/UI quản lý được bàn giao sau. Processing đọc bộ cấu hình áp dụng cho đợt xử lý: topic sinh nhãn `topic_ids`/`subject_topic_ids`, watchlist sinh record `post_watchlist_checks`. ID cấu hình lấy từ Database; quan hệ bài nào khớp ID nào do processing suy ra.

**Quy ước:** JSON input là trích các field sử dụng từ `payload` nguồn; các giá trị `<...>` là ký hiệu minh họa. JSON output nhóm theo **bảng đích**, mỗi phần tử là một record chuẩn hóa. Theo [file 04 — các bảng thấp nhất](04_serving_vi.md#a-các-bảng-thấp-nhất--mỗi-bảng-một-loại-record-chuẩn-hóa), mỗi nhóm nạp vào bảng ClickHouse riêng cùng tên: `post_changes`, `interaction_changes`, `post_watchlist_checks`. Giữ nguyên field từng nhóm, kể cả `source_record_uri` của tương tác; không gom thành một bảng chung hay thêm `unit_type`. Spark ghi post/watchlist trực tiếp CH; interaction được enrich rồi publish Kafka kết quả để Spark sink riêng ghi CH. Bronze Parquet chỉ giữ Kafka nguồn, không archive response AppView. Ba bảng normalized cùng [migration 001](../clickhouse/migrations/001_normalized_tables.sql); rollup/MV ở 002–007. Metadata nguồn/lô/tọa độ Kafka và giờ xử lý giữ trong Bronze/state nội bộ. Riêng `ingest.ingest_time` luôn được lưu vào ba bảng normalized sau chuẩn hóa/Kafka enriched; MV ở migration 009 sao chép sang counter 008 khi attached, writer không ghi counter riêng. Lệnh check-counters --enable/--disable điều khiển runtime bằng ATTACH/DETACH PERMANENTLY; xem [04/A.1](04_serving_vi.md#a1-counter-theo-giờ-thu-thập-tách-khỏi-dữ-liệu-nghiệp-vụ).

**Phạm vi create-only:** collector nhận sự kiện nguồn rồi lọc phía client, chỉ publish commit-create thuộc post/like/repost sang Kafka nghiệp vụ; không giả định Bluesky có bộ lọc operation phía server. Processing tin cậy input này, không xử lý update/delete, không rút đóng góp khi bài hay tương tác bị xóa. Luồng live và tập backfill dùng cho demo cùng tuân theo ngữ nghĩa phát sinh create. Cơ chế dedup nghiệp vụ khi replay hoặc trộn live/backfill chưa chốt; retry insert có cửa sổ trong runtime không thay thế cơ chế đó.

**Quy ước thời gian:** `event_time` là `message.payload.record.createdAt` của record nguồn, chuẩn hóa UTC và giữ microsecond nếu nguồn cung cấp. Post/like/repost dùng giờ tạo của chính record đó; reply/quote dùng giờ tạo post nguồn chứa quan hệ. `post_watchlist_checks.event_time` kế thừa giờ tạo post được xét. Không lấy `payload.time`, giờ nhận hoặc giờ enrichment thay cho mốc này.

**Múi giờ thống nhất:** mọi timestamp được parse theo offset có trong nguồn rồi chuyển về UTC (+00:00), không bỏ offset để coi giờ local là UTC. Spark dùng session UTC; ClickHouse dùng `DateTime64(6, 'UTC')` khi triển khai writer. Dữ liệu thời gian trả qua API phải có timezone rõ ràng (`Z` hoặc `+00:00`); frontend tự chuyển sang múi giờ hiển thị, không ghi giờ hiển thị ngược vào dữ liệu nguồn.

| Mốc thời gian | Nguồn và mục đích |
|---|---|
| `event_time` | `record.createdAt` của record nguồn; dùng lọc khoảng thời gian và gom bucket thống kê theo lúc hoạt động phát sinh. Đây là giờ do record khai báo, không phải bằng chứng độc lập về đồng hồ thực tế của người tạo. |
| `post_created_at` | `record.createdAt` của chính post; bằng `event_time` trong post-create. |
| `subject_created_at` | `record.createdAt` của bài đích từ L1/L4; không dùng thay giờ phát sinh like/repost/reply/quote. |
| `message.payload.time`, `witnessedAt` nếu có | Mốc thông báo/quan sát nguồn; giữ trong raw để đối chiếu, không dùng thay `record.createdAt` cho thống kê create. |
| `ingest.ingest_time`, `kafka_timestamp`, `ingested_at` | Lần lượt là giờ collector tiếp nhận, timestamp Kafka và giờ micro-batch xử lý; phục vụ truy vết độ trễ/vận hành; riêng giờ collector luôn lưu trong normalized và được MV sao chép vào `*_check_counter.ingest_time` khi bật counter, không thay giờ nghiệp vụ. |
| Giờ gọi/nhận L4 | Không thay đổi thời gian phát sinh tương tác; runtime hiện không lưu field `fetched_at`. |

Ví dụ post tạo lúc 09:00 UTC, like tạo lúc 10:00 UTC, collector nhận like lúc 10:05 UTC và L4 trả metadata lúc 10:06 UTC: post thuộc bucket 09:00, like thuộc bucket 10:00. Chờ enrichment, retry hoặc chạy lại processing vẫn giữ các mốc phát sinh ban đầu. Một phút gom URI gọi L4 là lịch xử lý, không phải bucket thời gian nghiệp vụ. Không tự lấy giờ nhận, giờ xử lý hoặc giờ hiện tại để bù `createdAt` thiếu/sai. Kiểm thử chuẩn hóa phải dùng các mốc khác nhau để phát hiện việc lấy nhầm thời gian; không cần kiểm thử lỗi hạ tầng chuyên sâu cho yêu cầu này.

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. L1 → Record bài đăng](#a-l1--record-bài-đăng)
- [B. L1/L2 và L4 → Tương tác có metadata bài đích](#b-l1l2-và-l4--tương-tác-có-metadata-bài-đích)
- [C. Nội dung bài và Database → Record kiểm tra watchlist](#c-nội-dung-bài-và-database--record-kiểm-tra-watchlist)
- [D. L4 → Gom một phút, bổ sung trước khi nạp](#d-l4--gom-một-phút-bổ-sung-trước-khi-nạp)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 5.2.0 | 2026-11-16 | Nhóm BlueskyPulse | Normalized lưu ingest_time, MV ghi counter và ATTACH/DETACH điều khiển runtime. |
| 5.1.0 | 2026-11-16 | Nhóm BlueskyPulse | Truyền ingest_time Kafka tới ba counter tùy chọn, giữ nguyên schema normalized và event_time nghiệp vụ. |
| 5.0.1 | 2026-11-10 | Nhóm BlueskyPulse | Khôi phục sơ đồ gom getPosts và đồng bộ các sơ đồ post, interaction, watchlist với runtime hai stream. |
| 5.0.0 | 2026-11-10 | Nhóm BlueskyPulse | Hazelcast/Kafka/RAM, lọc hashtag enabled không interval, bỏ archive AppView và SQLite. |
| 4.14.0 | 2026-11-02 | Nhóm BlueskyPulse | Ba bảng normalized cùng migration 001, chỉ lưu nghiệp vụ; metadata collector/Kafka giữ tại Bronze và state xử lý. |
| 4.13.0 | 2026-11-02 | Nhóm BlueskyPulse | Chốt processing gọi getPosts và lưu raw L4 trực tiếp Bronze; triển khai tách tương tác, cache metadata chuẩn, nhóm chờ và worker gom tối đa một phút hoặc 25 URI. |
| 4.12.0 | 2026-11-02 | Nhóm BlueskyPulse | Ghi nhận watchlist PostgreSQL/CLI, snapshot batch và Silver checks BR2 đã triển khai. |
| 4.11.0 | 2026-11-02 | Nhóm BlueskyPulse | Triển khai topic_dictionary và phân loại post từ snapshot batch; text/hashtag đầy đủ trước lọc, không đổi schema Silver. |
| 4.10.0 | 2026-11-02 | Nhóm BlueskyPulse | Hashtag Silver chỉ giữ nhãn theo dõi; xét topic bằng hashtag đầy đủ trước lọc, snapshot theo batch và không backfill nhãn mới. |
| 4.9.0 | 2026-11-02 | Nhóm BlueskyPulse | Làm rõ metadata topic/ngôn ngữ dùng cho nhánh BR4 theo topic; không thêm lọc nguồn hoặc đổi schema Silver. |
| 4.8.0 | 2026-11-02 | Nhóm BlueskyPulse | Đồng bộ toàn bộ luồng và ví dụ create-only; BR2 đếm mention mới, bỏ nhánh update/delete và đối chiếu trạng thái còn hiệu lực. |
| 4.7.0 | 2026-10-31 | Nhóm BlueskyPulse | Chỉ lưu Bronze Parquet, chuẩn hóa từ Kafka micro-batch rồi insert Silver trực tiếp vào ClickHouse. |
| 4.6.0 | 2026-10-31 | Nhóm BlueskyPulse | Chốt create-only dùng record.createdAt làm event_time của post và từng tương tác; tách các mốc nguồn/tiếp nhận/xử lý/enrichment khỏi thời gian thống kê. |
| 1.0.0 | 2026-10-20 | Nhóm BlueskyPulse | Tạo khung tài liệu. |
| 1.1.0 | 2026-10-20 | Nhóm BlueskyPulse | Đề xuất xử lý P1–P6. |
| 2.0.0 | 2026-10-21 | Nhóm BlueskyPulse | Thiết kế luồng T1–T6 và nhóm các BR. |
| 3.0.0 | 2026-10-21 | Nhóm BlueskyPulse | Bỏ luồng dùng chung và phần truy vấn/kết quả phân tích; tách sáu BR, mô tả L đầu vào, biến đổi, JSON đầu ra và kiểu dữ liệu nạp ClickHouse. |
| 3.0.1 | 2026-10-21 | Nhóm BlueskyPulse | Sửa dấu phân cách trong nhãn của cả sáu sơ đồ Mermaid để tránh lỗi parse. |
| 3.1.0 | 2026-10-21 | Nhóm BlueskyPulse | Bỏ raw L3 và các bảng trạng thái/định danh khỏi sáu BR; đồng bộ JSON, ánh xạ field và sơ đồ theo L1/L2/L4; làm rõ yêu cầu bổ sung được gom và loại trùng. |
| 4.0.0 | 2026-10-21 | Nhóm BlueskyPulse | Tổ chức lại theo L1/L2/L4; tương tác thành từng dòng riêng, bỏ dòng post thường khỏi bảng tương tác; rút field nghiệp vụ, thêm record kiểm tra watchlist; chuyển chi tiết BR sang file 04. |
| 4.0.1 | 2026-10-21 | Nhóm BlueskyPulse | Chỉ nạp post_watchlist_checks khi có watchlist khớp, bỏ các dòng kết quả rỗng. |
| 4.1.0 | 2026-10-21 | Nhóm BlueskyPulse | Giữ các loại data unit, đồng bộ điểm nạp vật lý sang một bảng normalized_records theo thiết kế MV ở file 04. |
| 4.2.0 | 2026-10-22 | Nhóm BlueskyPulse | Tách lại mỗi loại record vào một bảng chuẩn hóa riêng, đồng bộ với layout MV rollup theo từng BR ở file 04. |
| 4.3.0 | 2026-10-22 | Nhóm BlueskyPulse | Bổ sung bảng trạng thái bài, quan hệ theo nguồn, watchlist theo bài và bảng tra quan hệ theo đích trong Scylla; chưa thiết kế batch/retry. |
| 4.4.0 | 2026-10-22 | Nhóm BlueskyPulse | Gỡ thiết kế các bảng trạng thái Scylla; giữ nguyên A–D và chuyển việc cập nhật phục vụ sang từng BR ở file 04. |
| 4.5.0 | 2026-10-22 | Nhóm BlueskyPulse | Bổ sung giờ tạo bài, chuẩn hóa tương tác create có đầy đủ metadata đích từ L1/L4; gom URI một phút trước khi insert, đồng bộ JSON và điều kiện chờ. |
| 4.5.1 | 2026-10-22 | Nhóm BlueskyPulse | Bổ sung nguồn Database cho topic/watchlist trong sơ đồ, tách database_config khỏi response API trong JSON và làm rõ field suy ra. |
| 4.5.2 | 2026-10-22 | Nhóm BlueskyPulse | Đồng bộ quy ước BR3 tính cả tương tác của chính tác giả. |

## A. L1 → Record bài đăng

Mỗi post-create tạo một record `post_changes`. Reply/quote vẫn là bài đăng nên cũng có record trong nhóm này; các tương tác mà chúng tạo ra được tách riêng ở B.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Input và cấu hình
        participant L1 as Kafka raw post-create
        participant Database as PostgreSQL và snapshot files
    end
    box rgb(218,244,239) Processing nguồn
        participant Pipeline as Pipeline trên driver
        participant Spark as Spark
    end
    box rgb(192,229,232) Metadata cache
        participant Cache as Hazelcast
    end
    box rgb(218,244,239) Output
        participant ClickHouse as post_changes
    end
    L1->>Pipeline: Micro-batch raw đã được lưu Bronze
    Pipeline->>Database: Lấy snapshot hashtag, topic và watchlist cho batch
    Database-->>Pipeline: Tập hashtag enabled và rule
    Pipeline->>Spark: Parse envelope và lấy post nguồn
    Spark-->>Pipeline: Post dùng seed cache
    Pipeline->>Pipeline: Python chuẩn hóa metadata và match topic từ hashtag gốc
    Pipeline->>Cache: put_if_absent theo URI
    Cache-->>Pipeline: Metadata chuẩn còn trong cache
    Pipeline->>Spark: to_post_changes dùng metadata chuẩn và rule
    Spark->>Spark: Lọc riêng hashtags theo tập enabled
    Spark-->>Pipeline: Post chuẩn hóa, giữ topic_ids từ nội dung đầy đủ
    Pipeline->>ClickHouse: Insert chunk tối đa 1000 dòng mặc định
    ClickHouse-->>Pipeline: Kết quả HTTP
```

</div>

**JSON input L1 — tạo post thường P**

```json
{
  "did": "<did-A>",
  "collection": "app.bsky.feed.post",
  "rkey": "<key-P>",
  "operation": "create",
  "time": "2026-10-21T02:00:02Z",
  "record": {
    "text": "Học Spark #DataEngineering",
    "langs": [
      "vi-VN"
    ],
    "tags": [
      "DataEngineering",
      "dataengineering"
    ],
    "createdAt": "2026-10-20T02:00:00Z"
  }
}
```

**Các field được biến đổi**

| Input L1 | Biến đổi | Field trong `post_changes` |
|---|---|---|
| `did + collection + rkey` | Ghép URI của chính post | `record_uri`: String. |
| `did`, `operation`, `record.createdAt` | Giữ tác giả, operation=create; parse giờ tạo record nguồn sang UTC | `author_did`, `operation`: String; `event_time`: DateTime64(6, UTC). |
| `record.text` | Giữ text gốc; tạo bản Unicode NFC/chữ thường, giữ dấu tiếng Việt | `text_raw`, `text_match`: Nullable(String). |
| `record.langs` | Lấy mã ngôn ngữ đầu tiên và phần chính; thiếu/sai → `unknown` | `lang`: Nullable(String); `vi-VN` → `vi`. |
| Facet loại hashtag và `record.tags` | Trích đầy đủ, chữ thường/NFC, loại trùng; dùng tập đầy đủ để xét topic rồi giao danh sách đang bật trong snapshot batch trước khi ghi Silver | `hashtags`: Array(String). |
| `record.createdAt` | Parse UTC, giữ giờ tạo do bài khai báo | `post_created_at`: Nullable(DateTime64(6, UTC)); giữ kiểu nullable theo schema, post-create hợp lệ phải có giờ tạo. |
| Text/hashtag của bài và `topic_dictionary` đọc từ Database ứng dụng | Khớp chủ đề theo cùng quy tắc B, loại nhãn trùng | `topic_ids`: Array(String); không khớp thì mảng rỗng. |
| `reply.parent.uri`, embed quote post | Tách đích reply/quote sang bước B; không lưu URI quan hệ trong post_changes | `subject_uri` của từng record tương tác, không gán root thành reply thứ hai. |

**JSON output nạp ClickHouse**

```json
{
  "post_changes": [
    {
      "record_uri": "at://<did-A>/app.bsky.feed.post/<key-P>",
      "operation": "create",
      "author_did": "<did-A>",
      "event_time": "2026-10-20T02:00:00Z",
      "text_raw": "Học Spark #DataEngineering",
      "text_match": "học spark #dataengineering",
      "lang": "vi",
      "hashtags": [
        "dataengineering"
      ],
      "post_created_at": "2026-10-20T02:00:00Z",
      "topic_ids": [
        "data_engineering"
      ]
    }
  ]
}
```

P không có reply/quote nên **không sinh dòng `interaction_changes`**. Bài có text rỗng nhưng chứa nội dung nhúng vẫn có thể là post hợp lệ. Bài thiếu ngôn ngữ vẫn được nạp với `lang=unknown`.

## B. L1/L2 và L4 → Tương tác có metadata bài đích

`interaction_changes` chỉ nhận **create hợp lệ** của like/repost/reply/quote. L2 cung cấp like/repost; L1 cung cấp quan hệ reply/quote. Mỗi quan hệ được bổ sung metadata của **bài nhận tương tác** trước khi nạp bảng thấp trong ClickHouse. Collector đã lọc create trước Kafka; processing không xây dựng nhánh update/delete và không lọc lại operation.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Input và cấu hình
        participant L1L2 as Kafka post, like và repost
        participant Database as PostgreSQL và snapshot files
    end
    box rgb(218,244,239) Stream nguồn
        participant Pipeline as Pipeline và Spark
        participant Buffer as EnrichmentBuffer Python
    end
    box rgb(192,229,232) Metadata
        participant Cache as Hazelcast
        participant AppView as L4 getPosts
    end
    box rgb(218,244,239) Output
        participant Kafka as Kafka enriched topic
        participant Sink as Spark interaction sink
        participant ClickHouse as interaction_changes
    end
    L1L2->>Pipeline: Batch create nguồn
    Pipeline->>Database: Lấy snapshot cấu hình trước xử lý batch
    Database-->>Pipeline: Hashtag enabled và topic rules
    Pipeline->>Pipeline: Tách like, repost, reply, quote và giữ event_time nguồn
    Pipeline->>Buffer: Candidates và snapshot của batch nguồn
    Buffer->>Cache: Tra metadata theo URI
    Cache-->>Buffer: Metadata đã biết
    alt Cache hit
        Buffer->>Kafka: Enrich, lọc hashtag và publish ngay
    else Cache miss
        Buffer->>Buffer: Gom URI tới ngưỡng 25 URI hoặc 1000 interaction hoặc 60 giây
        Buffer->>Cache: Tra lại cache trước HTTP
        opt Vẫn thiếu URI
            Buffer->>AppView: getPosts tối đa 25 URI
            AppView-->>Buffer: Post hoặc lỗi
            Buffer->>Buffer: Python kiểm tra, chuẩn hóa, phân loại topic
            Buffer->>Cache: put_if_absent metadata hợp lệ
        end
        alt Có metadata hợp lệ
            Buffer->>Kafka: Publish từng interaction đã enrich
        else Không lấy được bài
            Buffer->>Buffer: Log và bỏ interaction liên quan
        end
        Buffer->>Buffer: Clear nhóm và reset timer trước khi thêm tiếp
    end
    Kafka->>Sink: Micro-batch, mặc định tối đa 1000 offset
    Sink->>ClickHouse: Insert chunk hợp lệ tối đa 1000 dòng
    ClickHouse-->>Sink: Thành công hoặc lỗi insert được log và bỏ
```

</div>

**Input L2 — trích một like tới P**

```json
{
  "did": "<did-B>",
  "collection": "app.bsky.feed.like",
  "rkey": "<key-L>",
  "operation": "create",
  "time": "2026-10-21T02:05:02Z",
  "record": {
    "createdAt": "2026-10-21T02:05:00Z",
    "subject": {"uri": "at://<did-A>/app.bsky.feed.post/<key-P>"}
  }
}
```

Repost dùng cùng `record.subject.uri`, đổi collection và `interaction_type` thành `repost`. Với L1, `reply.parent.uri` là đích reply; embed quote là đích quote. Nếu post R vừa reply P vừa quote Q thì tạo hai quan hệ, lấy metadata P và Q riêng. Không lấy ngôn ngữ/text của R gán cho P/Q; không tính `reply.root` thành một reply thứ hai.

**Hai nguồn input riêng — snapshot P từ L4 và cấu hình topic đọc từ Database**

```json
{
  "getPosts_response": {
    "posts": [
      {
        "uri": "at://<did-A>/app.bsky.feed.post/<key-P>",
        "author": {
          "did": "<did-A>"
        },
        "record": {
          "text": "Học Spark #DataEngineering",
          "createdAt": "2026-10-20T02:00:00Z",
          "langs": [
            "vi-VN"
          ],
          "tags": [
            "DataEngineering"
          ]
        }
      }
    ]
  },
  "database_config": {
    "topic_dictionary": [
      {
        "topic_id": "data_engineering",
        "keywords": [
          "spark",
          "data engineering"
        ],
        "hashtags": [
          "dataengineering"
        ]
      }
    ]
  }
}
```

`getPosts_response` là dữ liệu API. `database_config` là nhãn minh họa phần cấu hình đọc riêng từ Database, không phải field của response `getPosts` và không phải tên một bảng mới. Đọc cấu hình theo đợt, không query Database cho từng like.

**Biến đổi trước khi insert**

1. Ghép `source_record_uri` từ DID/collection/rkey; giữ `actor_did`, loại tương tác; lấy `event_time` từ `record.createdAt` của like/repost hoặc post nguồn chứa reply/quote, không lấy giờ tạo bài đích hoặc `payload.time`.
2. Tra metadata Hazelcast; cache hit enrich/publish ngay. Cache miss gom theo URI và flush khi đạt 25 URI khác nhau OR tổng 1.000 interaction OR ngưỡng 60 giây mặc định từ phần tử đầu, theo D.
3. Ghép metadata bằng URI. Post AppView mới được chuẩn hóa bằng Python và match topic từ nội dung/hashtag đầy đủ, dùng topic rules của interaction đầu tiên cho URI trong nhóm. Cache hit dùng topic_ids đã lưu, không phân loại lại theo rule mới. Hashtag đầu ra được lọc theo labels của từng batch nguồn; topic rỗng không loại tương tác.
4. Chỉ phát record khi có URI, tác giả, text và giờ tạo hợp lệ của bài đích. `text=""`, `subject_lang="unknown"`, hashtag/topic rỗng đều có thể hợp lệ; không nhầm chúng với việc API chưa trả post.
5. Publish từng interaction lên Kafka kết quả. Consumer Spark riêng kiểm tra payload rồi insert theo chunk vào `interaction_changes`, mặc định tối đa 1.000 dòng/request; không lưu Silver Parquet. Mỗi interaction mang metadata đích riêng dù nhiều interaction dùng chung entry cache.

**JSON output — like L của B tới P**

```json
{
  "interaction_changes": [{
    "source_record_uri": "at://<did-B>/app.bsky.feed.like/<key-L>",
    "operation": "create",
    "interaction_type": "like",
    "actor_did": "<did-B>",
    "subject_uri": "at://<did-A>/app.bsky.feed.post/<key-P>",
    "event_time": "2026-10-21T02:05:00Z",
    "subject_author_did": "<did-A>",
    "subject_created_at": "2026-10-20T02:00:00Z",
    "subject_text": "Học Spark #DataEngineering",
    "subject_lang": "vi",
    "subject_hashtags": ["dataengineering"],
    "subject_topic_ids": ["data_engineering"]
  }]
}
```

Cùng metadata P được gắn vào repost tới P hoặc reply tới P, nhưng giữ URI nguồn/actor/loại/thời điểm của từng tương tác. Quote tới Q phải mang metadata Q. Giữ cả tương tác của chính tác giả trên bài của mình; BR3 và BR4 đều tính các tương tác này.

| Field | Ý nghĩa |
|---|---|
| `source_record_uri`, `interaction_type` | Nhận diện nguồn và một trong bốn loại tương tác; chưa chốt dedup. |
| `operation` | Luôn `create` trong bảng chuẩn hóa tương tác hiện tại. |
| `actor_did` | Người thực hiện tương tác. |
| `subject_uri`, `subject_author_did` | Bài đích và tác giả **bài đích**, không phải tác giả post reply/quote nguồn. |
| `event_time` | Giờ tạo tương tác từ `record.createdAt` của record nguồn. Gom/chờ API không được thay mốc này bằng `payload.time`, giờ nhận, giờ xử lý hoặc giờ gọi API. |
| `subject_created_at` | `record.createdAt` của bài đích, UTC; dùng chọn tập bài tạo trong khoảng phân tích. Không phải `event_time` hay `fetched_at`. |
| `subject_text`, `subject_lang` | Nội dung để hiển thị, ngôn ngữ để lọc và so sánh. |
| `subject_hashtags` | Hashtag lấy từ metadata đầy đủ bài đích L1/getPosts, chuẩn hóa rồi giao danh sách đang bật trong snapshot batch nguồn; không tự gán nhãn không có trong bài. Topic phải khớp trước lọc. |
| `subject_topic_ids` | Processing khớp bài với `topic_dictionary` đọc từ Database; các phần tử là `topic_id` của những mục cấu hình khớp, không phải nhãn do Bluesky trả về. |

**Hashtag theo dõi:** PostgreSQL `tracked_hashtags(hashtag,enabled)` là tập nhãn được giữ. Đọc/freeze theo batch; không có interval hay so event_time với lúc bật/tắt. Cache giữ hashtag đầy đủ để phân loại topic; output là giao tập hợp với snapshot batch nguồn. Không tự tính lại output cũ.

**Topic runtime cho post:** dictionary ở PostgreSQL gồm ID/tên, keywords, hashtag rule và enabled. Khớp OR giữa các rule, Unicode NFC/chữ thường, biên từ/cụm từ (không substring tùy ý), hashtag exact; mỗi ID xuất hiện một lần. Topic luôn dùng `_content` đầy đủ trước lọc hashtag theo dõi. Snapshot topic bền theo batch, sửa/bật/tắt áp dụng cho batch mới, retry giữ rule cũ, không tự phân loại lại lịch sử đã ghi. Hashtag đầu ra lọc theo danh sách enabled, không xét interval; topic dùng nội dung đầy đủ. CLI và kết quả nghiệm thu tại [processing/J](../processing/README.md#j-dictionary-topic-và-br1). Nhánh tương tác/L4 chạy bằng buffer Python trong stream nguồn, rồi qua Spark sink riêng ở [processing/L](../processing/README.md#l-tương-tác-và-enrichment-l4).

**Phục vụ BR4 theo topic:** `post_changes.topic_ids` kết hợp `lang` cho nhánh bài mới; `interaction_changes.subject_topic_ids` kết hợp `subject_lang` cho nhánh tương tác. Topic/ngôn ngữ của bài reply/quote nguồn không thay topic/ngôn ngữ của bài đích. 04/E mở từng topic đã loại trùng để tổng hợp; không cần thêm field Silver hoặc lọc bỏ bài không khớp topic. Dictionary, enrichment và rollup BR4 đã triển khai tại migration 006; API/UI và phần báo độ phủ còn để sau.

**Tính nhất quán metadata:** Hazelcast giữ metadata đầu tiên theo URI trong thời gian entry tồn tại bằng put_if_absent, dùng chung cho post Kafka và getPosts. Sau LRU eviction, bài có thể được lấy lại và phân loại bằng rule mới; không tự sửa các dòng CH đã ghi. Không có state SQLite hay TTL. Không lưu cache riêng cho từng like.

“Đủ metadata” là điều kiện nạp của bảng chuẩn hóa, không phải cam kết AppView luôn lấy được mọi bài. Interaction chờ trong RAM tới lần flush; nếu AppView lỗi hoặc không trả metadata hợp lệ thì log/bỏ ở lần đó. Raw Kafka/Bronze vẫn giữ sự kiện nguồn, nhưng runtime không tự replay để bù. Chưa có nguồn độ phủ hoặc số pending bền cho backend. Không thêm record thiếu metadata vào bảng phục vụ rồi coi đó là bài `unknown`.

## C. Nội dung bài và Database → Record kiểm tra watchlist

**Runtime:** đã có `watchlist_dictionary` PostgreSQL, CLI tạo/sửa/bật/tắt/list, snapshot bền theo batch và `post_watchlist_checks` trực tiếp ClickHouse. Khớp OR từ/cụm từ literal theo biên từ Unicode trên text_match; mỗi bài/watchlist một phần tử matches chứa keyword khớp đã loại trùng. Sửa cấu hình áp dụng batch mới, retry giữ snapshot cũ, không tự tính lại lịch sử. Chi tiết và nghiệm thu Docker tại [processing/K](../processing/README.md#k-watchlist-và-mention-mới-br2); chưa có baseline/cảnh báo hoặc API/UI.

Runtime hiện dùng CLI lưu `watchlist_id`, tên và keywords/enable trong PostgreSQL. Pipeline đọc snapshot watchlist trước khi xử lý mỗi batch nguồn rồi truyền rule cho Spark; API/UI quản lý và ngưỡng cảnh báo thuộc phần bàn giao sau, không phải field hiện có của dictionary hoặc post Bluesky. Spark đối chiếu nội dung bài đã chuẩn hóa, **chỉ sinh record `post_watchlist_checks` khi bài khớp ít nhất một watchlist**. Không khớp thì bỏ qua record kiểm tra này để tránh lưu kết quả rỗng. Record có kết quả được nạp vào bảng riêng `post_watchlist_checks`; phần đếm mention/cảnh báo nằm ở 04.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Cấu hình nghiệp vụ
        participant CLI as CLI quản lý watchlist
        participant Database as PostgreSQL
        participant Files as Snapshot files
    end
    box rgb(218,244,239) Stream nguồn
        participant Pipeline as Pipeline trên driver
        participant Spark as Spark
    end
    box rgb(192,229,232) Output
        participant ClickHouse as post_watchlist_checks
    end
    CLI->>Database: Lưu watchlist và keywords
    Pipeline->>Files: Tìm snapshot theo batch_id
    alt Batch đã có snapshot
        Files-->>Pipeline: Rule cũ đã kiểm tra checksum
    else Batch mới
        Pipeline->>Database: Đọc watchlist enabled
        Database-->>Pipeline: watchlist_id và keywords
        Pipeline->>Files: Đóng băng snapshot batch
    end
    Pipeline->>Spark: Post nguồn chuẩn hóa và compiled watchlist rules
    Spark->>Spark: Khớp từ hoặc cụm từ literal trên text_match
    Spark-->>Pipeline: Chỉ checks có matches khác rỗng
    opt Có ít nhất một check hợp lệ
        Pipeline->>ClickHouse: Insert chunk tối đa 1000 dòng mặc định
    end
```

</div>

**JSON input — bài P đã chuẩn hóa và dữ liệu watchlist từ Database**

```json
{
  "post": {
    "record_uri": "at://<did-A>/app.bsky.feed.post/<key-P>",
    "operation": "create",
    "event_time": "2026-10-20T02:00:00Z",
    "text_match": "học spark #dataengineering"
  },
  "database_config": {
    "watchlists": [
      {
        "watchlist_id": "wl_spark",
        "keywords": [
          "Spark",
          "Apache Spark"
        ]
      },
      {
        "watchlist_id": "wl_database",
        "keywords": [
          "PostgreSQL"
        ]
      }
    ]
  }
}
```

Trong ví dụ này, `post` đến từ xử lý L1; `database_config.watchlists` được đọc từ Database ứng dụng, không phải nội dung Jetstream.

Chuẩn hóa keyword bằng Unicode NFC/chữ thường như `text_match`, rồi khớp từ/cụm từ theo rule. Ví dụ này khớp `spark` của `wl_spark`, không khớp `apache spark` hoặc `postgresql`. Việc một keyword xuất hiện nhiều lần không tạo thêm một phần tử watchlist trong kết quả.

**JSON output nạp ClickHouse**

```json
{
  "post_watchlist_checks": [
    {
      "record_uri": "at://<did-A>/app.bsky.feed.post/<key-P>",
      "operation": "create",
      "event_time": "2026-10-20T02:00:00Z",
      "matches": [
        {
          "watchlist_id": "wl_spark",
          "matched_keywords": ["spark"]
        }
      ]
    }
  ]
}
```

| Field kết quả | Kiểu dữ liệu | Ý nghĩa |
|---|---|---|
| `record_uri` | String | Bài vừa được kiểm tra. |
| `operation`, `event_time` | String; DateTime64(6, UTC) | Luôn create; giờ tạo từ record.createdAt của post được xét. |
| `matches` | Array(Tuple(watchlist_id String, matched_keywords Array(String))) | Kết quả processing so khớp bài với cấu hình Database; `watchlist_id` và keyword ứng viên lấy từ cấu hình, còn danh sách thực sự khớp do processing xác định. |

Không khớp watchlist nào thì **không tạo dòng trong `post_watchlist_checks`**. Mỗi post-create khớp một watchlist đóng góp một mention mới, dù khớp nhiều keyword của watchlist đó. Một post có thể đóng góp cho nhiều watchlist khác nhau; không cộng các watchlist để suy tổng số bài duy nhất.

Không kiểm tra lại khi bài update/delete và không phát record rút mention. Kết quả dùng để đếm **mention phát sinh trong cửa sổ**, không mô tả số bài hiện còn khớp. File 04/C nhận đúng record create này, không cần JOIN lịch sử để dựng trạng thái còn hiệu lực.

## D. L4 → Gom một phút, bổ sung trước khi nạp

Cache metadata dùng Hazelcast URI → JSON đã chuẩn hóa và phân loại topic, LRU 10.000 entry/member. Post Kafka được seed vào cache trước khi tách interaction; cache hit enrich/publish ngay. Cache miss gom URI → list interaction trong RAM, flush khi đạt **25 URI OR tổng 1.000 interaction OR 60 giây mặc định từ phần tử đầu**. Đây là ngưỡng bắt đầu xử lý, chưa tính thời gian chờ lock, HTTP và publish; cấu hình có thể tăng ngưỡng thời gian.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Nhận tương tác và lịch
        participant Source as Pipeline nguồn
        participant Timer as Timer thread
    end
    box rgb(218,244,239) Nhóm chờ trong Python driver
        participant Buffer as EnrichmentBuffer
        participant Cache as Hazelcast
    end
    box rgb(192,229,232) HTTP metadata
        participant AppView as AppView getPosts
    end
    box rgb(218,244,239) Bàn giao đầu ra
        participant Publisher as InteractionPublisher
        participant Kafka as Kafka enriched topic
    end
    Source->>Buffer: Candidates kèm labels và topic rules của batch
    Buffer->>Cache: Tra URI theo nhóm
    Cache-->>Buffer: Metadata đã có
    loop Từng candidate, dưới cùng lock
        Buffer->>Buffer: Flush nhóm cũ nếu deadline đã tới
        alt Có metadata
            Buffer->>Publisher: publish interaction đã enrich
            Publisher->>Kafka: Enqueue một message
        else Thiếu metadata
            Buffer->>Buffer: Append dict theo URI, chỉ đặt timer nếu nhóm rỗng
        end
        opt Đủ 25 URI hoặc 1000 interaction
            Buffer->>Buffer: Flush nhóm ngay
        end
    end
    Buffer->>Publisher: Kết thúc add, chờ producer.flush
    Timer->>Buffer: Kiểm tra deadline mỗi giây dù Kafka idle
    opt Nhóm cần flush bởi count, timer hoặc dừng bình thường
        Buffer->>Buffer: Giữ lock, chặn arrival mới vào nhóm
        Buffer->>Cache: Tra lại toàn bộ URI chờ
        Cache-->>Buffer: Metadata mới có trong thời gian chờ
        opt Còn URI thiếu
            Buffer->>AppView: getPosts tối đa 25 URI, không retry
            AppView-->>Buffer: Post truy xuất được hoặc lỗi
            Buffer->>Buffer: Validate, chuẩn hóa Python và match topic
            Buffer->>Cache: put_if_absent post hợp lệ
            Cache-->>Buffer: Metadata chuẩn theo URI
        end
        loop Từng URI và interaction của nhóm
            alt Có metadata hợp lệ
                Buffer->>Publisher: publish interaction đã enrich
                Publisher->>Kafka: Một interaction / message
            else Metadata thiếu hoặc sai
                Buffer->>Buffer: Log và bỏ interaction phụ thuộc URI
            end
        end
        Buffer->>Publisher: flush, thư viện xử lý delivery và native retry
        Buffer->>Buffer: finally clear dict/count và reset timer
        Buffer->>Buffer: Nhả lock, cho phép add vào nhóm tiếp theo
    end
```

</div>

Ví dụ 800 interaction cùng URI chỉ chiếm một key nhưng tính 800 vào ngưỡng tổng; thêm 200 interaction thì flush mà không cần chờ đủ 25 URI. Nếu có 25 URI nhưng mới 30 interaction thì cũng flush. Timer không reset do arrival mới; sau flush, nhóm mới bắt đầu timer khi nhận miss đầu tiên. `last_request` riêng vẫn giữ khoảng cách giữa request AppView.

getPosts tối đa 25 URI/request; ghép response bằng URI, không dựa vào thứ tự trả về. Post mới được chuẩn hóa bằng Python trên driver, không tạo thêm Spark job cho HTTP response. Không archive request/response; API lỗi/429, thiếu hoặc sai metadata thì log/bỏ interaction liên quan. Post hợp lệ được cache đầy đủ; chỉ output lọc hashtag theo labels của batch nguồn. Khi lấy mới, topic dùng rule của interaction đầu tiên của URI trong nhóm; cache hit giữ topic_ids đang có. Watchlist không áp dụng cho post L4. Không tạo post-create giả hoặc dùng counter API thay stream activity.

Cả hit/miss publish topic `bsky.enriched.interactions`, key `subject_uri`, message `{"schema_version":1,"interaction":{...}}`. Các ví dụ JSON nhóm theo bảng ở A–C là output logic, không phải Kafka envelope thực tế; field `interaction` chứa một record tương ứng phần tử `interaction_changes` ở B. Producer retry native theo JSON config kafka-python, lỗi cuối cùng log/bỏ, không vòng retry tự viết.

Sink Spark riêng giới hạn mặc định 1.000 offset/trigger, kiểm tra schema/UTC và insert CH tối đa 1.000 dòng/request. CH urllib không native retry; lỗi insert dạng RuntimeError log/bỏ chunk và callback hoàn tất để checkpoint riêng tiến tiếp. Lỗi kiểm tra bảng đích trước khi stream chạy vẫn chặn startup. Crash có thể mất RAM, replay raw có thể trùng; không có SQLite/outbox/phục hồi nâng cao.

Chi tiết schema và vòng đời: [processing system design](processing_system_design_vi.md#c3-enrichment-tương-tác).
