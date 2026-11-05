# Tài Liệu Thiết Kế BlueskyPulse — Record chuẩn hóa và cách gọi L4

**Phiên bản:** 4.14.0

**Ngày cập nhật:** 2026-11-02

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Đề xuất dạng record sau biến đổi, chưa chốt cấu hình triển khai.

Tài liệu nối [raw L1/L2/L4 trong file 02](02_ingestion_vi.md) với dữ liệu xử lý: **L1/L2 biến đổi thành record nào để nạp ClickHouse**, và **khi nào/cách nào gọi L4**. Cách sử dụng các record để tổng hợp, xếp hạng và phục vụ từng BR sẽ thiết kế ở [file 04](04_serving_vi.md).

`post_changes` biểu diễn post-create đã quan sát. `interaction_changes` chỉ biểu diễn like/repost/reply/quote, mỗi dòng là một tương tác được nhận diện; tạo post thường không sinh record loại này. `topic_dictionary` và watchlist do nhóm hoặc người dùng tạo qua ứng dụng, được lưu trong **Database ứng dụng của nhóm** (PostgreSQL theo file 01). Processing đọc bộ cấu hình áp dụng cho đợt xử lý: topic sinh nhãn `topic_ids`/`subject_topic_ids`, watchlist sinh record `post_watchlist_checks`. ID cấu hình lấy từ Database; quan hệ bài nào khớp ID nào do processing suy ra.

