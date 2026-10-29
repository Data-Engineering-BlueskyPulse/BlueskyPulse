# Tài Liệu Thiết Kế BlueskyPulse — Ghi chú triển khai Processing

**Phiên bản:** 1.1.0

**Ngày cập nhật:** 2026-10-29

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Checklist và hợp đồng input/output để triển khai; chưa có job PySpark chạy được trong module này.

Processing được viết bằng **Python với PySpark** (API Python của Apache Spark), dùng **Spark Structured Streaming** để đọc dữ liệu realtime từ collector qua Kafka, lưu raw vào Bronze Parquet, chuẩn hóa thành Silver Parquet và nạp ba bảng ClickHouse: `post_changes`, `interaction_changes`, `post_watchlist_checks`. Python là ngôn ngữ triển khai; Spark là engine thực thi pipeline.

Phạm vi đã thống nhất:

- Chỉ tính hoạt động phát sinh từ `commit` có `operation=create`; không xử lý update/delete hoặc rút lại đóng góp cũ.
- Collector chỉ đăng ký loại event `commit` và lọc `operation=create`; không đăng ký `sync` trong luồng này.
- Realtime là luồng chính. Backfill chỉ bổ sung tập sample, không đưa vào subscription của job realtime ở ghi chú này. Dedup/replay chưa thuộc phạm vi triển khai hiện tại.
- Topic và watchlist dùng để phân loại dữ liệu đã thu thập, không lọc bỏ post không khớp khỏi dữ liệu chuẩn hóa.

