# Tài Liệu Thiết Kế BlueskyPulse — Ghi chú triển khai Processing

**Phiên bản:** 1.14.1

**Ngày cập nhật:** 2026-10-31

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Ô checklist 1–4 hoàn thành trong phạm vi demo local. Đã có parse envelope, chuẩn hóa post và Bronze → Silver Parquet với checkpoint. `event_time` lấy từ `record.createdAt`, mọi timestamp chuẩn hóa UTC (+00:00). Chưa có ClickHouse writer/rollup, phân loại topic/watchlist hoặc enrichment tương tác. Demo luồng live sẽ thực hiện một lần sau khi hoàn thành pipeline; kiểm thử tình huống lỗi chuyên sâu để về sau.

**Quyết định cho bước triển khai tiếp theo:** chỉ Bronze lưu Parquet; Spark chuẩn hóa trực tiếp dữ liệu Kafka và insert Silver vào ClickHouse, không đọc nối tiếp qua Bronze/Silver file trong luồng realtime. Code `stream-silver-posts` và các test ở H hiện phản ánh bản triển khai qua file đã kiểm chứng, chưa được chuyển sang luồng mới. Kiểm thử đã chạy dùng dữ liệu giả lập và topic Kafka nghiệm thu riêng, chưa phải Jetstream → collector → topic live.

VS Code và Git chạy trên Windows; collector và processing chạy trong container Linux riêng qua Docker Compose. Xem G và [hướng dẫn Compose](../infra/README.md). Đã bỏ cấu hình Dev Container; người dùng tự build và khởi động các dịch vụ.

Processing được viết bằng **Python với PySpark** (API Python của Apache Spark), dùng **Spark Structured Streaming** để đọc dữ liệu realtime từ collector qua Kafka, lưu raw vào Bronze Parquet, chuẩn hóa thành Silver Parquet và nạp ba bảng ClickHouse: `post_changes`, `interaction_changes`, `post_watchlist_checks`. Python là ngôn ngữ triển khai; Spark là engine thực thi pipeline.

Phạm vi đã thống nhất:

- Chỉ tính hoạt động phát sinh từ `commit` có `operation=create`; không xử lý update/delete hoặc rút lại đóng góp cũ.
- Collector chỉ đăng ký loại event `commit` và lọc `operation=create`; không đăng ký `sync` trong luồng này.
- Processing tin cậy input từ collector: không lọc lại kind/operation/collection và không triển khai nhánh tách dữ liệu lỗi parse/thiếu field. Vẫn parse envelope để lấy các trường phục vụ chuẩn hóa nghiệp vụ.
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
- [E. Môi trường local và kết quả khởi tạo](#e-môi-trường-local-và-kết-quả-khởi-tạo)
  - [E.1. Cấu trúc và cấu hình](#e1-cấu-trúc-và-cấu-hình)
  - [E.2. Cài đặt và kiểm tra](#e2-cài-đặt-và-kiểm-tra)
  - [E.3. Kết quả kiểm tra bảo mật](#e3-kết-quả-kiểm-tra-bảo-mật)
  - [E.4. Hạ tầng Docker cho demo local](#e4-hạ-tầng-docker-cho-demo-local)
- [F. Chạy Kafka → Bronze Parquet](#f-chạy-kafka--bronze-parquet)
  - [F.1. Chuẩn bị connector](#f1-chuẩn-bị-connector)
  - [F.2. Chạy bằng Docker Compose](#f2-chạy-bằng-docker-compose)
  - [F.3. Schema Bronze và checkpoint](#f3-schema-bronze-và-checkpoint)
  - [F.4. Kiểm chứng và giới hạn](#f4-kiểm-chứng-và-giới-hạn)
- [G. Làm việc với container Linux](#g-làm-việc-với-container-linux)
  - [G.1. Build và chạy](#g1-build-và-chạy)
  - [G.2. Chạy và kiểm thử](#g2-chạy-và-kiểm-thử)
  - [G.3. Mở terminal trong container](#g3-mở-terminal-trong-container)
  - [G.4. Environment, dữ liệu và vòng đời](#g4-environment-dữ-liệu-và-vòng-đời)
- [H. Parse và chuẩn hóa post sang Silver](#h-parse-và-chuẩn-hóa-post-sang-silver)
  - [H.1. Chạy và kiểm tra](#h1-chạy-và-kiểm-tra)
  - [H.2. Schema và quy ước thời gian](#h2-schema-và-quy-ước-thời-gian)
  - [H.3. Kiểm chứng và phạm vi còn lại](#h3-kiểm-chứng-và-phạm-vi-còn-lại)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.14.1 | 2026-10-31 | Nhóm BlueskyPulse | Ghi nhận quyết định bước tiếp theo: chỉ archive Bronze Parquet, chuyển Silver sang insert trực tiếp ClickHouse; phân biệt kiểm thử giả lập với demo collector live chưa chạy. |
| 1.14.0 | 2026-10-31 | Nhóm BlueskyPulse | Triển khai parse envelope, chuẩn hóa post và stream Bronze → Silver Parquet với checkpoint riêng; kiểm thử trong Docker, thống nhất UTC (+00:00), giữ event_time từ createdAt theo quyết định cuối cùng. |
| 1.13.0 | 2026-10-31 | Nhóm BlueskyPulse | Đồng bộ quy ước thời gian với thiết kế 03: event_time lấy từ record.createdAt của hoạt động nguồn, không lấy giờ nhận/xử lý hoặc giờ enrichment. |
| 1.12.0 | 2026-10-31 | Nhóm BlueskyPulse | Chốt bước Bronze trong phạm vi demo local dựa trên kiểm thử đã đạt; hoãn demo live đến khi hoàn thành pipeline và kiểm thử lỗi chuyên sâu sang giai đoạn sau. |
| 1.11.0 | 2026-10-31 | Nhóm BlueskyPulse | Nghiệm thu trong Docker: 33 test runtime pass; Kafka thật trên topic riêng ghi Parquet và resume đúng. Topic live còn rỗng nên giữ ô 2 chưa hoàn thành; script audit không thuộc runtime. |
| 1.10.0 | 2026-10-31 | Nhóm BlueskyPulse | Tin cậy input create-only đã được collector lọc; bỏ bước lọc lại event và tách dữ liệu lỗi khỏi phạm vi processing, giữ bước parse envelope để chuẩn hóa. |
| 1.9.0 | 2026-10-31 | Nhóm BlueskyPulse | Bỏ workflow Dev Container; dùng Docker Compose cho collector/processing, mở shell bằng exec và giữ VS Code/Git trên host. |
| 1.8.0 | 2026-10-31 | Nhóm BlueskyPulse | Dev Container chỉ khởi động workspace; người dùng bật Kafka/topic initializer riêng. Bổ sung extension Docker/Compose và YAML. |
| 1.0.0 | 2026-10-29 | Nhóm BlueskyPulse | Bổ sung checklist, cách chạy collector realtime, input và output theo phạm vi create-only; giữ sync để quan sát vận hành. |
| 1.1.0 | 2026-10-29 | Nhóm BlueskyPulse | Chỉ nhận commit-create, bỏ nhánh sync khỏi phạm vi processing; làm rõ triển khai bằng Python với PySpark và Spark Structured Streaming. |
| 1.2.0 | 2026-10-30 | Nhóm BlueskyPulse | Khởi tạo môi trường local, cấu hình, lockfile có hash và kiểm thử; lưu báo cáo audit Python/JAR. Chưa cài PySpark 4.2.1 vì JAR có advisory, giữ ô 1 chưa hoàn thành. |
| 1.3.0 | 2026-10-30 | Nhóm BlueskyPulse | Cài PySpark 4.2.1 theo quyết định dùng demo local, giữ nguyên cảnh báo JAR; bổ sung ClickHouse và bind localhost trong Compose. Người dùng tự chạy hạ tầng; hoàn thành ô 1. |
| 1.4.0 | 2026-10-31 | Nhóm BlueskyPulse | Thêm consumer Kafka → Bronze Parquet, checkpoint, khóa/audit JAR connector và lệnh kiểm tra output. Thêm service processing Linux tùy chọn; chưa build/chạy container hoặc kiểm chứng Kafka thực tế. |
| 1.5.0 | 2026-10-31 | Nhóm BlueskyPulse | Thêm Dev Container, editable source mount, Python interpreter/test/debug cấu hình sẵn; giữ runtime Compose độc lập. Dọn environment/cache Windows của processing, giữ dữ liệu và báo cáo audit. Chưa khởi động container. |
| 1.5.1 | 2026-10-31 | Nhóm BlueskyPulse | Chuyển Java trong cả runtime và Dev Container sang OpenJDK 25 theo yêu cầu; kiểm tra `java -version` khi build. Chưa build/chạy image. |
| 1.6.0 | 2026-10-31 | Nhóm BlueskyPulse | Tách Dev Container thành workspace chung có Dockerfile riêng, giữ processing runtime độc lập; chuyển interpreter development sang `/app/.venv`. Chưa bổ sung dependency collector hoặc công cụ backend/frontend. |
| 1.7.0 | 2026-10-31 | Nhóm BlueskyPulse | Bỏ trigger cố định 10 giây và cấu hình chu kỳ Bronze; dùng micro-batch mặc định để xử lý tiếp ngay khi batch trước hoàn thành. Giữ chế độ `--available-now`. |

## A. Checklist sẽ làm

Thực hiện từ trên xuống; mốc đầu tiên là hoàn thành nhánh post và rollup hashtag của BR1.

Ô 1–4 đã hoàn thành trong phạm vi demo local; kết quả Bronze ở F.4, parse/chuẩn hóa/Silver ở H. Demo collector → topic live → processing, gồm dừng/chạy lại stream khi có dữ liệu mới, được hoãn đến khi hoàn thành pipeline. Kiểm thử mất kết nối Kafka, mất offset và ghi file thất bại để giai đoạn sau. Ô 5 mới có phần Silver; ClickHouse writer và rollup chưa triển khai.

- [x] Khởi tạo module PySpark và cấu hình Kafka, nơi lưu Parquet, checkpoint và kết nối ClickHouse.
- [x] Triển khai consumer cho topic `bsky.raw.jetstream.live`, lưu raw cùng Kafka topic/partition/offset/timestamp và metadata tiếp nhận vào Bronze Parquet; có checkpoint để tiếp tục sau restart. Đã kiểm chứng bằng topic nghiệm thu riêng trong phạm vi demo local.
  - [x] Kiểm thử runtime trong container Linux, gồm ghi Parquet và resume checkpoint.
  - [x] Kiểm chứng Kafka thật → Parquet và resume trên topic nghiệm thu riêng.
- [x] Parse envelope `schema_version=1` để lấy dữ liệu chuẩn hóa post/like/repost; dùng trực tiếp input đã được collector lọc, không lọc lại event hoặc tách dữ liệu lỗi.
- [x] Chuẩn hóa post: URI, tác giả, `event_time=post_created_at=record.createdAt` theo UTC, text Unicode NFC/chữ thường, ngôn ngữ và hashtag không lặp trong một bài. Kiểm thử bằng sample có giờ tạo khác giờ nguồn/nhận/xử lý để bảo đảm chọn đúng thời gian.
- [ ] Chuyển luồng chính sang Kafka → Spark → ClickHouse; chỉ giữ Bronze Parquet làm archive và thay nhánh Silver Parquet hiện tại.
- [ ] Ghi `post_changes` vào Silver Parquet và ClickHouse; triển khai bảng/MV hashtag phút và giờ để kiểm chứng BR1.
  - [x] Bronze → Silver `post_changes` Parquet và checkpoint riêng.
  - [ ] ClickHouse writer, migration và rollup hashtag phút/giờ.
- [ ] Đọc `topic_dictionary` và watchlist từ PostgreSQL theo đợt; bổ sung migration cấu hình ứng dụng vì schema PostgreSQL của collector hiện chỉ phục vụ quản lý thu thập.
- [ ] Khớp từ/cụm từ hoặc hashtag để gắn `topic_ids`; tạo `post_watchlist_checks` cho post-create có watchlist khớp. Mỗi bài/watchlist chỉ có một phần tử trong `matches`, dù khớp nhiều keyword.
- [ ] Tách like/repost từ collection tương ứng, reply từ `record.reply.parent.uri`, quote từ embed trỏ tới post; post thường không sinh tương tác.
- [ ] Gom URI bài đích theo đợt một phút, loại trùng URI cần tra; dùng metadata bài đã có hoặc AppView `getPosts` để bổ sung. Không gọi API riêng cho từng like.
- [ ] Lưu request/response L4 và `fetched_at`; giữ tương tác thiếu metadata trong nhóm chờ, retry theo URI và theo dõi số đang chờ.
- [ ] Ghi tương tác đủ metadata vào `interaction_changes` ở Silver Parquet và ClickHouse; giữ `event_time` gốc khi phải chờ API.
- [ ] Hoàn thiện load theo batch và checkpoint, ghi nhận tiến độ/lỗi từng nơi lưu. Kiểm thử tình huống lỗi chuyên sâu để giai đoạn sau.
- [ ] Kiểm chứng bằng post thường, post reply/quote, like, repost, post khớp/không khớp watchlist, thiếu ngôn ngữ và metadata đích chưa có.
- [ ] Mở rộng rollup cho các BR còn lại sau khi input chuẩn hóa đã được kiểm chứng; chưa triển khai API/dashboard trong module processing.

Checkpoint phục vụ tiếp tục đọc sau restart; chưa được coi là cam kết exactly-once giữa Kafka, Parquet và ClickHouse. Đường dẫn lưu trữ, schema nhóm chờ và cấu hình runtime của processing sẽ được xác định khi triển khai.

## B. Chạy collector cho input của processing

Chỉ dùng cấu hình dưới đây cho luồng chính, không cần chạy backfill worker. Các lệnh PowerShell chạy từ thư mục gốc repository. Cần Python 3.11 trở lên và Docker Compose.

### B.1. Chuẩn bị môi trường

Khởi động hạ tầng hiện có:

```powershell
docker compose -f infra/docker-compose.yml up -d postgres kafka kafka-init kafka-ui clickhouse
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

Input của processing được coi là stream commit-create thuộc ba collection post/like/repost do collector đã lọc; processing không kiểm tra lại kind/operation/collection để lọc event. Consumer của luồng chính chỉ subscribe `bsky.raw.jetstream.live`; `bsky.raw.jetstream.backfill` dành cho sample riêng và `bsky.raw.jetstream.dlq` dành cho kiểm tra lỗi publish của collector.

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
| `message.payload.time` | Mốc thông báo nguồn; giữ trong raw để đối chiếu, không dùng làm `event_time` cho create. |
| `message.payload.record.createdAt` | Giờ tạo do record nguồn khai báo, dùng làm `event_time` của post/like/repost. Với post cũng là `post_created_at`; reply/quote dùng giờ tạo post nguồn, không dùng giờ tạo bài đích. |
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
| **Bronze Parquet** | Raw envelope đã nhận, metadata Kafka và tiếp nhận. Input từ collector là commit-create; dùng truy vết và làm input xử lý lại. |
| **Silver `post_changes`** | Record post-create đã chuẩn hóa: `record_uri`, `operation`, `author_did`, `event_time`, `post_created_at`, `text_raw`, `text_match`, `lang`, `hashtags`, `topic_ids`. |
| **Silver `interaction_changes`** | Tương tác create có đủ metadata đích: `source_record_uri`, `operation`, `interaction_type`, `actor_did`, `subject_uri`, `event_time`, `subject_author_did`, `subject_created_at`, `subject_text`, `subject_lang`, `subject_hashtags`, `subject_topic_ids`. |
| **Silver `post_watchlist_checks`** | Post-create có ít nhất một watchlist khớp: `record_uri`, `operation`, `event_time`, `matches`. Mỗi phần tử matches chứa `watchlist_id`, `matched_keywords`; không khớp thì không sinh dòng. |
| **Ba bảng ClickHouse cùng tên Silver** | Nạp record chuẩn hóa theo batch làm nguồn cho MV/SQL ở phần serving; processing không chỉ ghi số tổng cuối cùng. |
| **Dữ liệu chờ và tiến độ** | Tương tác thiếu metadata đích, số record đang chờ, tiến độ đọc và ghi. Phân biệt bài thiếu ngôn ngữ với bài đích chưa lấy được; không có nhánh tách raw lỗi. |

`operation` trong cả ba output nghiệp vụ luôn là `create` ở phạm vi này. Giữ tên bảng/field theo [schema chuẩn hóa](../docs/04_serving_vi.md#a-các-bảng-thấp-nhất--mỗi-bảng-một-loại-record-chuẩn-hóa); không triển khai nhánh tăng/giảm mention còn có trong thiết kế cũ. URI nhận diện bài/quan hệ, không được coi là unique constraint chống replay. Khóa sắp xếp ClickHouse, partition, TTL và index sẽ được xác nhận khi viết migration; hiện chưa có DDL thực thi trong module ClickHouse.

Thời gian lưu UTC, giữ độ chính xác microsecond nếu nguồn cung cấp. `event_time` lấy từ `record.createdAt` của hoạt động nguồn theo [quy ước thời gian ở thiết kế 03](../docs/03_processing_vi.md); `subject_created_at` là giờ tạo bài đích riêng biệt. Giờ collector nhận, timestamp Kafka, giờ xử lý và `fetched_at` chỉ dùng truy vết; chờ enrichment/retry không làm đổi `event_time`. Không tự bù `createdAt` thiếu/sai bằng giờ nhận hoặc giờ hiện tại. Post thiếu ngôn ngữ được gán `unknown`; hashtag được chuẩn hóa NFC/chữ thường và loại trùng trong một bài. Tương tác chỉ đi vào bảng phục vụ khi có URI, tác giả, text và giờ tạo hợp lệ của bài đích; text rỗng hoặc hashtag/topic rỗng vẫn có thể hợp lệ. Metadata bài đích dùng snapshot nhất quán theo thiết kế 03, không tự đổi nhãn giữa các đợt gọi API.

### D.2. Ví dụ record chuẩn hóa

Giả sử post P ở C khớp topic `data_engineering` và watchlist `wl_spark` từ cấu hình PostgreSQL. Sau đó B tạo một like tới P có `record.createdAt=2026-10-29T02:05:00Z`, nguồn thông báo lúc `02:05:02Z`, và processing đã lấy đủ metadata P. Output logic gồm ba nhóm dưới đây; khi ghi thực tế, mỗi phần tử được nạp vào bảng/dataset tương ứng:

```json
{
  "post_changes": [
    {
      "record_uri": "at://did:plc:author-a/app.bsky.feed.post/post-p",
      "operation": "create",
      "author_did": "did:plc:author-a",
      "event_time": "2026-10-29T02:00:00.000000Z",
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
      "event_time": "2026-10-29T02:05:00.000000Z",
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
      "event_time": "2026-10-29T02:00:00.000000Z",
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
- Dùng trực tiếp stream commit-create thuộc ba collection đã được collector lọc để tạo output nghiệp vụ; không lọc lại event trong processing.
- Có checkpoint và thông tin lỗi/tiến độ để xác định đã đọc và ghi tới đâu; tương tác chưa đủ metadata được phân biệt với dữ liệu đã phục vụ.

Mốc này kiểm chứng nhánh hashtag của BR1. Nhánh topic/watchlist và luồng enrichment tương tác được hoàn thiện tiếp theo checklist A. Lệnh chạy Bronze đã có ở F; chưa có lệnh chạy Silver hoặc ClickHouse.

## E. Môi trường local và kết quả khởi tạo

### E.1. Cấu trúc và cấu hình

| Thành phần | Trách nhiệm |
|---|---|
| [pyproject.toml](pyproject.toml) | Khai báo module `bluesky-processing`, PySpark 4.2.1, dependency cấu hình và công cụ dev/build/audit. |
| [requirements-build.lock](requirements-build.lock) | Bootstrap setuptools/wheel/packaging trước khi build PySpark từ source archive chính thức; cùng phiên bản và hash với lockfile dev. |
| [requirements.lock](requirements.lock) | Khóa dependency runtime và SHA-256. Chỉ PySpark được dùng source distribution, các package khác dùng wheel. |
| [requirements-dev.lock](requirements-dev.lock) | Bao gồm dependency cấu hình, build, test, audit và công cụ tạo lock; giữ cùng phiên bản runtime với `requirements.lock`. |
| `processing/.venv/` | Python environment riêng trong project; package ở `Lib/site-packages` trên Windows. Không dùng global site-packages và không commit `.venv`. |
| [.env.example](.env.example), [config.py](src/bluesky_processing/config.py) | Cấu hình có prefix `PROCESSING_`; đọc `processing/.env`, tách khỏi `.env` của collector. Không tạo kết nối hoặc thư mục dữ liệu khi chỉ đọc cấu hình. |
| [spark.py](src/bluesky_processing/spark.py) | Tạo Spark session với UTC, cache/Ivy trong project và Python của `.venv`; local driver bind localhost, Spark UI tắt. |
| [audit_spark_archive.py](scripts/audit_spark_archive.py) | Đọc archive PySpark, kiểm tra SHA-256 qua PyPI và tra Maven metadata với OSV; không cài/chạy code bên trong archive. |
| [kafka-jars.lock](kafka-jars.lock), [kafka_dependencies.py](src/bluesky_processing/kafka_dependencies.py) | Khóa 4 JAR connector mới và 9 JAR dùng lại từ PySpark; tải vào cache trong project, kiểm tra hash và OSV, không resolve Maven khi chạy stream. |
| [bronze.py](src/bluesky_processing/bronze.py) | Đọc Kafka, giữ raw bytes và Kafka metadata, ghi Parquet append theo ngày tiếp nhận và quản lý checkpoint riêng. |
| [Dockerfile](Dockerfile), [.dockerignore](.dockerignore) | Runtime processing Linux với Python environment ở `/app/processing/.venv`. Không copy `.env`, `.venv` Windows, cache hoặc dữ liệu vào image. |

Các lockfile được tạo và kiểm tra trên Windows với Python 3.15.0 và Java 25.0.4.1; chưa kiểm chứng cài đặt trên phiên bản Python hoặc hệ điều hành khác. Spark 4.2.1 đã chạy thành công phép đếm `spark.range(1).count()`. Environment Windows từng nằm trong `processing/.venv` và cache trong `processing/.cache`; các thư mục host cũ được dọn khi chuyển sang Dev Container. Environment Linux sẽ được build lại từ lockfile trong image, không dùng global Python trên máy.

| Cấu hình | Mặc định |
|---|---|
| Kafka bootstrap / topic | `localhost:9094` / `bsky.raw.jetstream.live`. |
| Kafka starting offsets | `latest` cho query mới; khi resume dùng offset trong checkpoint. |
| Giới hạn / trigger Bronze | Tối đa 10.000 offset mỗi micro-batch; trigger mặc định xử lý tiếp sớm nhất có thể, không thêm khoảng chờ cố định. |
| Bronze / Silver | Raw ở `processing/data/bronze/jetstream`; Silver dự kiến ở `processing/data/silver`. |
| Checkpoint Bronze | `processing/data/checkpoints/bronze-jetstream`; không chồng lấn với output. |
| Cache Spark/connector | Host dùng `processing/.cache`; container dùng thư mục con `.cache/container`. |
| Spark master / timezone | `local[2]` / `UTC`; driver host và bind address là `127.0.0.1`, UI tắt. |
| ClickHouse | `http://localhost:8123`, database/user `bluesky`; mật khẩu demo ở `processing/.env.example`, khớp mặc định Compose. Hạ tầng chưa được chạy trong lượt triển khai này. |

Đường dẫn tương đối luôn tính từ `processing/`, không từ thư mục đang chạy lệnh. Mật khẩu ClickHouse có field riêng kiểu `SecretStr`, không gắn vào URL và không được in bởi lệnh `config`.

### E.2. Cài đặt và kiểm tra

Workflow chính cho phát triển là Dev Container ở G. Các lệnh dưới đây là tùy chọn để tạo lại environment Windows, không cần chạy nếu chỉ dùng container. Từ thư mục gốc repository, dùng Python 3.15 và chạy bằng PowerShell:

```powershell
python -m venv processing/.venv
./processing/.venv/Scripts/python.exe -m pip install --require-hashes --index-url https://pypi.org/simple --cache-dir processing/.cache/pip -r processing/requirements-build.lock
./processing/.venv/Scripts/python.exe -m pip install --require-hashes --no-build-isolation --index-url https://pypi.org/simple --cache-dir processing/.cache/pip -r processing/requirements-dev.lock
./processing/.venv/Scripts/python.exe -m pip install --no-index --no-deps --no-build-isolation -e ./processing
./processing/.venv/Scripts/python.exe -m pip check
./processing/.venv/Scripts/python.exe -m bluesky_processing config
./processing/.venv/Scripts/python.exe -m pytest processing/tests -q
./processing/.venv/Scripts/python.exe -m bluesky_processing check-spark
```

Các lệnh trên dùng trực tiếp Python trong `.venv` nên không phụ thuộc việc đã activate environment hay chưa. `.gitignore` loại `.venv`, `.cache`, dữ liệu, checkpoint và cache pytest khỏi Git. Nếu tạo `processing/.env`, sao chép các giá trị từ `.env.example` mà không ghi đè file cấu hình đang có.

`requirements-build.lock` là bước bootstrap cần thiết khi tạo `.venv` mới: PySpark 4.2.1 trên PyPI chỉ phát hành source archive và cần setuptools/wheel để build. Build dùng các phiên bản đã khóa, không tự tạo environment build với dependency chưa khóa.

`config` chỉ hiển thị cấu hình đã resolve. `check-spark` tạo session local, đếm một dòng rồi dừng; không mở kết nối Kafka/ClickHouse và không chạy container. Lệnh streaming và chuẩn bị connector ở F.

Kết quả khởi tạo ô 1 ngày 2026-10-30: 14 test pass, `pip check` không có dependency hỏng; smoke test trả Spark `4.2.1`, `rows=1`, timezone `UTC`, driver host/bind address `127.0.0.1`, UI `false`. Kết quả mới của Bronze ở F.4.

Phép đếm trên Windows đã thành công, nhưng thử ghi checkpoint Parquet ngày 2026-10-31 thất bại vì Hadoop thiếu `winutils.exe`/native libraries. Lỗi này ảnh hưởng thao tác filesystem, không chỉ là cảnh báo. Xem [giải thích của Apache Hadoop](https://cwiki.apache.org/confluence/spaces/HADOOP2/pages/120730292/WindowsProblems). Không tải binary không được xác minh; dùng runtime Linux ở F.

### E.3. Kết quả kiểm tra bảo mật

Snapshot kiểm tra ngày **2026-10-30**:

| Phạm vi | Kết quả | Bằng chứng |
|---|---|---|
| Lockfile Python, gồm dependency trực tiếp/gián tiếp và công cụ dev | 52 package, 0 lỗ hổng đã biết trong cả hai lần quét pip-audit với PyPI và OSV; 0 package bị bỏ qua. Không miễn trừ advisory. | [PyPI report](security/python-audit-pypi.json), [OSV report](security/python-audit-osv.json). |
| JAR trong `pyspark==4.2.1` | Báo cáo sàng lọc gốc vẫn không đạt chính sách zero-advisory: 323 JAR, 352 cặp Maven artifact/version nhận diện được, 32 cặp có advisory; 85 JAR chưa nhận diện metadata. Không đổi kết quả thành sạch sau khi cài. | [Spark report](security/spark-audit.json). |
| Quyết định dùng Spark | Người dùng đã cho phép cài PySpark cho demo local, sau khi đánh giá ví dụ Commons Lang 2.6. Các finding khác chưa được xác minh thủ công từng cái; không phải kết luận toàn bộ JAR an toàn cho production. | [Quyết định demo local](security/local-demo-acceptance.json). |

Ví dụ đã đối chiếu chi tiết: `commons-lang:commons-lang:2.6` có trong `commons-lang-2.6.jar`, liên quan [CVE-2025-48924 / GHSA-j288-q9x7-2f5v](https://osv.dev/vulnerability/GHSA-j288-q9x7-2f5v). Theo thiết kế, nội dung bài là dữ liệu text/JSON, không dùng để quyết định class/plugin được nạp. Đây là đánh giá chấp nhận tạm cho demo local; chưa kiểm chứng toàn bộ đường gọi gián tiếp. Bản thân metadata PyPI của `pyspark` không báo advisory không có nghĩa các JAR đi kèm đã an toàn.

Quét lại lockfile Python bằng environment local:

```powershell
./processing/.venv/Scripts/python.exe -m pip_audit -r processing/requirements-dev.lock --disable-pip --require-hashes --vulnerability-service pypi --cache-dir processing/.cache/audit-pypi --format json --output processing/security/python-audit-pypi.json --progress-spinner off
./processing/.venv/Scripts/python.exe -m pip_audit -r processing/requirements-dev.lock --disable-pip --require-hashes --vulnerability-service osv --cache-dir processing/.cache/audit-osv --format json --output processing/security/python-audit-osv.json --progress-spinner off
```

Hash của artifact được pip kiểm tra lúc cài với `--require-hashes`. OSV kiểm tra advisory theo phiên bản; không thay thế kiểm tra hash của pip. Từ `unsafe` trong phần cuối lockfile dev là phân loại mặc định của pip-tools cho công cụ quản lý package như pip/setuptools, không phải một kết quả CVE; các phiên bản đó vẫn được khóa hash và nằm trong audit.

Để kiểm tra lại candidate Spark, tải archive chính thức từ [release PyPI](https://pypi.org/project/pyspark/4.2.1/#files) vào `processing/.cache/`, rồi chạy:

```powershell
./processing/.venv/Scripts/python.exe processing/scripts/audit_spark_archive.py processing/.cache/pyspark-4.2.1.tar.gz --output processing/security/spark-audit.json
```

Script trả exit code 1 khi có advisory, JAR chưa nhận diện hoặc lỗi tra cứu; không chuyển lỗi mạng thành kết quả sạch. Các công cụ này phát hiện lỗ hổng đã biết, không chứng minh không có mã độc hay lỗ hổng chưa công bố. Cần kiểm tra lại khi cập nhật dependency hoặc nguồn advisory thay đổi.

Ô 1 hoàn thành theo phạm vi demo local: PySpark đã khóa phiên bản/hash và cài trong `.venv`, Spark smoke test đã pass, cấu hình lưu trữ/checkpoint/Kafka/ClickHouse đã có. Connector/consumer mới được mô tả ở F; chưa có Silver hoặc ClickHouse writer.

### E.4. Hạ tầng Docker cho demo local

[infra/docker-compose.yml](../infra/docker-compose.yml) phục vụ hạ tầng ngay từ giai đoạn setup, không để tới cuối dự án. **Người dùng tự chạy các service**; thay đổi này chỉ chuẩn bị Compose và kiểm tra cú pháp, không khởi tạo container.

| Service | Vai trò | Địa chỉ trên host |
|---|---|---|
| `postgres` | Job/cursor collector; cấu hình nghiệp vụ sẽ được bổ sung sau. | `127.0.0.1:5432`. |
| `kafka` | Raw events từ collector. | `127.0.0.1:9094`; container khác dùng `kafka:9092`. |
| `kafka-init` | Tạo các raw topic nếu chưa tồn tại; chạy xong sẽ exit. | Không mở cổng. |
| `kafka-ui` | Xem topic/message. | <http://127.0.0.1:8080>. |
| `clickhouse` | Kho dữ liệu chuẩn hóa và rollup. | HTTP `127.0.0.1:8123`, native `127.0.0.1:9000`. |
| `processing` | Runtime Linux cho Kafka → Bronze, chỉ bật qua profile `processing`. | Không publish port; đọc `kafka:9092` trong Compose network. |

ClickHouse dùng image chính thức `26.8.36.3`, ghim thêm manifest digest; có healthcheck và volume dữ liệu riêng. Database/user/password mặc định `bluesky` chỉ dùng demo local, có thể đổi bằng `CLICKHOUSE_*` trong `.env` gốc; giữ cùng giá trị với `PROCESSING_CLICKHOUSE_*` trong `processing/.env`. Không mount migration hiện chỉ có comment vào bước init như thể đã tạo bảng.

Tất cả host port được bind `127.0.0.1`. Spark vẫn chạy `local[2]`, không cần master/worker riêng. Service `processing` tùy chọn đóng gói runtime Linux cho máy Windows; không tự chạy trong lệnh `up -d` bên dưới vì có profile riêng. Chưa có code backend/dashboard để chạy thành container trong bước này.

Các lệnh dưới đây dành cho người dùng chạy từ thư mục gốc repository:

```powershell
docker compose -f infra/docker-compose.yml config --quiet
docker compose -f infra/docker-compose.yml up -d
docker compose -f infra/docker-compose.yml ps
```

Compose đã được kiểm tra cấu hình; chưa kiểm chứng healthcheck hoặc kết nối tới service đang chạy. Chỉ Spark session và các test Python được chạy trong lượt triển khai này.

## F. Chạy Kafka → Bronze Parquet

### F.1. Chuẩn bị connector

PySpark không kèm sẵn Kafka source. [Hướng dẫn Apache Spark](https://spark.apache.org/docs/latest/streaming/structured-streaming-kafka-integration.html) yêu cầu thêm connector cùng dependency; project khóa đúng Spark `4.2.1`/Scala `2.13`, không lấy phiên bản theo trang `latest`.

[kafka-jars.lock](kafka-jars.lock) khóa SHA-256 của 4 JAR mới từ Maven Central: `spark-sql-kafka-0-10_2.13:4.2.1`, `spark-token-provider-kafka-0-10_2.13:4.2.1`, `kafka-clients:3.9.2`, `commons-pool2:2.13.1`. Chín JAR dùng chung được kiểm tra hash và dùng lại từ PySpark, gồm Scala, Hadoop, SLF4J và các codec nén. Không tải thêm bản transitive cũ vào classpath.

Lệnh `prepare-kafka` tải các JAR còn thiếu vào cache của project, kiểm tra hash và tra OSV. Lệnh thất bại nếu có advisory ở JAR mới, hash sai, hoặc lỗi/thiếu kết quả tra cứu. Báo cáo local được lưu cùng cache ở `kafka-jars/audit.json`; `stream-bronze` chỉ nạp các JAR đã chuẩn bị, kiểm tra lại hash và lock, không gọi Maven để tải thêm lúc khởi động.

Snapshot ngày **2026-10-31**: 4 JAR mới không có advisory được OSV trả về; 9 JAR dùng lại vẫn có finding ở LZ4 và Snappy. Xem [báo cáo connector](security/kafka-audit.json). Trạng thái `no-known-new-findings` chỉ áp dụng cho phần thêm mới, không tuyên bố toàn bộ Spark sạch CVE. Các cảnh báo trong PySpark tiếp tục thuộc [quyết định demo local](security/local-demo-acceptance.json); báo cáo này không quét lại các thành phần shaded của Hadoop. Không thay đổi lockfile Python hoặc thêm Python package.

Chạy lại `prepare-kafka` khi cần cập nhật kết quả advisory. Kết quả scan là snapshot, không phải chứng nhận an toàn vĩnh viễn. Các JAR được khóa hash trong project; image Linux và package Java của hệ điều hành chưa được quét CVE trong bước này.

### F.2. Chạy bằng Docker Compose

Các lệnh PowerShell dưới đây chạy từ repository root và **do người dùng thực hiện**. Dockerfile dùng Python `3.15.0` với base image ghim digest, OpenJDK 25 từ Debian và các package Python trong lockfile dev đã có. Spark 4.2.1 [hỗ trợ Java 25](https://spark.apache.org/docs/4.2.1/); dùng bản vá 25.0.3 trở lên theo tài liệu Spark. Gói runtime là `openjdk-25-jre-headless`, có trong [Debian trixie](https://packages.debian.org/trixie/openjdk-25-jre-headless); build sẽ in `java -version` để kiểm tra phiên bản được cài. Environment nằm trong `/app/processing/.venv`, tách khỏi `.venv` Windows. Image chứa cả công cụ test/audit phục vụ demo local.

Build image, sau đó chuẩn bị connector; `--no-deps` ở bước chuẩn bị tránh khởi động Kafka khi chỉ tải/audit JAR:

```powershell
docker compose -f infra/docker-compose.yml build processing
docker compose -f infra/docker-compose.yml run --rm --no-deps --entrypoint python processing -m bluesky_processing prepare-kafka
```

Cache container được bind về `processing/.cache/container`, nên JAR và báo cáo tồn tại qua các lần chạy. Không copy thư viện đã cài trên Windows sang Linux.

Bật Kafka và tạo topic theo B, rồi khởi động consumer:

```powershell
docker compose -f infra/docker-compose.yml up -d kafka kafka-init
docker compose -f infra/docker-compose.yml --profile processing up -d processing
docker compose -f infra/docker-compose.yml exec processing python -m bluesky_processing stream-bronze
```

Mặc định `latest`: với checkpoint mới, chỉ đọc sự kiện phát sinh sau khi query xác định offset ban đầu. Chạy collector theo B.2 sau khi consumer đã khởi động nếu muốn quan sát một tập sự kiện mới. Container đọc `kafka:9092`, không dùng `localhost:9094`. Cấu hình container nằm trong Compose, không đọc `processing/.env` của host; có thể đổi các biến `PROCESSING_KAFKA_*` qua environment PowerShell trước khi gọi Compose. Đường dẫn container được cố định về các volume local trong Compose.

Luồng realtime dùng [trigger mặc định của Spark](https://spark.apache.org/docs/4.2.1/streaming/apis-on-dataframes-and-datasets.html#triggers): batch trước xong thì kiểm tra dữ liệu mới và xử lý tiếp sớm nhất có thể. Ví dụ batch mất 1 giây thì không chờ thêm 9 giây để đủ chu kỳ 10 giây. Cấu hình `PROCESSING_BRONZE_TRIGGER_SECONDS` đã được loại bỏ; dữ liệu vẫn được xử lý theo micro-batch, ghi Parquet và checkpoint theo từng batch. Không gom nhiều micro-batch đã ghi thành một file lớn.

Nếu muốn xử lý hết dữ liệu đang có rồi thoát, khi **chưa có consumer khác chạy trên cùng checkpoint**, dùng:

```powershell
docker compose -f infra/docker-compose.yml run --rm --no-deps --entrypoint python -e PROCESSING_KAFKA_STARTING_OFFSETS=earliest processing -m bluesky_processing stream-bronze --available-now
```

`earliest` chỉ có tác dụng với checkpoint mới. Nếu đã có checkpoint, lệnh trên tiếp tục từ tiến độ cũ và thoát khi xử lý hết dữ liệu có tại lúc bắt đầu; không phải lệnh replay từ đầu.

Xem schema và số dòng/min/max offset theo topic/partition, không in nội dung bài:

```powershell
docker compose -f infra/docker-compose.yml run --rm --no-deps --entrypoint python processing -m bluesky_processing inspect-bronze
```

Sau khi sửa source đang bind mount, chạy lại command để dùng code mới; chỉ cần build lại khi đổi dependency hoặc Dockerfile. Dừng command stream bằng Ctrl+C trước khi dừng container; dữ liệu/checkpoint vẫn ở bind mount:

```powershell
docker compose -f infra/docker-compose.yml stop processing
docker compose -f infra/docker-compose.yml --profile processing up -d processing
docker compose -f infra/docker-compose.yml exec processing python -m bluesky_processing stream-bronze
```

Service không publish port và Spark UI vẫn tắt. PostgreSQL/ClickHouse không phải dependency của Bronze. Trên Linux host, thư mục bind mount cần cho phép UID `10001` trong container ghi; cấu hình quyền theo máy đang chạy.

### F.3. Schema Bronze và checkpoint

Output: `processing/data/bronze/jetstream/ingest_date=YYYY-MM-DD/*.parquet`, kèm `_spark_metadata` của file sink. Mỗi Kafka record thành một dòng, chưa parse envelope hoặc lọc nghiệp vụ; JSON lỗi và tombstone vẫn được giữ. Collector vẫn dùng hợp đồng commit-create đã thống nhất.

| Cột | Kiểu Spark | Ý nghĩa |
|---|---|---|
| `kafka_key` | binary, nullable | Key nguyên gốc. |
| `raw_value` | binary, nullable | Value nguyên gốc, kể cả byte không phải UTF-8 hoặc JSON hợp lệ. |
| `raw_json` | string, nullable | Value cast sang text để đọc thuận tiện; không đảm bảo là JSON hợp lệ. Dùng `raw_value` để khôi phục đúng byte. |
| `kafka_topic` | string | Topic nguồn. |
| `kafka_partition` | int | Partition nguồn. |
| `kafka_offset` | long | Offset trong partition, không phải `payload.seq`. |
| `kafka_timestamp` | timestamp | Timestamp do Kafka cung cấp, không phải thời gian nghiệp vụ trong payload. |
| `kafka_timestamp_type` | int | Loại timestamp Kafka. |
| `kafka_headers` | array of struct(key: string, value: binary) | Headers, giữ cả key lặp và thứ tự. |
| `ingested_at` | timestamp | Thời điểm micro-batch xử lý record, timezone session là UTC. |
| `ingest_date` | date | Ngày UTC từ `ingested_at`, dùng partition Parquet. |

Checkpoint: `processing/data/checkpoints/bronze-jetstream`. Spark lưu offset/progress tại đây; `blueskypulse-source.json` ràng buộc checkpoint với Kafka bootstrap/topic, output path và phiên bản schema Bronze. Đổi source/output mà giữ checkpoint sẽ bị từ chối. `startingOffsets` chỉ áp dụng khi tạo query mới.

Chỉ chạy một query trên mỗi cặp output/checkpoint. Khi resume phải giữ cả checkpoint lẫn output và `_spark_metadata`; không dùng checkpoint mới để ghi nối vào output cũ. Trong container, manifest ghi đường dẫn `/app/processing/...`; không chuyển cùng checkpoint qua lại giữa host và container với output path khác.

`failOnDataLoss=true`: mất offset do retention/topic bị tạo lại làm job báo lỗi thay vì âm thầm bỏ qua. Bước này chưa có dedup nghiệp vụ, DLQ, Silver, ClickHouse writer hoặc cam kết exactly-once giữa nhiều nơi lưu.

### F.4. Kiểm chứng và giới hạn

**Kết quả nghiệm thu Docker ngày 2026-10-31:**

- Kafka healthy, container processing chạy Linux; đã chạy `prepare-kafka` thành công. Khi kiểm tra ban đầu, container chỉ chạy `sleep infinity`, chưa có stream đang hoạt động.
- Bộ test runtime: **33 pass, 1 deselected** với `PROCESSING_SPARK_TESTS=1` và `-k 'not invalid_spark_archive'`. Bao gồm ba test Spark thực tế, không skip test Parquet/checkpoint. Test bị loại là test script audit `audit_spark_archive.py`; script này không cần cho runtime và không được copy/mount vào container.
- Topic riêng `bsky.acceptance.bronze.20261031`, một partition, retention một giờ: gửi một post-create mẫu, chạy `stream-bronze --available-now` thu được một dòng ở offset 0. Chạy lại cùng checkpoint khi chưa có message mới vẫn một dòng; sau khi thêm post-create thứ hai, chạy lại thu được đúng hai dòng ở offset `[0, 1]`. Raw bytes, JSON, Kafka topic/partition/timestamp và metadata tiếp nhận được kiểm tra bằng assertion.
- Output/checkpoint nghiệm thu nằm dưới `processing/data/acceptance/20261031`, tách khỏi output/checkpoint live. Các lần chạy dùng cùng query ID `18586499-daab-40b7-82f7-4b5647e3a02f`, chứng minh checkpoint được tiếp tục qua các process và lần tạo lại container.
- Tại lúc kiểm tra, cả sáu partition của `bsky.raw.jetstream.live` có end offset 0, chưa có collector đang chạy trong Compose. Chưa nghiệm thu collector → topic live → Bronze hoặc luồng realtime chạy liên tục; demo này được hoãn đến khi hoàn thành pipeline theo quyết định phạm vi demo local. Ô 2 được chốt dựa trên kiểm thử topic riêng; không có stream nghiệm thu chạy nền sau kiểm tra.

**Lịch sử kiểm tra trước khi chạy Docker:**

Đã chạy trên host Windows trước khi dọn environment: **32 test pass, 1 skip**, gồm 30 test Python và 2 kiểm tra Spark thực tế. Hai test Spark xác nhận raw bytes/key/header/tombstone/metadata được giữ và JVM nạp được Kafka provider. Test ghi Parquet và tiếp tục checkpoint bị skip vì host thiếu native Hadoop. `pip check` pass; Compose profile `processing` parse thành công. Image chưa được build; container, Kafka và Parquet/resume thực tế chưa được kiểm chứng.

Sau thay đổi bỏ chu kỳ chờ cố định: hai test trong [test_bronze_trigger.py](tests/test_bronze_trigger.py) đã pass bằng `unittest`, xác nhận realtime không đặt trigger cố định và `--available-now` vẫn giữ trigger giới hạn. Chưa chạy lại toàn bộ pytest/Spark ở lần thay đổi này: environment Windows đã dọn, Docker API chưa sẵn sàng. Không khởi động Docker/container để chạy kiểm tra.

Sau khi build image và `prepare-kafka`, chạy các test offline trong Linux container; lệnh này không kết nối Kafka hoặc tự bật hạ tầng:

```powershell
docker compose -f infra/docker-compose.yml run --rm --no-deps -e PROCESSING_SPARK_TESTS=1 --entrypoint python processing -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive'
```

Test filesystem tạo input JSON tạm, ghi Bronze, thêm input mới rồi khởi động lại query hai lần với cùng checkpoint. Kỳ vọng output có đúng hai offset `[0, 1]`, giữ raw text và UTC timestamp; không đọc lại file cũ. Test này kiểm tra file sink/checkpoint, chưa thay thế kiểm chứng nguồn Kafka.

Demo luồng live sau khi hoàn thành pipeline (không chặn hoàn thành ô 2 trong phạm vi demo local):

1. Chạy consumer và collector theo B/F; `inspect-bronze` có dòng và các cột theo F.3.
2. Dừng collector, đợi consumer xử lý hết; ghi nhận count/min/max offset của mỗi partition.
3. Dừng rồi bật lại processing với cùng output/checkpoint; khi chưa có sự kiện mới, số dòng không tăng.
4. Bật lại collector; các offset mới được ghi tiếp, dữ liệu cũ còn nguyên. Kiểm tra lỗi container nếu Kafka mất offset hoặc ghi file thất bại.
5. Ghi nhận kết quả demo live và resume. Ô 2 đã hoàn thành trong phạm vi demo local bằng kiểm thử topic riêng; triển khai parse envelope ở ô 3 trước buổi demo này.

## G. Làm việc với container Linux

### G.1. Build và chạy

Mở VS Code trên Windows như bình thường. Collector và processing là hai service riêng trong [Compose](../infra/docker-compose.yml); các bước build, migrate, tạo job và chạy demo nằm ở [hướng dẫn Compose](../infra/README.md). Không cần Reopen in Container.

Container processing chỉ chạy `sleep infinity` khi khởi động; stream do người dùng tự gọi bằng command. Sau khi bật container ở dưới, chạy `docker compose -f infra/docker-compose.yml exec processing python -m bluesky_processing stream-bronze` khi muốn bắt đầu xử lý.

Chạy từ repository root trên host:

```powershell
docker compose -f infra/docker-compose.yml build processing
docker compose -f infra/docker-compose.yml up -d kafka kafka-init
docker compose -f infra/docker-compose.yml run --rm --no-deps --entrypoint python processing -m bluesky_processing prepare-kafka
docker compose -f infra/docker-compose.yml up -d processing
```

### G.2. Chạy và kiểm thử

Chạy test mặc định trong container đang hoạt động:

```powershell
docker compose -f infra/docker-compose.yml exec processing python -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive'
```

Khi cần test Spark trên Linux, dừng stream rồi chạy container tạm:

```powershell
docker compose -f infra/docker-compose.yml stop processing
docker compose -f infra/docker-compose.yml run --rm --no-deps --entrypoint python -e PROCESSING_SPARK_TESTS=1 processing -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive'
```

Test Spark dùng dữ liệu tạm; không thay thế kiểm chứng Kafka thực tế ở F.4. Các lệnh này do người dùng thực hiện, chưa được chạy trong bước cấu hình Compose.

### G.3. Mở terminal trong container

```powershell
docker compose -f infra/docker-compose.yml exec processing bash
```

Trong shell Linux:

```bash
python -m bluesky_processing config
python -m bluesky_processing inspect-bronze
```

Để thao tác thủ công khi chưa bật service, dùng container tạm:

```powershell
docker compose -f infra/docker-compose.yml run --rm --no-deps --entrypoint bash processing
```

Trong container tạm, có thể chạy `python -m bluesky_processing stream-bronze` sau khi chuẩn bị connector và Kafka. Không chạy thêm query nếu service processing khác đang dùng cùng output/checkpoint. Cấu hình F5 dành cho Dev Container đã được bỏ; bước này chỉ chuẩn bị Compose và shell Linux, chưa thêm package debugger.

### G.4. Environment, dữ liệu và vòng đời

| Thành phần | Vị trí / hành vi |
|---|---|
| VS Code, extension và Git | Chạy trên Windows với repository hiện tại. |
| Source processing | `processing/src` bind mount tới `/app/processing/src`; restart process/container sau khi sửa code. |
| Test | `processing/tests` bind mount tới `/app/processing/tests`. |
| Python environment | `/app/processing/.venv`, nằm trong image; giữ lockfile và audit hiện có. |
| Parquet/checkpoint | Host `processing/data`; container `/app/processing/data`. |
| Cache connector/Spark | Host `processing/.cache/container`; container `/app/processing/.cache/container`. |

Đổi dependency hoặc Dockerfile thì build lại image. Giữ nguyên báo cáo audit và quyết định chấp nhận Spark JAR cho demo local; không thêm dependency trong lần thay đổi này. Các service do người dùng tự khởi động/dừng, đóng VS Code không tự dừng container.

## H. Parse và chuẩn hóa post sang Silver

### H.1. Chạy và kiểm tra

Bronze giữ nguyên raw; Silver đọc các file Bronze đã ghi xong, parse envelope và chuyển nhánh post sang `post_changes`. Like/repost vẫn được giữ trong Bronze và có thể parse bằng cùng hàm; bước sinh tương tác/enrichment sẽ triển khai sau. Nhánh post dựa trên `collection`, không lọc lại `operation=create` hay tách dữ liệu lỗi. Reply/quote vẫn sinh record post; quan hệ tương tác còn ở raw cho bước sau.

Sau khi Bronze đã có Parquet, chạy trong container processing (terminal riêng nếu Bronze đang stream):

```powershell
docker compose -f infra/docker-compose.yml exec processing python -m bluesky_processing stream-silver-posts
```

Để xử lý hết Bronze hiện có rồi thoát, khi không có query Silver khác dùng cùng checkpoint:

```powershell
docker compose -f infra/docker-compose.yml exec processing python -m bluesky_processing stream-silver-posts --available-now
docker compose -f infra/docker-compose.yml exec processing python -m bluesky_processing inspect-silver-posts
```

Output: `processing/data/silver/post_changes/event_date=YYYY-MM-DD/*.parquet`. Checkpoint: `processing/data/checkpoints/silver-post-changes`; manifest ràng buộc input Bronze, output Silver, phiên bản schema và nguồn `event_time`. Giữ cả output, `_spark_metadata` và checkpoint khi chạy lại. Checkpoint Silver độc lập với checkpoint Kafka → Bronze; không dùng checkpoint mới để ghi nối output cũ.

Chế độ mặc định dùng micro-batch liên tục, không đặt chu kỳ chờ cố định. Không có watermark hoặc bước bỏ dữ liệu đến trễ; post được ghi theo ngày UTC của `event_time`, dù nhận ở ngày khác. Checkpoint chống đọc lại file Bronze đã xử lý, chưa khử trùng nghiệp vụ nếu cùng sự kiện xuất hiện trong file Bronze mới.

### H.2. Schema và quy ước thời gian

| Nhóm field | Nội dung |
|---|---|
| `record_uri`, `operation`, `author_did` | URI từ DID/collection/rkey, thao tác nguồn và tác giả. |
| `event_time`, `post_created_at` | Spark timestamp, cùng lấy từ `record.createdAt` của post; parse offset nguồn và lưu UTC (+00:00), giữ microsecond. |
| `text_raw`, `text_match` | Giữ text gốc; bản so khớp chữ thường và Unicode NFC, giữ dấu tiếng Việt. |
| `lang`, `hashtags` | Lấy ngôn ngữ đầu tiên và mã chính (`vi-VN` → `vi`); thiếu/sai định dạng thành `unknown`. Hashtag lấy từ tags và facet loại tag, chuẩn hóa NFC/chữ thường, loại trùng và sắp xếp ổn định; không tự quét hashtag từ text. |
| `topic_ids` | Hiện là mảng rỗng vì chưa triển khai đọc/khớp topic dictionary; chưa dùng output này để nghiệm thu phân loại topic. |
| `source`, `ingest_mode`, `job_id`, `source_seq` | Metadata nguồn từ envelope; sequence không phải offset Kafka. |
| `source_time`, `source_witnessed_at` | Timestamp UTC từ `payload.time` và `payload.witnessedAt`; giữ riêng để đối chiếu với thời gian phát sinh. |
| `collector_ingest_time`, `kafka_timestamp`, `ingested_at` | Các mốc UTC của collector, Kafka và Bronze micro-batch. Không thay thế `event_time`. |
| `kafka_topic`, `kafka_partition`, `kafka_offset` | Tham chiếu về raw Bronze để truy vết. |
| `event_date` | Ngày UTC của `event_time`, dùng partition Silver. |

Spark/Parquet lưu timestamp có độ chính xác microsecond, session UTC; khi có API phục vụ, serialize ISO 8601 kèm `Z` hoặc `+00:00` để frontend tự đổi múi giờ hiển thị. Không tự bù giờ nhận/giờ hiện tại khi thiếu `createdAt`.

### H.3. Kiểm chứng và phạm vi còn lại

Test runtime chạy trong Docker Linux, không cần script audit trong image:

```powershell
docker compose -f infra/docker-compose.yml exec -T -e PROCESSING_SPARK_TESTS=1 processing python -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive'
```

Các test kiểm tra nội dung NFC/chữ thường, tags/facets, thiếu ngôn ngữ, post thường/reply/quote, parse post/like/repost, giữ metadata raw, phân biệt giờ tạo với giờ nguồn/collector/Kafka/xử lý và chuyển `+07:00` sang UTC qua ngày với microsecond. Test Silver ghi một post, chạy lại không có file mới vẫn một post; thêm file Bronze mới rồi chạy lại có hai post, cùng query ID/checkpoint.

Kết quả ngày 2026-10-31: **48 test pass, 1 deselected**, không skip test Spark. Image processing đã rebuild và container đã tạo lại. Test bị loại là kiểm thử script audit, không thuộc bộ runtime. Không thêm thư viện hoặc đưa script audit vào image.

Đã chạy CLI `stream-silver-posts --available-now` hai lần trên Bronze của bộ nghiệm thu Kafka ở F.4 (`PROCESSING_DATA_DIR=data/acceptance/20261031`, `PROCESSING_CHECKPOINT_DIR=data/acceptance/20261031/checkpoints`). Cả hai lần dùng query ID `f31cd3c9-819e-4fca-833c-70a6d930af5f`; `inspect-silver-posts` xác nhận đúng hai dòng, `event_time` UTC từ `09:25:00` đến `09:25:01` ngày 2026-10-31. Output này nằm riêng dưới `processing/data/acceptance/20261031/silver/post_changes`; chưa dùng output live và không để stream thử chạy nền.

Chưa có ClickHouse writer/rollup, dictionary/watchlist hoặc record tương tác đã enrichment. Demo live từ collector và kiểm thử lỗi hạ tầng chuyên sâu tiếp tục hoãn theo phạm vi demo local đã thống nhất.