**Quy ước:** JSON input là trích các field sử dụng từ `payload` nguồn; các giá trị `<...>` là ký hiệu minh họa. JSON output nhóm theo **bảng đích**, mỗi phần tử là một record chuẩn hóa. Theo [file 04 — các bảng thấp nhất](04_serving_vi.md#a-các-bảng-thấp-nhất--mỗi-bảng-một-loại-record-chuẩn-hóa), mỗi nhóm nạp vào bảng ClickHouse riêng cùng tên: `post_changes`, `interaction_changes`, `post_watchlist_checks`. Giữ nguyên field từng nhóm, kể cả `source_record_uri` của tương tác; không gom thành một bảng chung hay thêm `unit_type`. Spark chuẩn hóa trong bộ nhớ rồi insert trực tiếp vào ClickHouse; chỉ raw Bronze lưu Parquet theo file 01. Ba bảng normalized cùng [migration 001](../clickhouse/migrations/001_normalized_tables.sql); rollup/MV ở 002–004. Metadata tiếp nhận như nguồn/lô/giờ nhận/tọa độ Kafka giữ trong Bronze và state nội bộ, không nạp vào bảng normalized ClickHouse.

**Phạm vi create-only:** collector nhận sự kiện nguồn rồi lọc phía client, chỉ publish commit-create thuộc post/like/repost sang Kafka nghiệp vụ; không giả định Bluesky có bộ lọc operation phía server. Processing tin cậy input này, không xử lý update/delete, không rút đóng góp khi bài hay tương tác bị xóa. Luồng live và tập backfill dùng cho demo cùng tuân theo ngữ nghĩa phát sinh create. Cơ chế dedup nghiệp vụ khi replay hoặc trộn live/backfill chưa chốt; retry insert có cửa sổ trong runtime không thay thế cơ chế đó.

**Quy ước thời gian:** `event_time` là `message.payload.record.createdAt` của record nguồn, chuẩn hóa UTC và giữ microsecond nếu nguồn cung cấp. Post/like/repost dùng giờ tạo của chính record đó; reply/quote dùng giờ tạo post nguồn chứa quan hệ. `post_watchlist_checks.event_time` kế thừa giờ tạo post được xét. Không lấy `payload.time`, giờ nhận hoặc giờ enrichment thay cho mốc này.

**Múi giờ thống nhất:** mọi timestamp được parse theo offset có trong nguồn rồi chuyển về UTC (+00:00), không bỏ offset để coi giờ local là UTC. Spark dùng session UTC; ClickHouse dùng `DateTime64(6, 'UTC')` khi triển khai writer. Dữ liệu thời gian trả qua API phải có timezone rõ ràng (`Z` hoặc `+00:00`); frontend tự chuyển sang múi giờ hiển thị, không ghi giờ hiển thị ngược vào dữ liệu nguồn.

| Mốc thời gian | Nguồn và mục đích |
|---|---|
| `event_time` | `record.createdAt` của record nguồn; dùng lọc khoảng thời gian và gom bucket thống kê theo lúc hoạt động phát sinh. Đây là giờ do record khai báo, không phải bằng chứng độc lập về đồng hồ thực tế của người tạo. |
| `post_created_at` | `record.createdAt` của chính post; bằng `event_time` trong post-create. |
| `subject_created_at` | `record.createdAt` của bài đích từ L1/L4; không dùng thay giờ phát sinh like/repost/reply/quote. |
| `message.payload.time`, `witnessedAt` nếu có | Mốc thông báo/quan sát nguồn; giữ trong raw để đối chiếu, không dùng thay `record.createdAt` cho thống kê create. |
| `ingest.ingest_time`, `kafka_timestamp`, `ingested_at` | Lần lượt là giờ collector tiếp nhận, timestamp Kafka và giờ micro-batch xử lý; chỉ phục vụ truy vết độ trễ/vận hành. |
| `fetched_at` | Giờ gọi/nhận enrichment L4; không thay đổi thời gian phát sinh tương tác. |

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
    box rgb(192,229,232) Input từ file 02
        participant Input as L1 - Post
    end
    box rgb(218,244,239) Biến đổi
        participant Spark as Spark
    end
    box rgb(192,229,232) Output
        participant ClickHouse as ClickHouse - các bảng chuẩn hóa
    end
    Input->>Spark: JSON post-create
    Spark->>Spark: Ghép URI, chuẩn hóa text / lang / hashtag / thời gian
    Spark->>Spark: Tách URI reply và quote sang bước tương tác
    Spark->>ClickHouse: post_changes - một dòng cho bài mới
    opt Post có reply hoặc quote trong nội dung nhận được
        Spark->>Spark: Chuyển quan hệ sang B để bổ sung trước khi insert
    end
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
| Facet loại hashtag và `record.tags` | Trích đầy đủ, chữ thường/NFC, loại trùng; dùng tập đầy đủ để xét topic rồi giao danh sách theo dõi hợp lệ theo event_time trước khi ghi Silver | `hashtags`: Array(String). |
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
    box rgb(192,229,232) Input
        participant L1 as L1 post reply và quote
        participant L2 as L2 like và repost
        participant L4 as L4 getPosts
        participant Database as Database ứng dụng của nhóm
    end
    box rgb(218,244,239) Chuẩn hóa
        participant Spark as Spark
    end
    box rgb(192,229,232) Output
        participant ClickHouse as interaction_changes
    end
    L1->>Spark: Create post có reply hoặc quote
    L2->>Spark: Create like hoặc repost
    Spark->>Spark: Tách quan hệ và gom URI bài đích trong một phút
    Spark->>L4: Nhóm URI thiếu metadata theo mục D
    L4-->>Spark: Bài đích truy xuất được
    Spark->>Database: Đọc topic_dictionary áp dụng cho đợt xử lý
    Database-->>Spark: topic_id và keyword và hashtag cấu hình
    Spark->>Spark: Chuẩn hóa metadata và khớp topic_dictionary
    alt Metadata đầy đủ
        Spark->>ClickHouse: Record tương tác kèm metadata bài đích
    else Chưa lấy được bài
        Spark->>Spark: Giữ chờ và chưa insert
    end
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
2. Tra snapshot đích đã có; URI còn thiếu được loại trùng và gom tối đa một phút hoặc đủ 25 URI thì gửi sớm, chia request `getPosts` theo D.
3. Ghép snapshot bằng URI; chuẩn hóa text, ngôn ngữ, hashtag cùng quy tắc L1. Khớp `database_config.topic_dictionary` đã đọc từ Database theo từ/cụm từ hoặc hashtag, không phải substring tùy ý; một topic chỉ xuất hiện một lần. Topic chưa khớp thì mảng rỗng, không loại tương tác.
4. Chỉ phát record khi có URI, tác giả, text và giờ tạo hợp lệ của bài đích. `text=""`, `subject_lang="unknown"`, hashtag/topic rỗng đều có thể hợp lệ; không nhầm chúng với việc API chưa trả post.
5. Insert trực tiếp theo batch vào `interaction_changes` trong ClickHouse; không lưu Silver Parquet. Mọi record trong batch vẫn giữ metadata bài đích riêng dù nhiều tương tác dùng chung snapshot.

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
| `subject_hashtags` | Hashtag lấy từ metadata đầy đủ bài đích L1/getPosts, chuẩn hóa rồi giao danh sách theo dõi theo event_time tương tác; không tự gán nhãn không có trong bài. Topic phải khớp trước lọc. |
| `subject_topic_ids` | Processing khớp bài với `topic_dictionary` đọc từ Database; các phần tử là `topic_id` của những mục cấu hình khớp, không phải nhãn do Bluesky trả về. |

**Hashtag theo dõi:** Bronze giữ raw nguyên bản; processing đọc khoảng hiệu lực từ PostgreSQL và lưu snapshot trong checkpoint theo batch. `hashtags`/`subject_hashtags` Silver chỉ chứa nhãn được theo dõi tại event_time tương ứng. Topic luôn khớp text và hashtag đầy đủ trước bước lọc, không dùng mảng Silver đã lọc. Hashtag mới tính từ mốc bật, không xử lý lại lịch sử. Nhánh post đã triển khai tại [processing/I](../processing/README.md#i-hashtag-theo-dõi-và-rollup-br1); nhánh tương tác cần dùng metadata đầy đủ trước lọc khi triển khai. Các ví dụ Spark/DataEngineering trong tài liệu giả định nhãn trong output đã được theo dõi từ trước event_time.

**Topic runtime cho post:** dictionary ở PostgreSQL gồm ID/tên, keywords, hashtag rule và enabled. Khớp OR giữa các rule, Unicode NFC/chữ thường, biên từ/cụm từ (không substring tùy ý), hashtag exact; mỗi ID xuất hiện một lần. Topic luôn dùng `_content` đầy đủ trước lọc hashtag theo dõi. Snapshot topic bền theo batch, sửa/bật/tắt áp dụng cho batch mới, retry giữ rule cũ, không tự phân loại lại lịch sử đã ghi. Không áp khoảng hiệu lực hashtag cho topic. CLI và kết quả nghiệm thu tại [processing/J](../processing/README.md#j-dictionary-topic-và-br1). Nhánh tương tác/L4 đã triển khai qua worker riêng ở [processing/L](../processing/README.md#l-tương-tác-và-enrichment-l4).

**Phục vụ BR4 theo topic:** `post_changes.topic_ids` kết hợp `lang` cho nhánh bài mới; `interaction_changes.subject_topic_ids` kết hợp `subject_lang` cho nhánh tương tác. Topic/ngôn ngữ của bài reply/quote nguồn không thay topic/ngôn ngữ của bài đích. 04/E mở từng topic đã loại trùng để tổng hợp; không cần thêm field Silver hoặc lọc bỏ bài không khớp topic. Dictionary post và enrichment/gắn topic cho tương tác đã triển khai; rollup BR4 vẫn cần triển khai.

**Tính nhất quán metadata:** dùng một snapshot chuẩn hóa nhất quán cho cùng URI giữa L1 và các tương tác đã bổ sung; tận dụng snapshot đầu tiên đã có, không tự đổi ngôn ngữ/hashtag/topic giữa các đợt chỉ vì gọi lại API. Chuyển nhãn hoặc thay rule cho dữ liệu cũ cần xây lại rollup; không cộng phiên bản phân loại mới chồng lên bản cũ. Danh mục topic được lưu ở Database ứng dụng; runtime giữ snapshot đầy đủ đầu tiên theo URI trong state SQLite dưới data/enrichment, dùng chung cho L1/L4 và giữ qua restart; chưa có TTL/state phân tán. Không lưu một bản metadata riêng cho từng like.

“Đủ metadata” là điều kiện nạp của bảng chuẩn hóa, không phải cam kết AppView luôn lấy được mọi bài. URI chưa bổ sung được vẫn nằm trong raw/nhóm chờ; cần báo số record đang chờ để người đọc biết độ phủ. Không thêm record thiếu metadata vào bảng phục vụ rồi coi đó là bài `unknown`.

## C. Nội dung bài và Database → Record kiểm tra watchlist

**Runtime:** đã có `watchlist_dictionary` PostgreSQL, CLI tạo/sửa/bật/tắt/list, snapshot bền theo batch và `post_watchlist_checks` trực tiếp ClickHouse. Khớp OR từ/cụm từ literal theo biên từ Unicode trên text_match; mỗi bài/watchlist một phần tử matches chứa keyword khớp đã loại trùng. Sửa cấu hình áp dụng batch mới, retry giữ snapshot cũ, không tự tính lại lịch sử. Chi tiết và nghiệm thu Docker tại [processing/K](../processing/README.md#k-watchlist-và-mention-mới-br2); chưa có baseline/cảnh báo hoặc API/UI.

Nhóm hoặc người dùng tạo/sửa watchlist qua ứng dụng; backend lưu `watchlist_id`, từ khóa/thương hiệu và ngưỡng cảnh báo trong Database ứng dụng của nhóm. Ở bước này, ứng dụng đọc ID/từ khóa đang áp dụng từ Database và cung cấp cho lô xử lý; ngưỡng dành cho bước đánh giá cảnh báo, không phải field trong post Bluesky. Spark đối chiếu nội dung bài đã chuẩn hóa, **chỉ sinh record `post_watchlist_checks` khi bài khớp ít nhất một watchlist**. Không khớp thì bỏ qua record kiểm tra này để tránh lưu kết quả rỗng. Record có kết quả được nạp vào bảng riêng `post_watchlist_checks`; phần đếm mention/cảnh báo nằm ở 04.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Cấu hình nghiệp vụ
        participant App as Ứng dụng
        participant Database as Database ứng dụng của nhóm
    end
    box rgb(218,244,239) Biến đổi
        participant Spark as Spark
    end
    box rgb(192,229,232) Output
        participant ClickHouse as ClickHouse - các bảng chuẩn hóa
    end
    App->>Database: Lưu watchlist do nhóm hoặc người dùng tạo
    App->>Database: Đọc watchlist và từ khóa đang áp dụng
    Database-->>App: watchlist_id và keywords
    App->>Spark: Danh sách watchlist cho lô xử lý
    Spark->>Spark: Chuẩn hóa từ khóa cùng cách với text_match
    Spark->>Spark: So khớp từ hoặc cụm từ trong từng bài
    opt Có ít nhất một watchlist khớp
        Spark->>ClickHouse: post_watchlist_checks với matches khác rỗng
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

**Ranh giới đã chốt:** L4 thuộc module processing. Worker enrichment gọi `getPosts`, lưu request/response và `fetched_at` trực tiếp vào Bronze L4 rồi chuẩn hóa và insert tương tác vào ClickHouse. Collector chỉ thu thập Jetstream/backfill; không gọi L4 và không có topic Kafka L4 trong luồng này.

L4 là bước bổ sung bài đích **trước** khi ghi record tương tác vào bảng thấp. Một đợt gom chờ tối đa một phút hoặc đủ 25 URI khác nhau còn thiếu metadata thì gửi sớm; giữ nguyên thời gian của từng event. Mốc chờ tính từ URI lâu nhất, không đặt lại khi có event mới. Mỗi HTTP request tối đa 25 URI, không đồng nghĩa 25 request/giây. Chỉ các URI chưa có snapshot đủ field mới cần HTTP.

**Runtime:** stream lưu raw Jetstream rồi seed metadata L1 và chuyển quan hệ vào nhóm chờ bền. Worker `enrich-pending` đọc nhóm chờ độc lập với Kafka, chia request tuần tự; mặc định cách lần bắt đầu gọi ít nhất một giây, giữ Retry-After khi 429. Mỗi lượt tối đa 250 URI/10000 tương tác, phần dư tiếp tục ở lượt sau. URI thiếu/lỗi thử lại sau ít nhất 60 giây; metadata đã có vẫn được xử lý. Các giá trị là giới hạn demo cấu hình được, không phải quota AppView cam kết. Một phút là độ chờ gom, không phải SLA hoàn tất khi backlog/lỗi API. State, cache đầu tiên theo URI, outbox và hướng dẫn chạy ở [processing/L](../processing/README.md#l-tương-tác-và-enrichment-l4).

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Processing
        participant Pending as Nhóm chờ và cache metadata
        participant Worker as Worker enrichment
    end
    box rgb(218,244,239) Nguồn bổ sung
        participant AppView as AppView getPosts
    end
    box rgb(192,229,232) Lưu trữ
        participant Bronze as Bronze raw L4
        participant ClickHouse as interaction_changes
    end
    Worker->>Pending: Đọc URI chờ và snapshot đã có
    Pending-->>Worker: URI duy nhất và metadata cache
    opt Đủ 25 URI thiếu hoặc chờ tối đa một phút
        loop Mỗi request tối đa 25 URI
            Worker->>AppView: HTTP GET getPosts
            AppView-->>Worker: Response bài truy xuất được
            Worker->>Bronze: Lưu request, response và fetched_at
            Worker->>Pending: Giữ snapshot đầy đủ đầu tiên theo URI
        end
    end
    Worker->>Worker: Ghép theo URI, gắn topic rồi lọc hashtag
    alt Đủ metadata bài đích
        Worker->>ClickHouse: Insert tương tác giữ event_time nguồn
        ClickHouse-->>Worker: Xác nhận insert
        Worker->>Pending: Xác nhận chunk và bỏ record đã hoàn tất
    else Chưa đủ metadata hoặc lỗi API
        Worker->>Pending: Giữ tương tác và lên lịch retry
    end
```

</div>

Ví dụ một phút có 100 like, 30 repost và 5 reply tới P, 10 quote tới Q. Danh sách đích là `[P,Q]`; nếu chưa có snapshot thì một request đủ cho cả hai URI. Nếu có 60 URI thiếu thì chia thành ít nhất 3 request, vì `getPosts` giới hạn 25 URI/request. [Schema getPosts](https://github.com/bluesky-social/atproto/blob/main/lexicons/app/bsky/feed/getPosts.json)

```json
{
  "method": "GET",
  "endpoint": "app.bsky.feed.getPosts",
  "query": {
    "uris": [
      "at://<did-A>/app.bsky.feed.post/<key-P>",
      "at://<did-C>/app.bsky.feed.post/<key-Q>"
    ]
  }
}
```

Giữ response gốc, request và `fetched_at` trong raw L4; ghép bằng `posts[].uri`, không ghép theo thứ tự trả về. Record đủ metadata đi tiếp theo B; phần thiếu giữ chờ và retry theo URI, không gọi lại cho mỗi event. Một đợt có lỗi không bắt buộc chặn toàn bộ đợt: các URI đã đủ dữ liệu vẫn được nạp. Runtime gọi tuần tự, retry theo chu kỳ tối đa-chờ 60 giây (hoặc Retry-After), luân phiên URI; chưa tự hết hạn/xóa nhóm chờ.

`getProfiles` vẫn là nhánh theo nhu cầu để bổ sung handle/tên hiển thị. `getPosts.author.did` đã đủ để nhận diện tác giả và kiểm tra self-engagement; không bắt mọi tương tác phải chờ `getProfiles`.

Không dùng counter API như `likeCount` thay số create từ stream; không sinh post-create giả vào `post_changes` từ response L4. BR4 có thể dùng metadata đích trong tương tác để đưa bài L4 vào **tập bài đã biết**, được phân biệt với số post-create mà BR1 đã quan sát.