Tham khảo [thiết kế xử lý](../docs/03_processing_vi.md) và [thiết kế phục vụ](../docs/04_serving_vi.md). Những đoạn trong bộ tài liệu cũ còn mô tả update/delete hoặc thêm/rút mention chưa được đồng bộ với phạm vi create-only trên; không đưa các nhánh đó vào checklist này.

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Checklist sẽ làm](#a-checklist-sẽ-làm)
- [B. Chạy collector cho input của processing](#b-chạy-collector-cho-input-của-processing)
  - [B.1. Chuẩn bị môi trường](#b1-chuẩn-bị-môi-trường)
  - [B.2. Tạo và chạy job realtime](#b2-tạo-và-chạy-job-realtime)
  - [B.3. Kiểm tra input](#b3-kiểm-tra-input)
- [C. Dữ liệu có từ collector](#c-dữ-liệu-có-từ-collector)
  - [C.1. Kafka message](#c1-kafka-message)
  - [C.2. Phân loại sự kiện](#c2-phân-loại-sự-kiện)
  - [C.3. Những dữ liệu cần bổ sung](#c3-những-dữ-liệu-cần-bổ-sung)
- [D. Output mong muốn](#d-output-mong-muốn)
  - [D.1. Các nhóm output](#d1-các-nhóm-output)
  - [D.2. Ví dụ record chuẩn hóa](#d2-ví-dụ-record-chuẩn-hóa)
  - [D.3. Điều kiện hoàn thành mốc đầu tiên](#d3-điều-kiện-hoàn-thành-mốc-đầu-tiên)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.0.0 | 2026-10-29 | Nhóm BlueskyPulse | Bổ sung checklist, cách chạy collector realtime, input và output theo phạm vi create-only; giữ sync để quan sát vận hành. |
| 1.1.0 | 2026-10-29 | Nhóm BlueskyPulse | Chỉ nhận commit-create, bỏ nhánh sync khỏi phạm vi processing; làm rõ triển khai bằng Python với PySpark và Spark Structured Streaming. |

## A. Checklist sẽ làm

Thực hiện từ trên xuống; mốc đầu tiên là hoàn thành nhánh post và rollup hashtag của BR1.

- [ ] Khởi tạo module PySpark và cấu hình Kafka, nơi lưu Parquet, checkpoint và kết nối ClickHouse.
- [ ] Đọc topic `bsky.raw.jetstream.live`, lưu raw cùng Kafka topic/partition/offset/timestamp và metadata tiếp nhận vào Bronze Parquet; có checkpoint để tiếp tục sau restart.
- [ ] Parse envelope `schema_version=1`; chỉ cho commit-create thuộc ba collection ở B đi vào chuẩn hóa nghiệp vụ.
- [ ] Tách dữ liệu lỗi parse/thiếu field bắt buộc để kiểm tra; giữ tham chiếu về raw.
- [ ] Chuẩn hóa post: URI, tác giả, thời gian UTC, text Unicode NFC/chữ thường, ngôn ngữ và hashtag không lặp trong một bài.
- [ ] Ghi `post_changes` vào Silver Parquet và ClickHouse; triển khai bảng/MV hashtag phút và giờ để kiểm chứng BR1.
- [ ] Đọc `topic_dictionary` và watchlist từ PostgreSQL theo đợt; bổ sung migration cấu hình ứng dụng vì schema PostgreSQL của collector hiện chỉ phục vụ quản lý thu thập.
- [ ] Khớp từ/cụm từ hoặc hashtag để gắn `topic_ids`; tạo `post_watchlist_checks` cho post-create có watchlist khớp. Mỗi bài/watchlist chỉ có một phần tử trong `matches`, dù khớp nhiều keyword.
- [ ] Tách like/repost từ collection tương ứng, reply từ `record.reply.parent.uri`, quote từ embed trỏ tới post; post thường không sinh tương tác.
- [ ] Gom URI bài đích theo đợt một phút, loại trùng URI cần tra; dùng metadata bài đã có hoặc AppView `getPosts` để bổ sung. Không gọi API riêng cho từng like.
- [ ] Lưu request/response L4 và `fetched_at`; giữ tương tác thiếu metadata trong nhóm chờ, retry theo URI và theo dõi số đang chờ.
- [ ] Ghi tương tác đủ metadata vào `interaction_changes` ở Silver Parquet và ClickHouse; giữ `event_time` gốc khi phải chờ API.
- [ ] Hoàn thiện load theo batch và checkpoint, ghi nhận tiến độ/lỗi từng nơi lưu; kiểm tra hành vi khi ghi thất bại hoặc worker restart.
- [ ] Kiểm chứng bằng post thường, post reply/quote, like, repost, post khớp/không khớp watchlist, thiếu ngôn ngữ và metadata đích chưa có.
- [ ] Mở rộng rollup cho các BR còn lại sau khi input chuẩn hóa đã được kiểm chứng; chưa triển khai API/dashboard trong module processing.

Checkpoint phục vụ tiếp tục đọc sau restart; chưa được coi là cam kết exactly-once giữa Kafka, Parquet và ClickHouse. Đường dẫn lưu trữ, schema nhóm chờ và cấu hình runtime của processing sẽ được xác định khi triển khai.

## B. Chạy collector cho input của processing

Chỉ dùng cấu hình dưới đây cho luồng chính, không cần chạy backfill worker. Các lệnh PowerShell chạy từ thư mục gốc repository. Cần Python 3.11 trở lên và Docker Compose.

### B.1. Chuẩn bị môi trường

Khởi động hạ tầng hiện có:

```powershell
docker compose -f infra/docker-compose.yml up -d postgres kafka kafka-init kafka-ui
```

Tạo `.env` nếu chưa có; nếu đã có thì cập nhật các giá trị cần thiết trong file hiện tại:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

Các giá trị cần cho collector chạy trên host:

```dotenv
JETSTREAM_HOST=jetstream.us-west.bsky.network
KAFKA_BOOTSTRAP=localhost:9094
KAFKA_TOPIC_LIVE=bsky.raw.jetstream.live
KAFKA_TOPIC_DLQ=bsky.raw.jetstream.dlq
POSTGRES_DSN=postgresql://bluesky:bluesky@localhost:5432/bluesky
```

Đây là thông tin kết nối local theo cấu hình trong `infra/`. Realtime WebSocket không cần `JETSTREAM_API_KEY`. Khi processing chạy trong Docker network của hạ tầng, dùng Kafka bootstrap `kafka:9092`; khi chạy trên host, dùng `localhost:9094`.

Cài collector lần đầu; nếu đã có môi trường thì kích hoạt lại môi trường đang dùng:

```powershell
python -m venv collector/.venv
. ./collector/.venv/Scripts/Activate.ps1
python -m pip install -e ./collector
bluesky-collector db migrate
```

### B.2. Tạo và chạy job realtime

```powershell
bluesky-collector job create-realtime `
  --name "processing-realtime-create" `
  --collections "app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost" `
  --kinds "commit" `
  --operations "create" `
  --topic "bsky.raw.jetstream.live"
```

| Tham số | Mục đích với processing |
|---|---|
| `--collections` | Lấy post, like, repost; reply/quote nằm trong post. Không lọc topic/watchlist tại nguồn. |
| `--kinds "commit"` | Chỉ nhận event thay đổi record thuộc các collection đã chọn. |
| `--operations "create"` | Collector bỏ commit update/delete ở phía client trước khi publish Kafka. |
| Không truyền `--cursor` | Job mới bắt đầu từ live tip; khi chạy lại cùng job, collector dùng cursor đã lưu. |
| `--topic` | Chỉ rõ topic đầu vào của processing realtime. |

Lệnh tạo job chỉ ghi cấu hình PostgreSQL. Lấy ID từ thông báo `Created realtime job id=...`, rồi kiểm tra trước khi chạy worker. Thay `12` trong ví dụ bằng ID thực tế:

```powershell
bluesky-collector job list
bluesky-collector job show 12
bluesky-collector worker run --types realtime --concurrency 1
```

Worker chọn job theo loại, không chọn riêng job theo tên hoặc ID. Trước khi chạy, kiểm tra và pause các realtime job cũ không phù hợp nếu chúng cùng publish vào topic này. Chạy lại luồng đã tạo bằng job hiện có; không tạo thêm một job tương đương mỗi lần mở terminal.

### B.3. Kiểm tra input

Mở Kafka UI tại <http://localhost:8080>, xem topic `bsky.raw.jetstream.live`:

- Message mới từ job này phải có `message.payload.$type="network.bsky.jetstream.subscribeEvents#commit"`, `message.payload.operation="create"` và collection thuộc post/like/repost.
- `ingest.mode="realtime"`; headers có `mode`, `kind`, `collection`.
- Trong `job show`, kiểm tra `params.operations=["create"]`, `params.kinds=["commit"]` và đúng ba collection.

Topic có thể còn message từ job cũ. Processing vẫn kiểm tra kind/operation/collection trước khi tạo record nghiệp vụ. Consumer của luồng chính chỉ subscribe `bsky.raw.jetstream.live`; `bsky.raw.jetstream.backfill` dành cho sample riêng và `bsky.raw.jetstream.dlq` dành cho kiểm tra lỗi publish.

## C. Dữ liệu có từ collector

### C.1. Kafka message

Contract hiện có: [raw_jetstream_event.schema.json](../contracts/schemas/raw_jetstream_event.schema.json). Collector publish JSON UTF-8 làm Kafka value; key là DID của chủ record nguồn, headers là `mode`, `kind`, `collection`.

Ví dụ minh họa một post-create; metadata tùy chọn đã được lược bớt:

```json
{
  "schema_version": 1,
  "ingest": {
    "source": "jetstream",
    "mode": "realtime",
    "interface": "network.bsky.jetstream.subscribeEvents",
    "host": "jetstream.us-west.bsky.network",
    "ingest_time": "2026-10-29T02:00:03.000000Z",
    "job_id": 12
  },
  "message": {
    "$type": "message",
    "payload": {
      "$type": "network.bsky.jetstream.subscribeEvents#commit",
      "seq": 1001,
      "did": "did:plc:author-a",
      "time": "2026-10-29T02:00:02.000000Z",
      "rev": "3example",
      "collection": "app.bsky.feed.post",
      "rkey": "post-p",
      "operation": "create",
      "record": {
        "$type": "app.bsky.feed.post",
        "text": "Học Spark #DataEngineering",
        "langs": ["vi-VN"],
        "tags": ["DataEngineering", "dataengineering"],
        "createdAt": "2026-10-29T02:00:00.000000Z"
      }
    }
  }
}
```

| Field | Cách processing sử dụng |
|---|---|
| `schema_version` | Chọn schema parse; bản hiện tại là `1`. |
| `ingest.*` | Nguồn, mode, interface, host, job và giờ tiếp nhận; giữ để truy vết. Realtime có các field task/segment/block tùy chọn để null trong envelope thực tế. |
| `message.$type` | Loại frame, thường là `message`; loại event cụ thể nằm trong payload. |
| `message.payload.$type` | Phải là `network.bsky.jetstream.subscribeEvents#commit` trong luồng này. |
| `message.payload.seq` | Số thứ tự nguồn, giữ để đối chiếu; khác Kafka offset. |
| `did`, `collection`, `rkey` trong payload | Ghép URI `at://{did}/{collection}/{rkey}` cho commit. |
| `message.payload.time` | Thời gian event nguồn, chuyển thành `event_time` UTC. |
| `message.payload.record.createdAt` | Giờ tạo do record khai báo; với post dùng làm `post_created_at`, khác giờ event và giờ nhận. |
| `message.payload.record` | Nội dung post hoặc quan hệ like/repost để chuẩn hóa. |

Kafka topic, partition, offset và timestamp do Kafka cung cấp khi consume, không nằm trong JSON envelope của collector. Giữ chúng cùng raw để truy vết.

Các [sample hiện có](../collector/sample/topic-message.txt) là bản export Kafka UI: trường `Value` chứa chuỗi JSON envelope. Chỉ cần parse thêm lớp `Value` khi đọc file export; khi consume Kafka thực tế, parse JSON trực tiếp từ value nhận được.

### C.2. Phân loại sự kiện

| Input | Dữ liệu sử dụng | Record nghiệp vụ sinh ra |
|---|---|---|
| Commit-create post thường | Text, ngôn ngữ, tags/facets, giờ tạo, tác giả | Một `post_changes`; thêm `post_watchlist_checks` nếu khớp. |
| Commit-create post reply | Thông tin post và `record.reply.parent.uri` | Post và một tương tác reply tới parent; không tạo thêm reply tới root. |
| Commit-create post quote | Thông tin post và URI post được quote trong embed | Post và tương tác quote sau khi xác định đúng loại embed/đích. Một post có thể vừa reply vừa quote. |
| Commit-create like/repost | DID người tương tác và `record.subject.uri` | Tương tác like/repost, chờ đủ metadata bài đích trước khi nạp. |

### C.3. Những dữ liệu cần bổ sung

Collector hiện đưa raw Jetstream vào Kafka, chưa cung cấp record chuẩn hóa hoặc enrichment AppView:

- Like/repost thường chỉ chứa tham chiếu bài đích; lấy text, ngôn ngữ, hashtag, giờ tạo và tác giả bài đích từ post đã biết hoặc AppView `getPosts`.
- `topic_ids`, `subject_topic_ids` và `matches` do processing suy ra từ cấu hình PostgreSQL; không phải field Jetstream trả về.
- `getProfiles` dùng bổ sung handle/tên hiển thị khi cần, không bắt buộc trước khi nạp tương tác vì `getPosts.author.did` đã nhận diện được tác giả.
- Không dùng counter AppView như `likeCount` để cộng thêm vào tổng sự kiện create, và không sinh post-create giả từ response `getPosts`.

## D. Output mong muốn

### D.1. Các nhóm output

| Output | Nội dung và mục đích |
|---|---|
| **Bronze Parquet** | Raw envelope đã nhận, metadata Kafka và tiếp nhận, gồm cả raw cần kiểm tra. Luồng mới từ collector là commit-create; dùng truy vết và làm input xử lý lại. |
| **Silver `post_changes`** | Record post-create đã chuẩn hóa: `record_uri`, `operation`, `author_did`, `event_time`, `post_created_at`, `text_raw`, `text_match`, `lang`, `hashtags`, `topic_ids`. |
| **Silver `interaction_changes`** | Tương tác create có đủ metadata đích: `source_record_uri`, `operation`, `interaction_type`, `actor_did`, `subject_uri`, `event_time`, `subject_author_did`, `subject_created_at`, `subject_text`, `subject_lang`, `subject_hashtags`, `subject_topic_ids`. |
| **Silver `post_watchlist_checks`** | Post-create có ít nhất một watchlist khớp: `record_uri`, `operation`, `event_time`, `matches`. Mỗi phần tử matches chứa `watchlist_id`, `matched_keywords`; không khớp thì không sinh dòng. |
| **Ba bảng ClickHouse cùng tên Silver** | Nạp record chuẩn hóa theo batch làm nguồn cho MV/SQL ở phần serving; processing không chỉ ghi số tổng cuối cùng. |
| **Dữ liệu chờ/lỗi và tiến độ** | Raw lỗi, tương tác thiếu metadata đích, số record đang chờ, tiến độ đọc và ghi. Phân biệt bài thiếu ngôn ngữ với bài đích chưa lấy được. |

`operation` trong cả ba output nghiệp vụ luôn là `create` ở phạm vi này. Giữ tên bảng/field theo [schema chuẩn hóa](../docs/04_serving_vi.md#a-các-bảng-thấp-nhất--mỗi-bảng-một-loại-record-chuẩn-hóa); không triển khai nhánh tăng/giảm mention còn có trong thiết kế cũ. URI nhận diện bài/quan hệ, không được coi là unique constraint chống replay. Khóa sắp xếp ClickHouse, partition, TTL và index sẽ được xác nhận khi viết migration; hiện chưa có DDL thực thi trong module ClickHouse.

Thời gian lưu UTC. Post thiếu ngôn ngữ được gán `unknown`; hashtag được chuẩn hóa NFC/chữ thường và loại trùng trong một bài. Tương tác chỉ đi vào bảng phục vụ khi có URI, tác giả, text và giờ tạo hợp lệ của bài đích; text rỗng hoặc hashtag/topic rỗng vẫn có thể hợp lệ. Metadata bài đích dùng snapshot nhất quán theo thiết kế 03, không tự đổi nhãn giữa các đợt gọi API.

### D.2. Ví dụ record chuẩn hóa

Giả sử post P ở C khớp topic `data_engineering` và watchlist `wl_spark` từ cấu hình PostgreSQL. Sau đó B tạo một like tới P lúc `02:05:02Z`, và processing đã lấy đủ metadata P. Output logic gồm ba nhóm dưới đây; khi ghi thực tế, mỗi phần tử được nạp vào bảng/dataset tương ứng:

```json
{
  "post_changes": [
    {
      "record_uri": "at://did:plc:author-a/app.bsky.feed.post/post-p",
      "operation": "create",
      "author_did": "did:plc:author-a",
      "event_time": "2026-10-29T02:00:02.000000Z",
      "post_created_at": "2026-10-29T02:00:00.000000Z",
      "text_raw": "Học Spark #DataEngineering",
      "text_match": "học spark #dataengineering",
      "lang": "vi",
      "hashtags": ["dataengineering"],
      "topic_ids": ["data_engineering"]
    }
  ],
  "interaction_changes": [
    {
      "source_record_uri": "at://did:plc:actor-b/app.bsky.feed.like/like-l",
      "operation": "create",
      "interaction_type": "like",
      "actor_did": "did:plc:actor-b",
      "subject_uri": "at://did:plc:author-a/app.bsky.feed.post/post-p",
      "event_time": "2026-10-29T02:05:02.000000Z",
      "subject_author_did": "did:plc:author-a",
      "subject_created_at": "2026-10-29T02:00:00.000000Z",
      "subject_text": "Học Spark #DataEngineering",
      "subject_lang": "vi",
      "subject_hashtags": ["dataengineering"],
      "subject_topic_ids": ["data_engineering"]
    }
  ],
  "post_watchlist_checks": [
    {
      "record_uri": "at://did:plc:author-a/app.bsky.feed.post/post-p",
      "operation": "create",
      "event_time": "2026-10-29T02:00:02.000000Z",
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

P là post thường nên bản thân việc tạo P không sinh `interaction_changes`; dòng like đến từ event riêng của B. Metadata tiếp nhận, Kafka và tham chiếu raw được giữ để truy vết nhưng lược khỏi ví dụ nghiệp vụ này.

### D.3. Điều kiện hoàn thành mốc đầu tiên

- Collector chạy đúng cấu hình B và có message mới trong topic realtime.
- Processing lưu được Bronze, chuẩn hóa post-create sang Silver và nạp `post_changes` trong ClickHouse.
- Post chứa `tags=["DataEngineering","dataengineering"]` tạo một hashtag chuẩn hóa `dataengineering` và đóng góp một post vào bucket hashtag của event đó.
- Có thể query rollup phút/giờ của BR1 để đối chiếu với tập post-create kiểm chứng. Tạo bảng/MV trước khi nạp dữ liệu dùng kiểm chứng.
- Chỉ commit-create thuộc ba collection đã chọn sinh output nghiệp vụ; các event ngoài phạm vi còn trong topic từ lần chạy cũ được bỏ qua khi chuẩn hóa.
- Có checkpoint và thông tin lỗi/tiến độ để xác định đã đọc và ghi tới đâu; tương tác chưa đủ metadata được phân biệt với dữ liệu đã phục vụ.

Mốc này kiểm chứng nhánh hashtag của BR1. Nhánh topic/watchlist và luồng enrichment tương tác được hoàn thiện tiếp theo checklist A; tên lệnh chạy processing sẽ được bổ sung sau khi có implementation.
