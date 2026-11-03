# Tài Liệu Thiết Kế Hệ Thống BlueskyPulse Processing

**Phiên bản:** 1.0.0
**Ngày cập nhật:** 2026-11-03
**Tác giả:** Nhóm BlueskyPulse

Tài liệu mô tả kiến trúc, luồng xử lý, dữ liệu và module của processing theo triển khai hiện tại. Luồng chính đọc Kafka một lần, lưu raw vào Bronze và ghi dữ liệu chuẩn hóa trực tiếp vào ClickHouse; worker enrichment bổ sung metadata bài đích cho tương tác. Các phần dưới trình bày thiết kế hệ thống, không bao gồm hướng dẫn triển khai hoặc quy trình phát triển.

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Tổng quan](#a-tổng-quan)
  - [A.1. Mục tiêu và tính năng](#a1-mục-tiêu-và-tính-năng)
  - [A.2. Đầu vào và đầu ra](#a2-đầu-vào-và-đầu-ra)
- [B. Kiến trúc hệ thống](#b-kiến-trúc-hệ-thống)
  - [B.1. Các thành phần](#b1-các-thành-phần)
  - [B.2. Quan hệ giữa các thành phần](#b2-quan-hệ-giữa-các-thành-phần)
- [C. Thiết kế luồng xử lý](#c-thiết-kế-luồng-xử-lý)
  - [C.1. Khởi tạo lượt xử lý và latest/resume](#c1-khởi-tạo-lượt-xử-lý-và-latestresume)
  - [C.2. Xử lý Kafka micro-batch](#c2-xử-lý-kafka-micro-batch)
  - [C.3. Enrichment tương tác](#c3-enrichment-tương-tác)
  - [C.4. Ghi dữ liệu và cập nhật rollup](#c4-ghi-dữ-liệu-và-cập-nhật-rollup)
  - [C.5. Các nhánh lỗi, retry và khôi phục](#c5-các-nhánh-lỗi-retry-và-khôi-phục)
- [D. Thiết kế dữ liệu và xử lý nghiệp vụ](#d-thiết-kế-dữ-liệu-và-xử-lý-nghiệp-vụ)
  - [D.1. Quy ước dữ liệu chung](#d1-quy-ước-dữ-liệu-chung)
  - [D.2. Dữ liệu đầu vào và Bronze](#d2-dữ-liệu-đầu-vào-và-bronze)
  - [D.3. Dữ liệu cấu hình và snapshot](#d3-dữ-liệu-cấu-hình-và-snapshot)
  - [D.4. Dữ liệu normalized](#d4-dữ-liệu-normalized)
  - [D.5. Dữ liệu trạng thái và checkpoint](#d5-dữ-liệu-trạng-thái-và-checkpoint)
  - [D.6. Rollup và query BR1–BR6](#d6-rollup-và-query-br1br6)
- [E. Thiết kế module](#e-thiết-kế-module)
  - [E.1. Nhóm điều phối và chuẩn hóa](#e1-nhóm-điều-phối-và-chuẩn-hóa)
  - [E.2. Nhóm cấu hình nghiệp vụ](#e2-nhóm-cấu-hình-nghiệp-vụ)
  - [E.3. Nhóm enrichment và lưu trữ](#e3-nhóm-enrichment-và-lưu-trữ)
  - [E.4. Quan hệ module và class](#e4-quan-hệ-module-và-class)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.0.0 | 2026-11-03 | Nhóm BlueskyPulse | Thiết kế processing create-only, enrichment, trạng thái bền, normalized và rollup/query BR1–BR6 theo mã nguồn hiện tại. |

## A. Tổng quan

### A.1. Mục tiêu và tính năng

Processing chuyển các sự kiện create thành dữ liệu phân tích có cùng quy ước định danh, thời gian và nội dung. Một lượt thu thập có thể chứa post thường, post reply/quote, like và repost. Post tạo ra dữ liệu bài mới; tương tác tạo ra hoạt động hướng đến một bài đích. Hai loại dữ liệu được xử lý riêng rồi tổng hợp bằng materialized view trong ClickHouse.

Các tính năng chính:

- Đọc topic Kafka bằng Spark Structured Streaming và lưu raw trước khi xử lý nghiệp vụ.
- Chuẩn hóa bài đăng, lọc hashtag theo khoảng theo dõi, phân loại topic và tạo kết quả khớp watchlist.
- Tách like/repost/reply/quote; tái sử dụng metadata bài đã biết, bổ sung bài chưa biết qua AppView.
- Lưu pending, cache metadata và outbox bền để xử lý tương tác độc lập với tốc độ Kafka.
- Ghi ba bảng normalized và cập nhật rollup phút/giờ phục vụ BR1–BR6.
- Giữ tiến độ Spark bằng checkpoint và giữ cấu hình của từng batch bằng snapshot, hỗ trợ tiếp tục và retry.

Thiết kế hiện tại chỉ tính hoạt động create đã quan sát. Không rút đóng góp khi có update/delete, không coi số liệu là trạng thái hiện hành đầy đủ của Bluesky. Checkpoint và token hỗ trợ khôi phục trong các điều kiện cụ thể tại C.5, không tạo transaction chung giữa Kafka, filesystem, SQLite và ClickHouse.

### A.2. Đầu vào và đầu ra

| Loại | Dữ liệu |
|---|---|
| Kafka | Envelope `schema_version=1`, chứa metadata ingestion và record Jetstream của các collection post/like/repost. |
| PostgreSQL | Khoảng theo dõi hashtag, dictionary topic và watchlist. |
| AppView | Metadata bài đích từ `app.bsky.feed.getPosts` khi chưa có trong cache. |
| Bronze | Kafka raw Parquet và JSON request/response L4, kèm thông tin truy vết. |
| Normalized | `post_changes`, `post_watchlist_checks`, `interaction_changes` trong ClickHouse. |
| Rollup/query | Số bài, mention, tương tác, distinct và các query phân tích theo thời gian/nhãn/ngôn ngữ/tác giả. |
| Trạng thái bền | Spark checkpoint, snapshot cấu hình, metadata cache, pending, staged batch và outbox. |

Bronze là nơi lưu raw; Silver là dữ liệu normalized trong ClickHouse, không có Silver Parquet trong luồng chính. Luồng realtime chuẩn hóa DataFrame đang ở bộ nhớ, không đọc lại Bronze để tạo Silver.

## B. Kiến trúc hệ thống

### B.1. Các thành phần

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph Interfaces["Tiếp nhận và điều phối"]
        Stream["Spark Structured Streaming"]
        Worker["Enrichment Worker"]
    end
    subgraph Business["Xử lý nghiệp vụ"]
        Normalize["Chuẩn hóa post và tách tương tác"]
        Rules["Snapshot hashtag, topic, watchlist"]
        Enrich["Bổ sung metadata và tạo outbox"]
    end
    subgraph Storage["Nguồn dữ liệu và lưu trữ"]
        Kafka[("Kafka")]
        Postgres[("PostgreSQL")]
        Bronze[("Bronze Parquet / JSON")]
        State[("SQLite Enrichment State")]
        Checkpoint[("Checkpoint / Snapshot JSON")]
        ClickHouse[("ClickHouse Normalized / Rollup")]
        AppView["AppView getPosts"]
    end
    Stream --- Kafka
    Stream --- Normalize
    Normalize --- Rules
    Rules --- Postgres
    Rules --- Checkpoint
    Stream --- Checkpoint
    Normalize --- Bronze
    Normalize --- ClickHouse
    Normalize --- State
    Worker --- Enrich
    Enrich --- State
    Enrich --- AppView
    Enrich --- Bronze
    Enrich --- ClickHouse
    Enrich --- Postgres
    classDef InterfaceLayer fill:#FBE7C1,stroke:#595959,color:#222222
    classDef InternalLayer fill:#D8F8F1,stroke:#595959,color:#222222
    classDef ExternalTechnology fill:#DCEBFC,stroke:#595959,color:#222222
    class Stream,Worker InterfaceLayer
    class Normalize,Rules,Enrich InternalLayer
    class Kafka,Postgres,Bronze,State,Checkpoint,ClickHouse,AppView ExternalTechnology
    style Interfaces fill:#FBE7C1,stroke:#595959,color:#222222
    style Business fill:#D8F8F1,stroke:#595959,color:#222222
    style Storage fill:#DCEBFC,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

Các đường trong sơ đồ thể hiện quan hệ kết nối; thứ tự đọc/ghi được mô tả bằng sequence ở C.

| Thành phần | Tính năng |
|---|---|
| Spark Structured Streaming | Đọc Kafka, gọi `process_batch` qua `foreachBatch`, quản lý offset và tiến độ truy vấn. |
| Pipeline | Archive raw, chốt snapshot, chuẩn hóa post/checks, ghi ClickHouse và đưa tương tác vào pending. |
| PostgreSQL | Lưu cấu hình có thể thay đổi; processing đọc thành snapshot trước khi ghi dữ liệu nghiệp vụ của batch. |
| Enrichment Worker | Xử lý pending độc lập với batch Kafka; dùng cache hoặc gọi AppView, tạo và gửi outbox. |
| SQLite | Giữ metadata chuẩn theo URI, pending, dấu batch đã stage, outbox và lịch gọi/retry. |
| ClickHouse | Lưu normalized, chạy chuỗi MV incremental và cung cấp query trên aggregate state. |
| Filesystem | Lưu Bronze, checkpoint, snapshot và SQLite state; các loại dữ liệu có vùng lưu riêng. |

### B.2. Quan hệ giữa các thành phần

Có hai luồng tiến độ chạy độc lập:

1. **Luồng Kafka:** batch hoàn thành sau khi đã archive raw, ghi post/checks và stage tương tác vào SQLite. Hoàn thành batch không đồng nghĩa mọi tương tác đã có trong ClickHouse.
2. **Luồng enrichment:** tiếp tục xử lý pending/outbox, kể cả khi không có Kafka input mới. Tương tác có thể được ghi muộn hơn nhưng giữ `event_time` nguồn.

Metadata post hợp lệ được đưa vào cache trước khi ghi post. Nhờ đó like/reply/repost trỏ đến bài đã biết có thể được xử lý mà không gọi HTTP. Cache lưu metadata đầy đủ, gồm toàn bộ hashtag và topic đã phân loại; danh sách hashtag ghi Silver được lọc riêng theo thời gian từng hoạt động.

Kiến trúc state hiện tại gắn với một filesystem trên một host. SQLite dùng WAL và `synchronous=FULL`; worker dùng file lock để không có hai vòng enrichment đồng thời trên cùng state. Đây không phải thiết kế phân phối pending qua nhiều host.

## C. Thiết kế luồng xử lý

### C.1. Khởi tạo lượt xử lý và latest/resume

Một lượt xử lý được biểu diễn bằng `ProcessingRun(run_id, checkpoint)`. `run_id` là UUID dạng hex; thư mục checkpoint thực tế là một thư mục con theo run nằm trong checkpoint root. `latest-run.json` chỉ đến run được chuẩn bị gần nhất, không phải dấu xác nhận run đã xử lý thành công dữ liệu.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Điều phối
        participant Entry as Entry Point
        participant Pipeline as Pipeline
    end
    box rgb(218,244,239) Tiến độ bền
        participant Files as Checkpoint Files
    end
    box rgb(192,229,232) Streaming
        participant Spark as Spark Query
        participant Kafka as Kafka
    end
    Entry->>Pipeline: prepare_run(resume, checkpoint root)
    Pipeline->>Files: Kiểm tra đường dẫn và latest-run
    alt Resume có run đã lưu
        Files-->>Pipeline: run_id và manifest
        Pipeline->>Pipeline: Đối chiếu source, target và version
    else Lượt mới hoặc chưa có latest-run
        Pipeline->>Files: Tạo run_id và manifest mới
    end
    Pipeline->>Files: Thay thế latest-run bằng file tạm
    Pipeline-->>Entry: ProcessingRun
    Entry->>Spark: start_processing(checkpointLocation)
    alt Có tiến độ Spark của run
        Spark->>Kafka: Tiếp tục offset đã lưu
    else Chưa có tiến độ Spark
        Spark->>Kafka: Bắt đầu từ latest
    end
```

</div>

| Trạng thái lựa chọn | Kết quả thiết kế |
|---|---|
| Không yêu cầu resume | Tạo run mới, không dùng offset của run trước; Kafka bắt đầu từ latest. |
| Resume ở root mặc định | Đọc run được chỉ bởi `latest-run.json`, kiểm tra manifest rồi dùng lại checkpoint. |
| Resume ở root riêng | Áp dụng cùng cơ chế trên root được chỉ định; root không phải thư mục run con. |
| Resume nhưng chưa có latest-run | Chuẩn bị run mới; không tự suy ra offset lịch sử khác. |
| Latest-run/manifest không hợp lệ hoặc binding khác | Báo lỗi, không tự chuyển thành run khác để đọc tiếp. |

Manifest ràng buộc phiên bản pipeline, nguồn `event_time`, Kafka bootstrap/topic, đường dẫn Bronze, ClickHouse URL/database/kích thước chunk, vị trí enrichment state và fingerprint nguồn cấu hình PostgreSQL. Đổi thông tin ràng buộc sẽ không được tiếp tục checkpoint cũ. Đường dẫn Bronze và checkpoint không được chồng lấn; thư mục legacy hoặc run con cũng không được dùng như root.

Kafka options đặt `startingOffsets=latest`, `failOnDataLoss=true`, có headers và giới hạn offset mỗi trigger. `latest` áp dụng khi truy vấn chưa có tiến độ; resume dùng offset Spark đã lưu. Luồng mặc định chạy micro-batch nối tiếp; biến thể available-now xử lý phần dữ liệu có sẵn rồi kết thúc, vẫn dùng checkpoint.

### C.2. Xử lý Kafka micro-batch

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Luồng xử lý
        participant Spark as Spark Query
        participant Pipeline as Pipeline
    end
    box rgb(218,244,239) Dữ liệu bền
        participant Bronze as Bronze Parquet
        participant Config as PostgreSQL / Snapshot Files
        participant State as Enrichment State
        participant CH as ClickHouse
    end
    Spark->>Pipeline: foreachBatch(records, batch_id)
    Pipeline->>Pipeline: to_bronze và persist
    alt Batch không có dòng
        Pipeline-->>Spark: Kết thúc batch rỗng
    else Có dữ liệu
        Pipeline->>Bronze: Archive raw của run/batch
        Pipeline->>Config: Nạp hoặc dùng lại ba snapshot
        Config-->>Pipeline: Hashtag, topic, watchlist
        Pipeline->>Pipeline: Parse envelope và chuẩn hóa nội dung
        Pipeline->>State: Seed metadata post theo URI
        State-->>Pipeline: Metadata chuẩn đã lưu
        Pipeline->>Pipeline: Tạo post và watchlist checks
        Pipeline->>CH: Insert post_changes
        Pipeline->>CH: Insert post_watchlist_checks
        Pipeline->>State: Stage interaction candidates
        State-->>Pipeline: Ghi pending và staged_batches
        Pipeline-->>Spark: Hoàn thành callback
    end
```

</div>

Thứ tự này giữ raw trước các biến đổi nghiệp vụ. Trong batch có dữ liệu:

1. `to_bronze` giữ bytes và tọa độ Kafka, thêm giờ tiếp nhận nội bộ. DataFrame được persist để các nhánh dùng cùng batch.
2. `archive_batch` ghi Parquet theo run/batch. Nếu đã có `_SUCCESS` thì giữ output hoàn chỉnh; nếu chưa hoàn chỉnh thì ghi đè riêng thư mục batch đó.
3. Mỗi loại cấu hình được đọc một lần hoặc lấy lại snapshot đã lưu. Cả ba snapshot đều được chốt trước khi seed metadata và ghi normalized; chúng được chụp bằng các statement riêng, không phải một transaction chung cho ba dictionary.
4. Parse envelope; seed metadata của post hợp lệ theo thứ tự Kafka topic/partition/offset. Cache trả về phiên bản metadata đầu tiên của URI.
5. Tạo post từ collection post. Phân loại topic bằng nội dung đầy đủ; lọc hashtag theo `event_time`. Watchlist checks chỉ được tạo cho post có ít nhất một watchlist khớp.
6. Ghi post trước, checks sau bằng các insert riêng. Sau đó tách và stage tương tác vào SQLite cùng tracking bounds của batch.
7. Callback trả thành công thì Spark có thể hoàn tất tiến độ batch. Nếu có exception, batch chưa được coi là hoàn thành qua callback; các dữ liệu đã ghi trước lỗi vẫn có thể tồn tại và được xử lý theo C.5.

Post reply/quote đi qua cả nhánh bài mới và nhánh tương tác. Like/repost vẫn có trong Bronze nhưng không được ghi thành post. Pipeline không lọc lại create hoặc triển khai một nhánh quarantine cho input lỗi; envelope được parse theo contract tin cậy, lỗi parse có thể làm batch thất bại.

### C.3. Enrichment tương tác

Tương tác thiếu metadata bài đích được giữ trong pending. Worker ưu tiên gửi lại outbox cũ, rồi xử lý URI đã có cache và các URI cần lấy metadata.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Enrichment
        participant Worker as Enrichment Worker
        participant AppClient as AppView Client
    end
    box rgb(218,244,239) State và lưu trữ
        participant State as SQLite State
        participant Bronze as Bronze L4 JSON
        participant CH as ClickHouse
    end
    box rgb(192,229,232) Metadata nguồn
        participant AppView as AppView getPosts
    end
    Worker->>State: Giữ worker lock, đọc outbox
    loop Mỗi chunk outbox cũ
        Worker->>CH: Insert interaction với token cũ
        CH-->>Worker: Thành công
        Worker->>State: Acknowledge chunk
    end
    Worker->>State: Chọn URI đến lượt và đọc cache
    State-->>Worker: Metadata có sẵn và URI còn thiếu
    opt Có URI thiếu và hết thời gian defer
        loop Nhóm tối đa 25 URI
            Worker->>State: Reserve khoảng cách request
            Worker->>AppClient: get_posts(uris)
            AppClient->>AppView: HTTPS getPosts
            AppView-->>AppClient: HTTP status và response body
            AppClient->>Bronze: Lưu request, response, fetched_at
            AppClient-->>Worker: Posts và retry_at
            Worker->>State: Remember metadata hợp lệ
        end
    end
    Worker->>State: Đọc pending có metadata
    Worker->>Worker: Ghép metadata, lọc hashtag theo event_time
    Worker->>State: Lưu chunk outbox và đánh dấu ready
    Worker->>CH: Insert interaction_changes
    CH-->>Worker: Thành công
    Worker->>State: Xóa pending đã ack và outbox
```

</div>

**Điều kiện bắt đầu một vòng xử lý:** có outbox chưa gửi, có pending đã có metadata, có ít nhất 25 URI thiếu metadata đến lượt, hoặc pending đủ điều kiện đã chờ đến khoảng gom mặc định 60 giây. URI đủ metadata không phải chờ gom đủ 25. Worker kiểm tra công việc theo chu kỳ ngắn; ngưỡng thời gian không phải cam kết độ trễ tối đa khi gặp lỗi hoặc có backlog.

Một vòng mặc định chọn tối đa 250 URI và lấy tối đa 10.000 pending rows; mỗi HTTP request tối đa 25 URI. URI chưa giải quyết được được sắp theo thời điểm thử và thứ tự hàng để các URI mới có cơ hội được xử lý. Khoảng gom URI, giới hạn công việc mỗi vòng và kích thước HTTP request là ba khái niệm riêng.

AppView client lưu raw trước khi diễn giải response. Chỉ metadata hợp lệ, thuộc URI được yêu cầu, có tác giả, text và thời gian tạo hợp lệ mới được nhớ vào cache. Thiếu text/createdAt/tác giả hoặc bài không xuất hiện trong response thì pending vẫn còn. Bài lấy được hợp lệ nhưng thiếu ngôn ngữ có thể có `lang=unknown`; không dùng unknown thay cho việc chưa lấy được bài.

Metadata L4 được phân loại topic bằng dictionary của vòng enrichment lúc lấy bài. Metadata từ post trong Kafka được phân loại bằng snapshot topic của batch. Sau khi cache đã có URI, phiên bản đầu tiên được giữ; không âm thầm phân loại lại lịch sử khi dictionary thay đổi. Hashtag đầy đủ vẫn nằm trong cache, còn hashtag của từng tương tác được lọc bằng tracking bounds đã lưu cùng pending và thời điểm hoạt động nguồn.

HTTP 429 có thể đặt `retry_after` từ Retry-After, với giá trị dự phòng 60 giây. Request được giữ khoảng cách mặc định một giây giữa các lần bắt đầu. Trong thời gian defer, metadata cache vẫn có thể phục vụ các pending đã đủ dữ liệu. Các lỗi HTTP/network hoặc response không dùng được không làm mất pending.

### C.4. Ghi dữ liệu và cập nhật rollup

ClickHouse writer gửi HTTP POST với payload `JSONEachRow`, insert đồng bộ (`async_insert=0`). Writer chỉ chiếu các cột nghiệp vụ của bảng; tọa độ Kafka được dùng để sắp xếp/chunk nội bộ nhưng không đưa vào normalized.

| Nhánh ghi | Thứ tự và nhận diện chunk |
|---|---|
| Post/checks | Sắp theo `(kafka_topic,kafka_partition,kafka_offset)`, chia chunk với số hàng cấu hình, mặc định 1000. Token có dạng `run_id:batch_id:chunk_id`; token được ClickHouse nhận diện trong phạm vi bảng tương ứng. |
| Interaction | Payload đã được lưu trong SQLite outbox trước khi gửi. Token có dạng `enrichment:outbox_id`; retry dùng lại ID và payload của chunk cũ. |

Insert normalized kích hoạt incremental MV đọc block mới. MV nguồn tạo aggregate state ở mức phút; insert state phút kích hoạt MV giờ để gộp tiếp. Query cuối cùng dùng `sumMerge` hoặc `uniqExactMerge`, không đọc state như một số đã hoàn tất.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Ghi dữ liệu
        participant Writer as ClickHouse Writer
    end
    box rgb(218,244,239) ClickHouse
        participant Source as Normalized Table
        participant MinuteMV as Source Materialized View
        participant Minute as Minute Aggregate Table
        participant HourMV as Hour Materialized View
        participant Hour as Hour Aggregate Table
    end
    Writer->>Source: HTTP INSERT JSONEachRow
    Source->>MinuteMV: Block normalized mới
    MinuteMV->>Minute: sumState / uniqExactState
    Minute->>HourMV: Block state mới
    HourMV->>Hour: sumMergeState / uniqExactMergeState
    Source-->>Writer: Kết quả request
```

</div>

Sơ đồ thể hiện một nhánh; một bảng normalized có thể cấp dữ liệu cho nhiều MV song song. MV không tự quét toàn bộ nguồn và không tự tổng hợp các dòng đã có trước khi MV được tạo. Toàn bộ bảng đích và MV giờ cần tồn tại trước khi nhận block nguồn. Post, checks, interaction và các state liên quan không được ghi bằng một transaction xuyên nhiều hệ thống.

### C.5. Các nhánh lỗi, retry và khôi phục

| Điểm xảy ra lỗi hoặc retry | Hành vi của thiết kế |
|---|---|
| Archive raw chưa hoàn chỉnh | Batch chưa có `_SUCCESS` sẽ được ghi đè lại đúng vùng run/batch khi retry. |
| Archive đã hoàn chỉnh | `_SUCCESS` ngăn archive lại batch raw; các bước nghiệp vụ vẫn có thể tiếp tục/retry. |
| Đọc PostgreSQL thất bại | Snapshot mới không được hoàn tất; batch không tiếp tục bằng một cấu hình rỗng giả định. |
| Snapshot đã tồn tại | Đọc lại và kiểm fingerprint, giữ cùng cấu hình cho batch retry. Snapshot lỗi checksum gây lỗi thay vì tự đọc cấu hình mới. |
| Post đã ghi nhưng checks/stage lỗi | Callback có thể được chạy lại; post/checks dùng token và thứ tự chunk ổn định, stage dùng dấu run/batch. |
| Stage tương tác được gọi lại | `staged_batches` ngăn tạo lại pending của cùng run/batch trong transaction SQLite. |
| AppView lỗi hoặc thiếu bài | Giữ pending; các URI sẽ được thử ở vòng sau theo lịch lựa chọn/defer. Không ghi tương tác thiếu metadata vào ClickHouse. |
| Ghi interaction thành công nhưng mất ACK | Outbox vẫn tồn tại. Vòng sau gửi lại cùng payload/token, rồi mới acknowledge. |
| Process dừng sau khi stage | Pending/outbox vẫn còn trong SQLite; vòng worker tiếp theo có thể xử lý độc lập với Kafka. |
| Worker đồng thời trên cùng state | File lock không cho hai vòng enrichment cùng giữ quyền xử lý state đó. |
| Kafka mất dữ liệu offset cần đọc | `failOnDataLoss=true` làm truy vấn lỗi; không tự bỏ qua và nhận là đã xử lý đầy đủ. |

Snapshot được ghi bằng file tạm, flush/fsync rồi replace. `latest-run.json` cũng được cập nhật qua file tạm và replace. SQLite transaction giữ các chuyển trạng thái stage/outbox/ack; các transaction này không bao gồm filesystem Bronze hoặc request ClickHouse.

Normalized và rollup đặt `non_replicated_deduplication_window=10000`; writer bật dedup insert và dependent materialized view. Cửa sổ này giữ khả năng nhận diện các block/token gần đây, không phải khoảng thời gian 10.000 giây hay unique constraint theo URI. Retry khác run, thay đổi payload/chunk hoặc vượt cửa sổ vẫn có thể làm tăng số đếm. Thiết kế không bảo đảm exactly-once cho mọi lỗi một phần trong chuỗi MV hoặc giữa các nơi lưu.

## D. Thiết kế dữ liệu và xử lý nghiệp vụ

### D.1. Quy ước dữ liệu chung

| Khái niệm | Quy tắc |
|---|---|
| Phạm vi sự kiện | Chỉ xử lý create từ input đã được lọc theo contract. Không xử lý update/delete hoặc signed delta. |
| URI nguồn | `at://{did}/{collection}/{rkey}`; URI record tương tác khác URI bài nhận tương tác. |
| `event_time` | Lấy từ `message.payload.record.createdAt` của hoạt động nguồn. Với reply/quote là giờ tạo post chứa quan hệ đó. |
| Giờ tạo bài đích | `subject_created_at`, lấy từ metadata bài đích; không thay thế event_time tương tác. |
| Giờ truy vết | Giờ nguồn, ingestion, Kafka timestamp và fetched_at không dùng thay event_time nghiệp vụ. |
| Chuẩn thời gian | Spark session UTC; normalized dùng DateTime64(6, UTC); bucket phút/giờ dùng DateTime(UTC). |
| Cửa sổ query | `[date_from,date_to)`, căn phút hoặc giờ theo grain được đọc. |
| Nhãn | Topic phân loại nội dung; hashtag Silver là nhãn theo dõi; watchlist là tập từ khóa cần theo dõi. Không đồng nhất ba khái niệm này. |

Các mảng nhãn được loại trùng trước khi mở thành dòng MV. Một bài có thể thuộc nhiều topic/hashtag; đóng góp một lần cho từng nhãn, không cộng chéo nhãn để suy tổng toàn tập. Topic/watchlist không dùng để loại bỏ post không khớp khỏi `post_changes`.

### D.2. Dữ liệu đầu vào và Bronze

**Kafka envelope** gồm các nhóm trường:

| Nhóm | Trường chính | Ý nghĩa |
|---|---|---|
| Phiên bản | schema_version | Phiên bản contract envelope, hiện tại là 1. |
| Ingestion | ingest.source, mode, job_id, ingest_time | Nguồn và thông tin tiếp nhận để truy vết. |
| Record nguồn | message.payload.did, collection, rkey, operation | Danh tính record và loại hoạt động. |
| Thời gian nguồn | payload.seq, time, witnessedAt | Thông tin thứ tự/thời điểm nguồn, không thay event_time. |
| Nội dung | payload.record | Text, langs, tags/facets, createdAt, subject/reply/embed tùy collection. |

Ví dụ minh họa một post trước chuẩn hóa:

```json
{
  "schema_version": 1,
  "ingest": {
    "source": "jetstream",
    "mode": "realtime",
    "job_id": 0,
    "ingest_time": "2026-11-03T11:01:00Z"
  },
  "message": {
    "payload": {
      "seq": 1,
      "did": "did:plc:author",
      "collection": "app.bsky.feed.post",
      "rkey": "p1",
      "operation": "create",
      "time": "2026-11-03T11:00:00Z",
      "record": {
        "createdAt": "2026-11-03T10:00:00.123456Z",
        "text": "HỌC Spark",
        "langs": ["vi-VN"],
        "tags": ["SPARK", "Spark", "Kafka", "other"]
      }
    }
  }
}
```

**Bronze Kafka Parquet** giữ schema từ DataFrame Kafka và các cột bổ sung:

| Field | Kiểu Spark | Ý nghĩa |
|---|---|---|
| kafka_key | Binary | Kafka key nguyên bytes, có thể null. |
| raw_value | Binary | Kafka value nguyên bytes, kể cả tombstone/null. |
| raw_json | String | Value cast sang string để parse; không thay cho raw bytes. |
| kafka_topic | String | Topic nguồn. |
| kafka_partition | Integer | Partition nguồn. |
| kafka_offset | Long | Offset của record trong partition. |
| kafka_timestamp | Timestamp | Timestamp do Kafka cung cấp. |
| kafka_timestamp_type | Integer | Kiểu timestamp Kafka. |
| kafka_headers | Array&lt;Struct&lt;key:String,value:Binary&gt;&gt; | Headers, giữ value dạng bytes. |
| ingested_at | Timestamp | Thời điểm processing tạo Bronze record. |
| ingest_date | Date | Ngày UTC từ ingested_at, dùng partition Parquet. |

Vị trí logic: `bronze/jetstream/run_id=<run>/batch_id=<20 chữ số>/ingest_date=<ngày>/`. Ngày partition là ngày tiếp nhận nội bộ, không phải ngày event_time. Run/batch phân biệt archive của các lượt đọc; không phải cơ chế unique nghiệp vụ cho record URI.

**Bronze L4 JSON** được lưu theo ngày fetched_at: `bronze/appview/<YYYY-MM-DD>/<request-id>.json`.

| Field | Ý nghĩa |
|---|---|
| endpoint | `app.bsky.feed.getPosts`. |
| request.uris | URI thực sự được yêu cầu trong request. |
| fetched_at | Giờ UTC sau lần gọi HTTP. |
| http_status | Mã HTTP, có thể null khi lỗi mạng. |
| error | Thông tin lỗi mạng/timeout khi có. |
| response_body | Body raw được decode UTF-8 với replacement cho byte lỗi; không chỉ lưu phần posts đã chuẩn hóa. |

Counter như `likeCount`/`repostCount` trong L4 không được dùng để cộng vào số tương tác thu thập. Nguồn số tương tác là các activity create đã đi qua pipeline.

### D.3. Dữ liệu cấu hình và snapshot

#### D.3.1. Hashtag theo dõi

Schema PostgreSQL: [001_tracked_hashtags.sql](../backend/db/001_tracked_hashtags.sql).

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| id | bigint identity, primary key | Định danh một khoảng theo dõi. |
| hashtag | text | Nhãn chuẩn hóa, không rỗng và không bắt đầu bằng #. |
| effective_from | timestamptz | Biên bắt đầu bao gồm. |
| effective_to | timestamptz, nullable | Biên kết thúc không bao gồm; null là khoảng còn mở. |

Partial unique index trên hashtag khi effective_to null bảo đảm tối đa một khoảng mở cho mỗi nhãn. Bật lại tạo khoảng mới; tắt đóng khoảng hiện tại, không xóa lịch sử. Cập nhật cùng một nhãn được tuần tự hóa bằng PostgreSQL advisory transaction lock.

Cấu hình nhãn được strip khoảng trắng ngoài, bỏ một dấu # đầu, lowercase và Unicode NFC; nhãn không hợp lệ bị từ chối. Khi xử lý dữ liệu, một hashtag chỉ được ghi Silver nếu `effective_from <= event_time < effective_to`, hoặc chưa có effective_to. Thêm nhãn hiện tại không tự đưa nhãn vào bài có event_time trước lúc bắt đầu theo dõi.

#### D.3.2. Dictionary topic

Schema PostgreSQL: [002_topic_dictionary.sql](../backend/db/002_topic_dictionary.sql).

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| topic_id | text, primary key | ID theo mẫu chữ thường, số, gạch dưới/gạch ngang; bắt đầu bằng chữ. |
| name | text | Tên hiển thị không rỗng. |
| keywords | text[] | Từ/cụm từ để khớp nội dung. |
| hashtags | text[] | Hashtag để khớp đầy đủ nhãn. |
| enabled | boolean | Rule có tham gia phân loại hay không. |
| updated_at | timestamptz | Giờ cập nhật rule. |

Một rule có ít nhất một keyword hoặc hashtag. Keyword được lowercase, NFC và chuẩn hóa khoảng trắng; các phần tử được loại trùng. Matching dùng biên từ Unicode, các từ trong cụm được nối bằng biểu thức cho một hoặc nhiều ký tự trắng. Rule khớp nếu có keyword trong text_match **hoặc** có hashtag trong tập đầy đủ. Một topic chỉ xuất hiện một lần trong topic_ids của bài.

Topic được xét trước khi lọc hashtag theo dõi. Một nhãn không được theo dõi vẫn có thể làm bài khớp topic. Dictionary topic hiện không có các khoảng hiệu lực theo event_time như hashtag; batch dùng snapshot đã chốt, còn metadata cache giữ kết quả phân loại ban đầu.

#### D.3.3. Watchlist

Schema PostgreSQL: [003_watchlist_dictionary.sql](../backend/db/003_watchlist_dictionary.sql).

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| watchlist_id | text, primary key | ID chuẩn theo cùng dạng topic_id. |
| name | text | Tên hiển thị không rỗng. |
| keywords | text[] | Ít nhất một keyword. |
| enabled | boolean | Rule có tham gia so khớp hay không. |
| updated_at | timestamptz | Giờ cập nhật rule. |

Watchlist dùng quy tắc keyword/biên từ như topic, áp dụng trên text_match. Mỗi bài/watchlist tạo một match; matched_keywords giữ các keyword khớp đã loại trùng và sắp xếp. Khớp nhiều keyword trong cùng watchlist vẫn là một mention.

#### D.3.4. Snapshot theo batch

Mỗi snapshot có `version=1`, `captured_at`, payload cấu hình và fingerprint SHA-256 của JSON được sắp key. Snapshot hashtag giữ các tuple `(hashtag,from,to)`; topic/watchlist giữ danh sách rule, gồm cả enabled để compile các rule đang bật.

| Loại | Vị trí trong checkpoint run |
|---|---|
| Hashtag | `hashtag-snapshots/<batch_id:020d>.json` |
| Topic | `topic-snapshots/<batch_id:020d>.json` |
| Watchlist | `watchlist-snapshots/<batch_id:020d>.json` |

Mỗi lần capture lấy timestamp và các hàng của loại cấu hình đó bằng một PostgreSQL statement. Ba snapshot không có cam kết cùng một timestamp/transaction. Batch retry dùng file đã chốt, không dùng dictionary hiện tại thay thế. Cập nhật topic/watchlist chỉ ảnh hưởng lần phân loại/so khớp mới tương ứng; không tự sửa normalized hoặc rollup cũ.

### D.4. Dữ liệu normalized

#### D.4.1. Chuẩn hóa nội dung và tách quan hệ

| Nội dung | Quy tắc biến đổi |
|---|---|
| text_raw | Giữ text nguồn; không thay bằng text lowercase. |
| text_match | Lowercase rồi chuẩn hóa Unicode NFC. Không tự bỏ dấu tiếng Việt. |
| lang | Lấy langs[0] nếu hợp lệ, bỏ phần vùng và lowercase; vi-VN → vi, en-US → en. Thiếu hoặc không hợp lệ → unknown. |
| Hashtag đầy đủ | Hợp tags và các facet có type app.bsky.richtext.facet#tag, lowercase/NFC, loại trùng và sắp xếp. Không suy hashtag bằng cách quét text thuần. |
| hashtags Silver | Lọc tập đầy đủ theo khoảng theo dõi tại event_time. |
| topic_ids | Khớp rule enabled trên text_match và hashtag đầy đủ; dùng lại topic đã cache khi URI đã được ghi nhớ. |
| Like/repost | Lấy subject.uri của record thuộc collection tương ứng. |
| Reply | Lấy reply.parent.uri; không cộng reply.root thành một quan hệ khác. |
| Quote | Lấy URI từ embed record, kể cả recordWithMedia chứa record embed. |

URI bài đích phải có dạng `at://did:.../app.bsky.feed.post/<rkey>` hợp lệ theo parser hiện tại. Post vừa reply vừa quote tạo hai quan hệ riêng; post thường không tạo tương tác. Tất cả loại tương tác dùng giờ createdAt của record nguồn, kể cả khi bài đích được tạo từ lâu.

#### D.4.2. Bảng post_changes

| Field | Kiểu ClickHouse | Ý nghĩa |
|---|---|---|
| record_uri | String | URI post nguồn. |
| operation | LowCardinality(String) | create trong contract hiện tại. |
| author_did | String | Tác giả post. |
| event_time | DateTime64(6, UTC) | Giờ tạo post nguồn. |
| post_created_at | Nullable(DateTime64(6, UTC)) | Hiện được gán bằng event_time khi chuẩn hóa. |
| text_raw | Nullable(String) | Text gốc. |
| text_match | Nullable(String) | Text phục vụ so khớp. |
| lang | Nullable(String) | Schema cho phép null; chuẩn hóa nội dung hợp lệ tạo mã ngôn ngữ hoặc unknown. |
| hashtags | Array(String) | Hashtag được theo dõi tại event_time. |
| topic_ids | Array(String) | Topic đã phân loại. |

Với ví dụ D.2, giả sử chỉ spark có khoảng theo dõi chứa event_time, topic tech khớp keyword spark và topic full khớp hashtag other, kết quả minh họa là:

```json
{
  "record_uri": "at://did:plc:author/app.bsky.feed.post/p1",
  "operation": "create",
  "author_did": "did:plc:author",
  "event_time": "2026-11-03T10:00:00.123456Z",
  "post_created_at": "2026-11-03T10:00:00.123456Z",
  "text_raw": "HỌC Spark",
  "text_match": "học spark",
  "lang": "vi",
  "hashtags": ["spark"],
  "topic_ids": ["full", "tech"]
}
```

Post vẫn được ghi nếu hashtags/topic_ids rỗng. Giờ nghiệp vụ trong ví dụ là 10:00, không phải 11:00 của payload.time hoặc 11:01 của ingestion.

#### D.4.3. Bảng post_watchlist_checks

| Field | Kiểu ClickHouse | Ý nghĩa |
|---|---|---|
| record_uri | String | URI post được so khớp. |
| operation | LowCardinality(String) | create. |
| event_time | DateTime64(6, UTC) | Giờ tạo post nguồn. |
| matches | Array(Tuple(watchlist_id String, matched_keywords Array(String))) | Các watchlist khớp, mỗi watchlist có một phần tử. |

Ví dụ watchlist brand có hai keyword học spark và spark thì post trên tạo một phần tử `matches=[{"watchlist_id":"brand","matched_keywords":["học spark","spark"]}]`. Bảng không ghi các post không có match; không dùng số dòng checks làm tổng số post toàn tập.

#### D.4.4. Bảng interaction_changes

| Field | Kiểu ClickHouse | Ý nghĩa |
|---|---|---|
| source_record_uri | String | URI record tạo hoạt động. |
| operation | LowCardinality(String) | create. |
| interaction_type | LowCardinality(String) | like, repost, reply hoặc quote. |
| actor_did | String | Người tạo tương tác. |
| subject_uri | String | Bài nhận tương tác. |
| event_time | DateTime64(6, UTC) | Giờ tạo hoạt động nguồn. |
| subject_author_did | String | Tác giả bài đích. |
| subject_created_at | DateTime64(6, UTC) | Giờ tạo bài đích. |
| subject_text | String | Text gốc của bài đích từ metadata chuẩn. |
| subject_lang | LowCardinality(String) | Ngôn ngữ bài đích, có thể unknown sau khi đã lấy được metadata. |
| subject_hashtags | Array(String) | Hashtag đầy đủ trong metadata, lọc theo tracking bounds và event_time tương tác. |
| subject_topic_ids | Array(String) | Topic trong metadata chuẩn của bài đích. |

Ví dụ A like lúc 12:00 một bài của B tạo lúc 08:00 thì event_time là 12:00, subject_created_at là 08:00, actor_did là A, subject_author_did là B. Nếu like tự thân thì hai DID bằng nhau; dòng vẫn được ghi normalized, BR6 loại ở MV của riêng BR6.

#### D.4.5. Engine, khóa và thông tin truy vết

Ba bảng được định nghĩa tại [001_normalized_tables.sql](../clickhouse/migrations/001_normalized_tables.sql), đều dùng MergeTree và `non_replicated_deduplication_window=10000`.

| Bảng | ORDER BY |
|---|---|
| post_changes | `(record_uri,event_time)` |
| post_watchlist_checks | `(record_uri,event_time)` |
| interaction_changes | `(source_record_uri,interaction_type,event_time)` |

ORDER BY là khóa sắp xếp phục vụ lưu/đọc dữ liệu, không phải unique constraint theo URI. Các bảng normalized hiện không khai báo partition, TTL hoặc skip index phụ. Không lưu metadata Kafka/collector và giờ xử lý vào ba schema này; dữ liệu truy vết nằm ở Bronze và state nội bộ. Writer vẫn giữ tọa độ Kafka trong DataFrame/pending để đảm bảo chunk và nhận diện retry.

### D.5. Dữ liệu trạng thái và checkpoint

#### D.5.1. Metadata cache

Cache theo record_uri giữ object gồm record_uri, author_did, post_created_at, text_raw, text_match, lang, **hashtags đầy đủ** và topic_ids. `INSERT OR IGNORE` khiến phiên bản hợp lệ đầu tiên của URI trở thành metadata chuẩn cho các lần dùng sau, dù được biết từ Kafka hay L4.

Cache giúp cùng một bài có text/ngôn ngữ/topic nhất quán giữa các nhánh đã biết. Nó không phải cache có TTL tự làm mới; hiện chưa có cơ chế tự đổi metadata khi rule thay đổi. Tracking hashtag của từng hoạt động vẫn được áp dụng riêng, nên subject_hashtags ở hai tương tác cùng bài có thể khác nhau theo thời điểm hoạt động.

#### D.5.2. Schema SQLite

Vị trí logic là `enrichment/state.sqlite3`. Các trường payload/tracking lưu JSON trong cột TEXT; không có foreign key khai báo giữa các bảng.

| Bảng | Trường và khóa chính | Nội dung |
|---|---|---|
| binding | id INTEGER PRIMARY KEY với CHECK id=1; value TEXT NOT NULL | Fingerprint nguồn Kafka, đích ClickHouse và database cấu hình; version binding hiện tại là 1. |
| metadata | uri TEXT PRIMARY KEY; payload TEXT NOT NULL | Metadata chuẩn đầy đủ của bài. |
| staged_batches | id TEXT PRIMARY KEY | Dấu `run_id:batch_id` đã được stage. |
| pending | id TEXT PRIMARY KEY; subject_uri, payload, tracking TEXT NOT NULL; status TEXT NOT NULL mặc định pending; attempted_at REAL NOT NULL mặc định 0; queued_at REAL NOT NULL | Tương tác chờ xử lý và tracking bounds của batch nguồn. |
| outbox | id TEXT PRIMARY KEY; payload TEXT NOT NULL | Chunk chứa các cặp pending-id và normalized interaction. |
| control | key TEXT PRIMARY KEY; value REAL NOT NULL | retry_after và last_request dưới dạng thời gian epoch. |

Index `pending_subject(status,subject_uri)` phục vụ chọn URI theo trạng thái. SQLite không khai báo TTL. Metadata và staged batch hiện được giữ lại; acknowledge xóa các pending thuộc chunk và xóa chính chunk outbox trong cùng transaction.

Pending ID là fingerprint của batch key, Kafka topic/partition/offset và interaction_type. Hai quan hệ reply/quote từ cùng post vẫn có ID khác nhau. Cùng record được đưa qua một run khác không được coi tự động là pending cũ.

| Trạng thái logic | Dữ liệu còn được giữ |
|---|---|
| pending, chưa có metadata | Payload gốc, tracking, URI đích và lịch thử. |
| pending, đã có metadata | Vẫn trong pending; đủ điều kiện để chuẩn hóa thành output. |
| ready | Pending đã được gắn vào outbox bền, không được chọn lại như pending mới. |
| acknowledged | Pending tương ứng và outbox được xóa; metadata vẫn được giữ. |

`counts.pending_interactions` đếm tất cả hàng còn trong bảng pending, gồm cả ready đang nằm trong outbox. Các số đếm state không nên được diễn giải thành chỉ số nghiệp vụ ClickHouse.

#### D.5.3. Checkpoint run và snapshot

| Artifact | Nội dung thiết kế |
|---|---|
| latest-run.json | Con trỏ run gần nhất đã được prepare. |
| blueskypulse-source.json | Binding source/target/version và run_id của run. |
| Spark offsets/commits và metadata query | Tiến độ streaming do Spark quản lý; không tự ghi offset thay Spark. |
| Ba thư mục snapshot | Payload cấu hình đã dùng cho từng batch, mô tả tại D.3.4. |
| worker.lock | File dùng để giữ lock cho một vòng enrichment trên state. |

Checkpoint run và enrichment state có vòng đời khác nhau: nhiều run mới trên cùng source/target có thể dùng chung enrichment state. Tạo run Kafka mới không có nghĩa xóa pending/cache/outbox. Ngược lại, một source/target hoặc database cấu hình khác không được dùng state có binding không khớp.

### D.6. Rollup và query BR1–BR6

#### D.6.1. Mô hình aggregate state chung

Các bảng rollup dùng AggregatingMergeTree, partition ngày UTC `toYYYYMMDD(bucket_time)`, chưa có TTL hoặc skip index phụ. Mỗi bảng phút có bảng giờ cùng các chiều dữ liệu và kiểu state. Khóa ORDER BY phân biệt grain nghiệp vụ; không phải unique sự kiện.

| Phép tính | State phút | Gộp state lên giờ | Đọc kết quả |
|---|---|---|---|
| Tổng số phát sinh | sumState(UInt64) | sumMergeState | sumMerge |
| Distinct URI/DID | uniqExactState | uniqExactMergeState | uniqExactMerge |

Không cộng distinct của từng phút để tính distinct cả giờ/cửa sổ. Một URI hoạt động ở nhiều phút vẫn chỉ là một URI khi merge state trên cả cửa sổ. Các tỷ lệ được tính sau merge, không lấy trung bình của tỷ lệ từng bucket. Với Nullable(String), NULL không đóng góp vào tập distinct.

| Nhánh rollup | ORDER BY của cả phút và giờ |
|---|---|
| tag | `(tag,bucket_time)` |
| topic | `(topic_id,bucket_time)` |
| watchlist | `(watchlist_id,bucket_time)` |
| post_interaction | `(bucket_time,subject_uri,interaction_type)` |
| post_interaction_by_hashtag | `(bucket_time,hashtag,subject_uri,interaction_type)` |
| post_interaction_by_topic | `(bucket_time,topic_id,subject_uri,interaction_type)` |
| language | `(bucket_time,lang)` |
| language_topic | `(bucket_time,topic_id,lang)` |
| language_hashtag | `(bucket_time,lang,hashtag)` |
| author_topic | `(bucket_time,topic_id,author_did)` |

Mỗi bảng rollup giữ dedup window 10000 như normalized. Cơ chế retry và giới hạn nhất quán đã mô tả ở C.5, không thay đổi nghĩa của các phép sum/distinct.

#### D.6.2. BR1 — Bài mới theo hashtag và topic

| Nhánh | Nguồn → MV phút → bảng phút → MV giờ → bảng giờ |
|---|---|
| Hashtag | post_changes → mv_tag_minute → tag_minute → mv_tag_hour → tag_hour |
| Topic | post_changes → mv_topic_minute → topic_minute → mv_topic_hour → topic_hour |

Hai nhánh mở mảng hashtags hoặc topic_ids của post-create. Mỗi bài/nhãn đóng góp `post_count_state: AggregateFunction(sum,UInt64)` bằng 1. Hashtag Silver đã được lọc theo thời gian theo dõi, topic được phân loại từ nội dung đầy đủ trước bước lọc đó. Mảng rỗng không sinh dòng rollup nhưng không làm mất post normalized.

Ví dụ query số bài theo topic/giờ:

```sql
SELECT topic_id, bucket_time, sumMerge(post_count_state) AS new_post_count
FROM topic_hour
GROUP BY topic_id, bucket_time
ORDER BY bucket_time, topic_id;
```

Số đếm này là dữ liệu nền theo thời gian; không tự thể hiện tăng trưởng hoặc cảnh báo baseline. DDL: [002_tag_rollups.sql](../clickhouse/migrations/002_tag_rollups.sql), [003_topic_rollups.sql](../clickhouse/migrations/003_topic_rollups.sql).

#### D.6.3. BR2 — Mention mới của watchlist

Chuỗi nguồn: `post_watchlist_checks → mv_watchlist_minute → watchlist_minute → mv_watchlist_hour → watchlist_hour`. Hai bảng có watchlist_id, bucket_time và `mention_count_state: AggregateFunction(sum,UInt64)`.

MV mở matches, không mở matched_keywords. Post khớp ba keyword của cùng watchlist vẫn đóng góp một mention; khớp hai watchlist đóng góp một mention cho từng watchlist. Không dùng signed delta và không trừ khi bài bị xóa.

```sql
SELECT watchlist_id, bucket_time, sumMerge(mention_count_state) AS new_mentions
FROM watchlist_hour
GROUP BY watchlist_id, bucket_time
ORDER BY bucket_time, watchlist_id;
```

DDL: [004_watchlist_rollups.sql](../clickhouse/migrations/004_watchlist_rollups.sql). Rollup cung cấp mention phát sinh; không tự phát hoặc lưu cảnh báo.

#### D.6.4. BR3 — Xếp hạng bài theo tương tác

Ba cặp bảng được tạo từ interaction_changes:

| Phạm vi | MV nguồn | Bảng phút/giờ |
|---|---|---|
| Theo bài | mv_post_interaction_minute | post_interaction_minute/hour |
| Theo hashtag và bài | mv_post_interaction_by_hashtag_minute | post_interaction_by_hashtag_minute/hour |
| Theo topic và bài | mv_post_interaction_by_topic_minute | post_interaction_by_topic_minute/hour |

Mỗi bảng có subject_uri, interaction_type, bucket_time, `interaction_count_state: AggregateFunction(sum,UInt64)`; nhánh nhãn thêm hashtag hoặc topic_id. MV giờ tương ứng dùng tên mv_post_interaction_hour, mv_post_interaction_by_hashtag_hour và mv_post_interaction_by_topic_hour. Bốn loại tương tác nằm riêng trong khóa, không gộp mất loại khi merge.

Query Top bài tính likes/reposts/replies/quotes bằng sumMergeIf, score mặc định là tổng bốn số, hệ số bằng 1. Thứ tự là score giảm, subject_uri tăng khi đồng điểm. Query nhận date_from/date_to, top_n và nhãn của scope nếu có; bảng giờ dùng khi hai biên căn giờ. Self-engagement vẫn được tính.

Ví dụ bài P nhận like=2, repost=1, reply=1 và quote=0 trong cửa sổ thì score=4. Đây là tương tác phát sinh trong cửa sổ, không phải counter tích lũy API hoặc số tương tác trọn đời của bài.

DDL: [005_interaction_rollups.sql](../clickhouse/migrations/005_interaction_rollups.sql). Query: [theo bài](../clickhouse/queries/br3_top_posts.sql), [hashtag](../clickhouse/queries/br3_top_hashtag.sql), [topic](../clickhouse/queries/br3_top_topic.sql).

#### D.6.5. BR4 — Hoạt động theo ngôn ngữ và topic–ngôn ngữ

| Nhánh | Bảng phút/giờ | Nguồn |
|---|---|---|
| Toàn tập theo ngôn ngữ | language_minute/hour | Post-create và tương tác. |
| Topic–ngôn ngữ | language_topic_minute/hour | Hai nguồn tương tự, mở topic của post/bài đích. |
| Ngôn ngữ–hashtag | language_hashtag_minute/hour | URI post/bài đích theo ngôn ngữ và hashtag. |

Mỗi nhánh có hai MV nguồn và một MV giờ: mẫu tên `mv_language_posts_minute`, `mv_language_interactions_minute`, `mv_language_hour`; hai nhánh còn lại thêm `_topic` hoặc `_hashtag` sau language.

Schema language/topic-language gồm lang, bucket_time, topic_id nếu thuộc nhánh topic và năm state:

| State | Kiểu | Ý nghĩa |
|---|---|---|
| new_post_count_state | AggregateFunction(sum,UInt64) | Số post-create. |
| active_post_count_state | AggregateFunction(uniqExact,String) | URI bài được tạo mới hoặc nhận tương tác. |
| author_count_state | AggregateFunction(uniqExact,String) | DID tác giả các bài có hoạt động. |
| interaction_count_state | AggregateFunction(sum,UInt64) | Like/repost/reply/quote, gồm self. |
| responded_post_count_state | AggregateFunction(uniqExact,Nullable(String)) | URI nhận reply/quote; nhánh post và like/repost đóng góp NULL. |

Nhánh hashtag chỉ giữ lang, hashtag, bucket_time và active_post_count_state. Bài không có hashtag/topic vẫn thuộc nhánh ngôn ngữ toàn tập.

Post dùng lang/topic_ids của chính nó. Tương tác dùng subject_lang/subject_topic_ids và tác giả **bài đích**, không lấy ngôn ngữ hoặc tác giả của actor. Một quote tiếng Anh trỏ bài tiếng Việt tạo bài mới ở en, đồng thời tạo tương tác ở vi theo metadata đích.

Sau khi merge state trong cùng cửa sổ:

```text
avg_interaction_per_active_post = interaction_count / active_post_count
response_rate = posts_with_response / active_post_count
```

Mẫu số 0 trả null. Ví dụ bài P tạo lúc 09:00, nhận hai like và một reply lúc 10:00 thì cửa sổ 10:00–11:00 có new_post_count=0, active_post_count=1, interaction_count=3, posts_with_response=1. Bài được biết chỉ qua L4 không bị tính nhầm là một post-create.

Top hashtag là số bài có hoạt động distinct chứa hashtag trong một ngôn ngữ; hiện không có nguồn Top hashtag theo topic. Tỷ lệ unknown, nếu được tính tiếp, phải dùng cùng scope và các ngôn ngữ trước khi lọc hiển thị.

DDL: [006_language_rollups.sql](../clickhouse/migrations/006_language_rollups.sql). Query: [so sánh ngôn ngữ](../clickhouse/queries/br4_compare_languages.sql), [so sánh trong topic](../clickhouse/queries/br4_compare_topic_languages.sql), [Top hashtag](../clickhouse/queries/br4_top_hashtags.sql), [diễn biến giờ](../clickhouse/queries/br4_language_hourly.sql), [diễn biến giờ trong topic](../clickhouse/queries/br4_topic_language_hourly.sql).

#### D.6.6. BR5 — Dữ liệu hoạt động theo thời gian

BR5 không tạo bảng/MV riêng. Bốn query trả bucket_time, new_post_count và interaction_count từ các nguồn hiện có:

| Scope | Nguồn | Query |
|---|---|---|
| Toàn tập | language_hour, cộng các ngôn ngữ | [br5_activity_all.sql](../clickhouse/queries/br5_activity_all.sql) |
| Một ngôn ngữ | language_hour lọc lang | [br5_activity_language.sql](../clickhouse/queries/br5_activity_language.sql) |
| Một hashtag | tag_hour và post_interaction_by_hashtag_hour | [br5_activity_hashtag.sql](../clickhouse/queries/br5_activity_hashtag.sql) |
| Một topic | topic_hour và post_interaction_by_topic_hour | [br5_activity_topic.sql](../clickhouse/queries/br5_activity_topic.sql) |

Hai nhánh của query nhãn ghép bằng UNION ALL rồi cộng theo bucket. Nhờ đó giờ chỉ có bài mới hoặc chỉ có tương tác đều được giữ. Không dùng Top N BR3, active_post_count BR4 hoặc language_hashtag_hour để thay số phát sinh.

Tham số thời gian UTC dùng cửa sổ nửa mở căn giờ. Với múi giờ lệch 30/45 phút, cần đọc các bảng `_minute` tương ứng và gom tiếp theo giờ địa phương; không chia tỷ lệ số đếm của một giờ UTC. Giờ có DST được phân biệt bằng thời điểm UTC, dù nhãn giờ địa phương trùng nhau.

**Dữ liệu hiện có và phép tính tiếp theo là hai bước riêng.** SQL hiện trả số theo bucket; chưa tính heatmap hoặc xếp hạng khung giờ. Phép tính đó cần khoảng quan sát tối thiểu 7 ngày, danh sách giờ được quan sát đầy đủ, số lần covered_occurrences của từng weekday/hour và trung bình trên đúng các lần này. Giờ đầy đủ không có dòng mới được điền 0; giờ thiếu dữ liệu hoặc còn enrichment chưa đầy đủ là partial. Không có lần đầy đủ thì trung bình null, không phải 0. Runtime hiện không tự xác nhận độ phủ từ số dòng rollup.

#### D.6.7. BR6 — Tác giả theo bài mới và tương tác mới

Chuỗi post: `post_changes → mv_author_topic_posts_minute → author_topic_minute`. Chuỗi tương tác: `interaction_changes → mv_author_topic_interactions_minute → author_topic_minute`. Từ bảng phút, `mv_author_topic_hour` gộp lên author_topic_hour.

Hai bảng có topic_id, author_did, bucket_time và ba state:

| State | Kiểu | Ý nghĩa |
|---|---|---|
| new_post_count_state | AggregateFunction(sum,UInt64) | Số bài mới của tác giả trong topic. |
| interaction_count_state | AggregateFunction(sum,UInt64) | Số tương tác mới của người khác hướng tới bài của tác giả. |
| engager_count_state | AggregateFunction(uniqExact,Nullable(String)) | DID người tương tác; nhánh bài mới đóng góp NULL. |

Nhánh interaction lấy author_did từ subject_author_did, loại `actor_did = subject_author_did`. Đây là điều kiện riêng BR6; normalized và BR3/BR4 vẫn giữ self. Nhiều bài cùng tác giả được tổng hợp vào cùng tác giả/topic, còn một người tương tác nhiều lần trong cửa sổ chỉ đóng góp một distinct engager.

Ba query Top tác giả sắp lần lượt theo interaction_count, new_post_count hoặc distinct_engagers giảm dần; khi đồng điểm dùng author_did tăng. Query diễn biến giờ lọc một topic và một author_did. Các query không tự xác định mức tăng mạnh so với kỳ trước. Tác giả có thể có new_post_count=0 nhưng interaction_count>0 do bài cũ nhận tương tác; không lấy tỷ số hai số này để gọi là tương tác trung bình mỗi bài.

DDL: [007_author_topic_rollups.sql](../clickhouse/migrations/007_author_topic_rollups.sql). Query: [tương tác](../clickhouse/queries/br6_top_authors_by_interactions.sql), [bài mới](../clickhouse/queries/br6_top_authors_by_posts.sql), [người tương tác](../clickhouse/queries/br6_top_authors_by_engagers.sql), [diễn biến giờ](../clickhouse/queries/br6_author_hourly.sql).

## E. Thiết kế module

### E.1. Nhóm điều phối và chuẩn hóa

| Module / đối tượng | Tính năng | Đầu vào → đầu ra |
|---|---|---|
| `__main__.py` / main | Phân tích lựa chọn xử lý, tạo Settings/Spark, điều phối stream hoặc worker. | Lựa chọn xử lý → vòng đời query/worker. |
| `config.py` / Settings | Kiểu hóa cấu hình, resolve đường dẫn, kiểm tra vùng lưu không chồng lấn và tạo Kafka options. | Giá trị cấu hình → Settings hợp lệ. |
| `spark.py` / create_session | Tạo Spark session UTC và gắn Kafka connector đã được xác minh khi cần. | Settings → SparkSession. |
| `pipeline.py` / ProcessingRun, prepare_run | Tạo/khôi phục run và kiểm tra binding checkpoint. | Settings và lựa chọn resume/root → ProcessingRun. |
| `pipeline.py` / start_processing, process_batch | Điều phối foreachBatch theo thứ tự tại C.2. | Kafka DataFrame, batch_id, run → Bronze, normalized và pending. |
| `bronze.py` / to_bronze, archive_batch | Giữ raw/metadata và archive có dấu hoàn tất theo batch. | Kafka rows → Bronze DataFrame/Parquet. |
| `normalize.py` | Parse envelope, chuẩn hóa post, dùng metadata chuẩn, tạo checks. | Bronze, snapshot và canonical metadata → post/checks DataFrame. |
| `interactions.py` | Trích quan hệ, kiểm URI bài đích, tạo metadata chuẩn và candidate tương tác. | Event/record và topic rules → metadata hoặc interaction candidates. |

Pipeline là tập hàm điều phối, không có class service giả định. ProcessingRun là dataclass giữ run_id/checkpoint; Settings là cấu hình dùng chung, không lưu dữ liệu nghiệp vụ.

### E.2. Nhóm cấu hình nghiệp vụ

| Module / class | Tính năng | Dữ liệu và phụ thuộc |
|---|---|---|
| `hashtags.py` / HashtagStore | Đọc/cập nhật khoảng theo dõi, trả snapshot; lọc nhãn bằng event_time qua các hàm hỗ trợ. | PostgreSQL tracked_hashtag_intervals; HashtagSnapshot và tracking bounds. |
| `topics.py` / TopicStore, TopicRule, TopicSnapshot | Chuẩn hóa rule, đọc dictionary, compile keyword/hashtag và phân loại topic. | PostgreSQL topic_dictionary; topic_ids. |
| `watchlists.py` / WatchlistStore, WatchlistRule, WatchlistSnapshot | Đọc/compile watchlist, so khớp keyword và tạo matches. | PostgreSQL watchlist_dictionary; matches theo post. |
| `snapshots.py` / fingerprint, freeze_snapshot | Tính checksum và ghi/đọc JSON snapshot ổn định theo batch. | File snapshot; không tự đọc database hay quyết định quy tắc nghiệp vụ. |

Các hàm snapshot_for_batch, topic_snapshot_for_batch và watchlist_snapshot_for_batch tạo đường dẫn theo batch, gọi freeze_snapshot và kiểm version/schema trước khi trả đối tượng snapshot. Compile chỉ dùng rule enabled; sửa nội dung rule đang disabled không tự bật lại rule.

### E.3. Nhóm enrichment và lưu trữ

| Module / class | Tính năng | Đầu vào → đầu ra |
|---|---|---|
| `enrichment.py` / seed_post_metadata | Chuẩn hóa metadata bài trong Kafka theo thứ tự ổn định và ghi nhớ phiên bản đầu. | Events và topic rules → canonical metadata theo URI. |
| `enrichment.py` / stage_interactions | Đổi candidate DataFrame thành pending với UTC và tracking bounds nguồn. | Events, run/batch và bounds → SQLite pending/staged_batches. |
| `enrichment.py` / enrich_once, run_worker | Giữ lock, flush outbox, hydrate missing URI, tạo interaction đầy đủ và acknowledge. | Pending/cache/cấu hình → normalized interactions; pending chưa đủ dữ liệu được giữ. |
| `enrichment_state.py` / EnrichmentState | Binding, transaction SQLite, first-write metadata, scheduling, pending/outbox và ack. | Các thao tác state → dữ liệu bền tại D.5. |
| `appview.py` / AppViewClient | HTTPS getPosts, giới hạn URI/request, lưu raw L4 và đọc Retry-After. | URI → posts/retry_at và Bronze JSON. |
| `clickhouse.py` / ClickHouseClient | Kiểm tra cột đích, chiếu schema nghiệp vụ, tạo JSONEachRow và token insert. | DataFrame hoặc outbox rows → normalized tables. |
| `kafka_dependencies.py` | Đọc lockfile, kiểm version/hash và trạng thái xác minh connector trước khi dùng. | Lockfile/cache connector → danh sách JAR hợp lệ cho Spark. |

ClickHouseClient không trực tiếp tính rollup bằng Python; SQL MV thực hiện tổng hợp sau insert. AppViewClient không tạo dữ liệu tương tác nghiệp vụ; nó trả metadata thô cho enrichment. EnrichmentState không quyết định topic hoặc hashtag; nó lưu kết quả và trạng thái do các hàm nghiệp vụ cung cấp.

### E.4. Quan hệ module và class

**Luồng phụ thuộc của nhóm streaming:**

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph Interface["Điều phối"]
        Entry["__main__.py"]
        Pipeline["pipeline.py"]
    end
    subgraph Logic["Biến đổi và cấu hình"]
        Normalize["normalize.py / interactions.py"]
        Rules["hashtags.py / topics.py / watchlists.py"]
        Enrichment["enrichment.py"]
    end
    subgraph Core["Tích hợp và state"]
        Bronze["bronze.py"]
        Snapshots["snapshots.py"]
        State["EnrichmentState"]
        Client["ClickHouseClient"]
        Spark["spark.py / Settings"]
    end
    Entry --- Pipeline
    Entry --- Spark
    Pipeline --- Normalize
    Pipeline --- Rules
    Pipeline --- Enrichment
    Pipeline --- Bronze
    Pipeline --- Client
    Rules --- Snapshots
    Enrichment --- State
    classDef InterfaceLayer fill:#FBE7C1,stroke:#595959,color:#222222
    classDef InternalLayer fill:#D8F8F1,stroke:#595959,color:#222222
    class Entry,Pipeline InterfaceLayer
    class Normalize,Rules,Enrichment,Bronze,Snapshots,State,Client,Spark InternalLayer
    style Interface fill:#FBE7C1,stroke:#595959,color:#222222
    style Logic fill:#D8F8F1,stroke:#595959,color:#222222
    style Core fill:#D8F8F1,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

Các đường biểu diễn phụ thuộc giữa module, không phải thứ tự chạy. Các hàm tại C diễn giải thứ tự và điều kiện thực thi.

**Các class dùng trong enrichment:**

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
classDiagram
    direction TB
    namespace Configuration {
        class Settings
    }
    namespace Integration {
        class EnrichmentState {
            +remember(values)
            +stage(batch_key, rows, tracking)
            +waiting_uris(limit)
            +save_outbox(entries, chunk_size)
            +acknowledge(outbox_id, entries)
        }
        class AppViewClient {
            +get_posts(uris)
        }
        class ClickHouseClient {
            +execute(query)
            +insert_posts(posts, run_id, batch_id)
            +insert_watchlist_checks(checks, run_id, batch_id)
            +insert_interaction_rows(rows, token)
        }
        class TopicStore {
            +snapshot()
        }
    }
    EnrichmentState --> Settings : settings
    AppViewClient --> Settings : settings
    ClickHouseClient --> Settings : settings
    TopicStore --> Settings : settings
    style Settings fill:#FBE7C1,stroke:#595959,color:#222222
    style EnrichmentState fill:#D8F8F1,stroke:#595959,color:#222222
    style AppViewClient fill:#D8F8F1,stroke:#595959,color:#222222
    style ClickHouseClient fill:#D8F8F1,stroke:#595959,color:#222222
    style TopicStore fill:#D8F8F1,stroke:#595959,color:#222222
```

</div>

Configuration và Integration là nhóm trình bày trong sơ đồ, không khẳng định package Python mới. `enrich_once` là hàm điều phối dùng các đối tượng này; các class không sở hữu vòng đời của nhau. Quan hệ với Settings là tham chiếu cấu hình, vì vậy dùng association thay vì composition.

Nguồn đối chiếu triển khai: [module processing](../processing/src/bluesky_processing/), [schema normalized](../clickhouse/migrations/001_normalized_tables.sql), [migration rollup](../clickhouse/migrations/), [query phục vụ](../clickhouse/queries/) và [schema cấu hình](../backend/db/).
