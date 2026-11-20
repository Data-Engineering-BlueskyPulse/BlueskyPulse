# Tài Liệu Thiết Kế Hệ Thống BlueskyPulse Processing

**Phiên bản:** 2.1.0
**Ngày cập nhật:** 2026-11-16
**Tác giả:** Nhóm BlueskyPulse

Tài liệu mô tả kiến trúc, luồng xử lý, dữ liệu và module của processing theo triển khai hiện tại. Stream nguồn lưu raw Kafka vào Bronze và ghi post/watchlist vào ClickHouse. Enrichment dùng Hazelcast/RAM để publish interaction đủ metadata lên Kafka kết quả; Spark sink riêng ghi interaction vào ClickHouse. Các phần dưới trình bày thiết kế hệ thống, không bao gồm hướng dẫn triển khai hoặc quy trình phát triển.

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
  - [E.1. Điều phối và chuẩn hóa](#e1-điều-phối-và-chuẩn-hóa)
  - [E.2. Cấu hình nghiệp vụ](#e2-cấu-hình-nghiệp-vụ)
  - [E.3. Enrichment và tích hợp lưu trữ](#e3-enrichment-và-tích-hợp-lưu-trữ)
  - [E.4. Phụ thuộc module và các lớp chính](#e4-phụ-thuộc-module-và-các-lớp-chính)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 2.1.0 | 2026-11-16 | Nhóm BlueskyPulse | Khóa post/watchlist ưu tiên event_time; counter tùy chọn theo giờ collector và bàn giao review backend. |
| 2.0.1 | 2026-11-10 | Nhóm BlueskyPulse | Đối chiếu lại mã nguồn; khôi phục sơ đồ micro-batch, insert/MV và phụ thuộc module; làm rõ timer, cache và chính sách lỗi hai stream. |
| 2.0.0 | 2026-11-10 | Nhóm BlueskyPulse | Hazelcast LRU, buffer RAM và Kafka enrichment; hashtag theo danh sách hiện tại; bỏ SQLite và raw AppView. |
| 1.0.0 | 2026-11-03 | Nhóm BlueskyPulse | Thiết kế processing create-only, enrichment, trạng thái bền, normalized và rollup/query BR1–BR6 theo mã nguồn hiện tại. |

## A. Tổng quan

### A.1. Mục tiêu và tính năng

Processing chuyển các sự kiện create thành dữ liệu phân tích có cùng quy ước định danh, thời gian và nội dung. Một lượt thu thập có thể chứa post thường, post reply/quote, like và repost. Post tạo ra dữ liệu bài mới; tương tác tạo ra hoạt động hướng đến một bài đích. Hai loại dữ liệu được xử lý riêng rồi tổng hợp bằng materialized view trong ClickHouse.

Các tính năng chính:

- Đọc topic Kafka bằng Spark Structured Streaming và lưu raw trước khi xử lý nghiệp vụ.
- Chuẩn hóa bài đăng, lọc hashtag theo danh sách đang bật trong PostgreSQL, phân loại topic và tạo kết quả khớp watchlist.
- Tách like/repost/reply/quote; tái sử dụng metadata bài đã biết, bổ sung bài chưa biết qua AppView.
- Cache metadata bằng Hazelcast; gom cache miss trong RAM rồi publish interaction đã enrich lên Kafka để consumer riêng ghi ClickHouse.
- Ghi ba bảng normalized và cập nhật rollup phút/giờ phục vụ BR1–BR6.
- Giữ tiến độ Spark bằng checkpoint và giữ cấu hình của từng batch bằng snapshot, hỗ trợ tiếp tục và retry.

Thiết kế hiện tại chỉ tính hoạt động create đã quan sát. Không rút đóng góp khi có update/delete, không coi số liệu là trạng thái hiện hành đầy đủ của Bluesky. Checkpoint và token hỗ trợ khôi phục trong các điều kiện cụ thể tại C.5, không tạo transaction chung giữa Kafka, filesystem, Hazelcast và ClickHouse.

### A.2. Đầu vào và đầu ra

| Loại | Dữ liệu |
|---|---|
| Kafka | Envelope `schema_version=1`, chứa metadata ingestion và record Jetstream của các collection post/like/repost. |
| PostgreSQL | Danh sách hashtag đang bật, dictionary topic và watchlist. |
| AppView | Metadata bài đích từ `app.bsky.feed.getPosts` khi chưa có trong cache. |
| Bronze | Kafka raw Parquet kèm metadata tiếp nhận; không archive request/response AppView. |
| Normalized | `post_changes`, `post_watchlist_checks`, `interaction_changes` trong ClickHouse. |
| Rollup/query | Số bài, mention, tương tác, distinct và các query phân tích theo thời gian/nhãn/ngôn ngữ/tác giả. |
| Trạng thái bền | Hai Spark checkpoint độc lập và snapshot cấu hình; buffer RAM không bền, cache Hazelcast có eviction. |

Bronze là nơi lưu raw; Silver là dữ liệu normalized trong ClickHouse, không có Silver Parquet trong luồng chính. Luồng realtime chuẩn hóa DataFrame đang ở bộ nhớ, không đọc lại Bronze để tạo Silver.

## B. Kiến trúc hệ thống

### B.1. Các thành phần

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
---
config:
    theme: base
---
flowchart TB
    Collector["Collector"]
    subgraph Interface["Layer 1 - Stream"]
        Source["Spark stream nguồn"]
        Sink["Spark interaction sink"]
    end
    subgraph Business["Layer 2 - Xử lý"]
        Normalize["Post, topic và watchlist"]
        Enrich["EnrichmentBuffer và timer"]
        Writer["ClickHouseClient"]
    end
    subgraph Technology["Layer 4 - Hạ tầng"]
        Raw[("Kafka nguồn")]
        Output[("Kafka enriched interactions")]
        Hazelcast[("Hazelcast metadata LRU")]
        Postgres[("PostgreSQL cấu hình")]
        Bronze[("Bronze Parquet và checkpoint")]
        AppView["AppView getPosts"]
        CH[("ClickHouse normalized và rollup")]
    end
    Collector --- Raw
    Raw --- Source
    Source --- Normalize
    Source --- Enrich
    Source --- Bronze
    Source --- Postgres
    Normalize --- Hazelcast
    Normalize --- Writer
    Enrich --- Hazelcast
    Enrich --- AppView
    Enrich --- Output
    Output --- Sink
    Sink --- Writer
    Writer --- CH
    classDef Actor fill:#F3E8FF,stroke:#595959,color:#222222
    classDef InterfaceLayer fill:#FBE7C1,stroke:#595959,color:#222222
    classDef Internal fill:#D8F8F1,stroke:#595959,color:#222222
    classDef External fill:#DCEBFC,stroke:#595959,color:#222222
    class Collector Actor
    class Source,Sink InterfaceLayer
    class Normalize,Enrich,Writer Internal
    class Raw,Output,Hazelcast,Postgres,Bronze,AppView,CH External
    style Interface fill:#FBE7C1,stroke:#595959,color:#222222
    style Business fill:#D8F8F1,stroke:#595959,color:#222222
    style Technology fill:#DCEBFC,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

### B.2. Quan hệ giữa các thành phần

Hai Spark stream có checkpoint riêng. Stream nguồn lưu Bronze Kafka và ghi post/watchlist trực tiếp CH; interaction đủ metadata được publish sang Kafka kết quả. Consumer `stream-interactions` chỉ ghi `interaction_changes`; không gọi AppView, đọc lại cấu hình hoặc tạo post giả.

`EnrichmentRuntime` sống suốt lượt chạy nguồn trên Python driver, chứa Hazelcast client, Kafka producer và buffer có timer thread. Không có SQLite, pending/outbox bền hay worker polling riêng. Buffer không được chia sẻ giữa process; demo chạy một stream nguồn. Hazelcast demo một member, map mặc định áp dụng LRU/10.000 entry theo member, không phải giới hạn byte hoặc LRU chính xác toàn cluster.

## C. Thiết kế luồng xử lý

### C.1. Khởi tạo lượt xử lý và latest/resume

`stream` dùng nguồn Kafka raw, fresh mặc định bắt đầu latest. `stream-interactions` dùng topic enriched, fresh bắt đầu earliest để không bỏ kết quả đã publish trước khi sink chạy. Cả hai hỗ trợ `--checkpoint [PATH]` để resume offset đã lưu; `--available-now` đọc phần đang có rồi thoát. Sink mặc định tối đa 1.000 offset/trigger, nguồn vẫn 10.000. Đây là giới hạn đọc, không yêu cầu chờ đủ số dòng.

Một lượt xử lý được biểu diễn bằng `ProcessingRun(run_id, checkpoint)`. `run_id` là UUID dạng hex; thư mục checkpoint thực tế nằm dưới root của từng stream. `latest-run.json` chỉ đến run được chuẩn bị gần nhất, không xác nhận run đã xử lý thành công dữ liệu.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
---
config:
    theme: base
---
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
    Entry->>Pipeline: prepare_run(resume, root, interactions)
    Pipeline->>Files: Chọn root của stream, kiểm tra đường dẫn và latest-run
    alt Resume có latest-run đã lưu
        Files-->>Pipeline: run_id và manifest
        Pipeline->>Pipeline: Kiểm tra loại stream, nguồn, đích và version
    else Lượt mới hoặc chưa có latest-run
        Pipeline->>Files: Tạo run_id và manifest mới
    end
    Pipeline->>Files: Thay latest-run bằng file tạm
    Pipeline-->>Entry: ProcessingRun
    alt Stream nguồn
        Entry->>Spark: start_processing(checkpointLocation)
    else Interaction sink
        Entry->>Spark: start_interaction_sink(checkpointLocation)
    end
    Spark->>Files: Đọc tiến độ của checkpoint đã chọn
    alt Có tiến độ Spark của run
        Spark->>Kafka: Tiếp tục offset đã lưu
    else Chưa có tiến độ Spark
        alt Stream nguồn
            Spark->>Kafka: Raw topic, startingOffsets=latest
        else Interaction sink
            Spark->>Kafka: Enriched topic, startingOffsets=earliest
        end
    end
```

</div>

| Trạng thái lựa chọn | Kết quả |
|---|---|
| Không yêu cầu resume | Tạo run mới; nguồn bắt đầu latest, sink bắt đầu earliest. |
| Resume ở root mặc định | Đọc latest-run của stream tương ứng, kiểm tra manifest rồi dùng lại checkpoint. |
| Resume ở root riêng | Áp dụng cùng cơ chế tại root được chỉ định; không dùng thư mục run con làm root. |
| Resume nhưng chưa có latest-run | Tạo run mới, áp dụng startingOffsets của stream nếu chưa có tiến độ Spark. |
| Latest-run/manifest sai hoặc binding khác | Báo lỗi; không tự đổi sang run mới. |

Manifest pipeline version 6 ràng buộc loại stream, topic, Kafka bootstrap, đích CH, kích thước chunk, cache cluster/map và nguồn cấu hình. Hai root mặc định là `checkpoints/processing-live` và `checkpoints/interaction-sink`. Không có bước migrate dữ liệu cũ.

### C.2. Xử lý Kafka micro-batch

`pipeline.process_batch` dùng cùng batch trong bộ nhớ cho Bronze và nghiệp vụ; không đọc lại file Bronze trên luồng realtime. Các bước chạy theo thứ tự dưới đây; enrichment của nhóm miss có thể tiếp tục sau khi callback nguồn đã hoàn tất.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Stream nguồn
        participant Spark as Spark Query
        participant Pipeline as Pipeline trên driver
    end
    box rgb(218,244,239) Raw và cấu hình
        participant Files as Bronze và snapshot files
        participant DB as PostgreSQL
    end
    box rgb(192,229,232) Metadata và enrichment
        participant Cache as Hazelcast
        participant Buffer as EnrichmentBuffer
    end
    box rgb(218,244,239) Dữ liệu phục vụ
        participant Writer as ClickHouseClient
    end
    Spark->>Pipeline: foreachBatch(records, batch_id)
    Pipeline->>Pipeline: to_bronze và persist
    alt Batch rỗng
        Pipeline->>Pipeline: unpersist Bronze
        Pipeline-->>Spark: Callback hoàn tất
    else Có dữ liệu
        Pipeline->>Files: archive_batch theo run/batch, dùng lại nếu có _SUCCESS
        loop Hashtag, topic và watchlist
            Pipeline->>Files: Tìm snapshot của batch
            alt Snapshot đã tồn tại
                Files-->>Pipeline: Snapshot đã kiểm tra fingerprint
            else Chưa có snapshot
                Pipeline->>DB: Đọc cấu hình đang bật
                DB-->>Pipeline: Danh sách và rule
                Pipeline->>Files: Đóng băng snapshot cho batch
            end
        end
        Pipeline->>Pipeline: Parse envelope, compile topic rules
        Pipeline->>Pipeline: seed_post_metadata bằng Python trên driver
        Pipeline->>Cache: put_if_absent metadata đầy đủ
        Cache-->>Pipeline: Metadata chuẩn đang được giữ theo URI
        Pipeline->>Spark: to_post_changes và persist posts
        Spark-->>Pipeline: Post chuẩn hóa, hashtag đã lọc, topic_ids
        Pipeline->>Writer: insert_posts theo chunk
        Writer-->>Pipeline: Kết quả insert post
        Pipeline->>Spark: to_watchlist_checks từ posts
        Spark-->>Pipeline: Chỉ checks có matches
        Pipeline->>Writer: insert_watchlist_checks theo chunk
        Writer-->>Pipeline: Kết quả insert checks
        Pipeline->>Pipeline: unpersist posts
        Pipeline->>Spark: Tách quan hệ, event_time qua epoch microseconds
        Spark-->>Pipeline: Interaction candidates
        Pipeline->>Buffer: add với labels và topic rules của batch nguồn
        Buffer-->>Pipeline: Hit đã publish, miss còn chờ hoặc đã flush
        Pipeline->>Pipeline: Log kết quả và unpersist Bronze
        Pipeline-->>Spark: Callback hoàn tất, cho phép commit tiến độ
    end
```

</div>

1. Bronze giữ raw và metadata Kafka; `_SUCCESS` ngăn ghi nối thêm khi chạy lại cùng run/batch.
2. Ba snapshot được đọc/lưu riêng, không phải một transaction cấu hình chung. Chạy lại cùng batch dùng các snapshot đã đóng băng.
3. `seed_post_metadata()` chuẩn hóa và phân loại topic từ text/hashtag đầy đủ bằng Python trên driver. `put_if_absent` trả lại giá trị cũ nếu URI còn trong cache. Spark dùng metadata chuẩn này khi tạo post; chỉ cột hashtag đầu ra được lọc theo tập đang bật.
4. Post/checks được sắp theo tọa độ Kafka và chia tối đa `clickhouse_batch_rows` dòng/request, mặc định 1.000. Không chờ đủ 1.000; phần cuối gửi ngay.
5. Tách quan hệ bằng Spark rồi đưa về Python driver. Chuyển thời gian qua epoch microseconds giữ đúng UTC dù timezone hệ điều hành driver khác UTC.
6. Buffer nhận tham chiếu tới labels/rules của batch nguồn. Nhóm chờ qua batch sau vẫn dùng cấu hình đã nhận; không query lại PostgreSQL cho từng interaction.

Nếu insert post/checks hoặc bước nguồn khác ném lỗi, callback không hoàn tất thành công; Spark có thể chạy lại batch. Các `finally` vẫn unpersist DataFrame. Không có transaction chung cho hai insert hoặc cho ghi CH và publish Kafka.

### C.3. Enrichment tương tác

Cache hit không chờ list đủ 1.000. Cache miss gom `dict[subject_uri] = [(interaction, labels, topic_rules), ...]`; labels/rules là tham chiếu snapshot batch nguồn, không serialize/copy toàn bộ cho mỗi dòng.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Nguồn và lịch xử lý
        participant Source as Pipeline nguồn
        participant Timer as Timer thread
    end
    box rgb(218,244,239) Python driver
        participant Buffer as EnrichmentBuffer
        participant Publisher as InteractionPublisher
    end
    box rgb(192,229,232) Metadata
        participant Cache as Hazelcast
        participant API as AppView
    end
    box rgb(218,244,239) Kết quả
        participant Kafka as Kafka enriched topic
    end
    Source->>Buffer: add tương tác và snapshot cấu hình
    Buffer->>Cache: get_all các URI của lần add
    Cache-->>Buffer: Metadata đang có
    Buffer->>Buffer: Giữ lock, kiểm tra nhóm cũ đã đến hạn
    alt Cache hit
        Buffer->>Publisher: Enrich và lọc hashtag theo labels nguồn
        Publisher->>Kafka: send một interaction / message
    else Cache miss
        Buffer->>Buffer: Append dict theo URI, tăng tổng số interaction
        opt Phần tử đầu của nhóm
            Buffer->>Buffer: Ghi started_at, bắt đầu tính thời gian chờ
        end
    end
    alt Đạt 25 URI hoặc 1000 interaction
        Buffer->>Buffer: Flush ngay trong lần add
    else Đến ngưỡng thời gian, mặc định 60 giây
        Timer->>Buffer: flush_due dù Kafka không có batch mới
    end
    opt Có nhóm miss cần flush
        Buffer->>Buffer: Giữ lock suốt quá trình flush
        Buffer->>Cache: Tra lại URI của nhóm
        Cache-->>Buffer: Metadata được bổ sung trong thời gian chờ
        opt Còn URI thiếu
            Buffer->>API: getPosts tối đa 25 URI, giữ khoảng cách request
            API-->>Buffer: Các post truy xuất được hoặc lỗi
            Buffer->>Buffer: Validate, chuẩn hóa Python, phân loại topic
            Buffer->>Cache: put_if_absent metadata hợp lệ và đầy đủ
            Cache-->>Buffer: Metadata chuẩn theo URI
        end
        loop Từng interaction đang chờ
            alt Có metadata hợp lệ
                Buffer->>Publisher: Enrich và lọc hashtag theo snapshot nguồn
                Publisher->>Kafka: send một interaction / message
            else Không lấy được metadata
                Buffer->>Buffer: Đếm và log interaction bị bỏ
            end
        end
        Buffer->>Publisher: flush, chờ delivery native
        Buffer->>Buffer: finally clear dict/count và reset started_at
        Buffer->>Buffer: Nhả lock, cho phép thêm vào nhóm tiếp theo
    end
```

</div>

`add()` cũng gọi `publisher.flush()` trước khi trả về, nên cache hit được enqueue ngay và chờ kết quả delivery của thư viện trong lần add đó. Các ngưỡng mặc định là **25 URI khác nhau OR tổng 1.000 interaction OR 60 giây**. Timer tính từ interaction đầu nhóm, không reset do arrival mới; thread kiểm tra mỗi giây và `add()` cũng kiểm tra deadline trước khi thêm dòng tiếp theo. 60 giây là ngưỡng bắt đầu flush mặc định; thời gian chờ lock, khoảng cách request, HTTP và delivery có thể làm thời gian hoàn tất dài hơn. Cấu hình cho phép tăng ngưỡng thời gian.

Một `RLock` bảo vệ add/flush. Sau khi xử lý nhóm, `finally` luôn clear dict, count và timer trước khi nhả lock, kể cả khi lỗi hydrate/publish. Không thêm vào nhóm đang gọi API hoặc publish. `last_request` dùng giữ khoảng cách giữa request AppView, không reset theo timer nhóm.

Topic bài đích dùng metadata cache; khi phải lấy mới qua AppView, dùng rule của interaction đầu tiên của URI trong nhóm. AppView không ghi response vào Bronze. Bài thiếu/sai URI, author, text, createdAt không được cache; interaction không lấy được metadata bị log/bỏ. Không retry API lỗi. Post L4 không vào `post_changes` và không chạy watchlist. Metadata cache giữ hashtag gốc; chỉ payload interaction đầu ra lọc theo tập PostgreSQL. Không dùng counter API để tính activity.

### C.4. Ghi dữ liệu và cập nhật rollup

| Nhánh | Điểm gọi | Đích và cách gom |
|---|---|---|
| Post nguồn | `pipeline.process_batch` → `ClickHouseClient.insert_posts` | `post_changes`, sắp tọa độ Kafka và chia chunk tối đa 1.000 dòng mặc định. |
| Watchlist nguồn | `pipeline.process_batch` → `insert_watchlist_checks` | `post_watchlist_checks`, chỉ kết quả khớp; chia chunk độc lập với post. |
| Interaction cache hit hoặc sau getPosts | `EnrichmentBuffer` → `InteractionPublisher` | Một message/interaction lên Kafka kết quả; không chờ đủ 1.000 ở nhánh hit. |
| Interaction sink | `interaction_sink.insert_interaction_batch` → `insert_interaction_rows` | `interaction_changes`, Spark đọc mặc định tối đa 1.000 offset/trigger, writer chia chunk tối đa 1.000. |

Topic mặc định `bsky.enriched.interactions`, key là `subject_uri`. Value là JSON `{"schema_version":1,"interaction":{...}}` với các cột nghiệp vụ interaction tại D.4.4. Mỗi message chứa một interaction, không đóng 1.000 interaction thành một Kafka message.

Producer `kafka-python` dùng retry native. JSON `PROCESSING_KAFKA_PRODUCER_CONFIG` được truyền thẳng cho thư viện; ví dụ `{"retries":5,"delivery_timeout_ms":120000,"retry_backoff_ms":200}`. `{}` dùng mặc định thư viện. Delivery callback log thất bại cuối cùng; không có retry loop/backoff hardcode trong ứng dụng.

Sink sắp theo topic/partition/offset, chia chunk trên message đã đọc rồi decode, kiểm tra schema/version và UTC timestamp. Message malformed bị log/bỏ, nên số dòng hợp lệ trong request có thể nhỏ hơn kích thước chunk. Không có bước đọc PostgreSQL, Hazelcast hoặc AppView trong sink. Sink kiểm tra bảng CH trước khi bắt đầu; lỗi kiểm tra đích làm startup thất bại. Khi đang xử lý batch, lỗi insert dạng `RuntimeError` được log/bỏ để callback tiếp tục.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
sequenceDiagram
    box rgb(192,229,232) Ghi normalized
        participant Writer as ClickHouseClient
    end
    box rgb(218,244,239) ClickHouse nguồn
        participant Normalized as Bảng normalized
        participant MinuteMV as MV phút của từng BR
    end
    box rgb(192,229,232) ClickHouse rollup
        participant Minute as Bảng phút
        participant HourMV as MV giờ
        participant Hour as Bảng giờ
    end
    Writer->>Normalized: HTTP INSERT JSONEachRow, token run/batch/chunk
    Normalized->>MinuteMV: Block mới của bảng nguồn
    MinuteMV->>MinuteMV: Lọc create, mở nhãn và gom event_time UTC
    MinuteMV->>Minute: sumState, uniqExactState theo BR
    Minute->>HourMV: Block state phút mới
    HourMV->>Hour: sumMergeState, uniqExactMergeState
    Normalized-->>Writer: HTTP thành công hoặc lỗi
```

</div>

Sơ đồ mô tả chuỗi chung; mỗi BR có nhiều nhánh/MV chạy từ post, checks hoặc interaction như D.6. Query đọc state bằng `sumMerge`/`uniqExactMerge`, không cộng distinct từng phút. Writer gửi synchronous HTTP; lỗi có thể xảy ra sau khi một phần dữ liệu/MV đã được ghi, không có transaction chung cho toàn chuỗi.

Token ổn định theo run/batch/chunk và thứ tự tọa độ Kafka hỗ trợ chạy lại cùng request trong cửa sổ dedup. Replay interaction từ raw tạo offset mới ở topic kết quả hoặc tạo run mới có thể dùng token khác và tăng số đếm. Không cam kết dedup nghiệp vụ cross-run.

### C.5. Các nhánh lỗi, retry và khôi phục

| Trường hợp | Hành vi demo |
|---|---|
| AppView 429/HTTP/network/response sai hoặc thiếu bài | Không retry; bỏ interaction phụ thuộc URI không đủ metadata, vẫn publish phần hợp lệ. |
| Kafka publish lỗi | Cho thư viện retry native theo cấu hình; sau thất bại cuối cùng log và bỏ. Buffer được clear/reset. |
| CH insert interaction lỗi | urllib không hỗ trợ retry native; log/bỏ chunk, callback hoàn tất để checkpoint tiến tiếp. Không retry ứng dụng. |
| Post/watchlist insert lỗi | Giữ hành vi nguồn hiện tại: callback lỗi và Spark có thể chạy lại batch. |
| Process sập | Mất buffer miss và message chưa được broker xác nhận; resume không tự lấy lại batch raw đã commit. |
| Replay raw batch | Có thể publish interaction lại; không còn staged_batches chống stage trùng. |
| Dừng bình thường | Dừng timer, flush phần miss còn lại, đóng producer/client. |

Không bảo đảm exactly-once. Token và cửa sổ dedup 10.000 block hỗ trợ các lần ghi cùng chunk còn trong cửa sổ, không khử trùng nghiệp vụ cross-run. Chưa làm DLQ, outbox, phục hồi buffer hoặc backfill.

## D. Thiết kế dữ liệu và xử lý nghiệp vụ

### D.1. Quy ước dữ liệu chung

| Khái niệm | Quy tắc |
|---|---|
| Phạm vi sự kiện | Chỉ xử lý create từ input đã được lọc theo contract. Không xử lý update/delete hoặc signed delta. |
| URI nguồn | `at://{did}/{collection}/{rkey}`; URI record tương tác khác URI bài nhận tương tác. |
| `event_time` | Lấy từ `message.payload.record.createdAt` của hoạt động nguồn. Với reply/quote là giờ tạo post chứa quan hệ đó. |
| Giờ tạo bài đích | `subject_created_at`, lấy từ metadata bài đích; không thay thế event_time tương tác. |
| Giờ truy vết | Giờ nguồn, ingestion và Kafka timestamp không dùng thay event_time nghiệp vụ. Runtime không lưu field fetched_at của AppView. |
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

Response AppView không được archive trong thiết kế demo mới. Bronze chỉ giữ Kafka nguồn.

Counter như `likeCount`/`repostCount` trong L4 không được dùng để cộng vào số tương tác thu thập. Nguồn số tương tác là các activity create đã đi qua pipeline.

### D.3. Dữ liệu cấu hình và snapshot

#### D.3.1. Hashtag theo dõi

Schema PostgreSQL: [001_tracked_hashtags.sql](../backend/db/001_tracked_hashtags.sql).

| Field | Kiểu | Ý nghĩa |
|---|---|---|
| hashtag | text primary key | Nhãn đã chuẩn hóa; không rỗng hoặc bắt đầu bằng #. |
| enabled | boolean, mặc định true | Có tham gia tập hashtag được giữ trong output batch mới hay không. |

CLI track/untrack thực hiện upsert enabled, không tạo lịch sử interval. Snapshot chỉ lấy nhãn enabled và captured_at, lưu version 2 trong checkpoint. Bộ lọc là giao tập hợp, không phụ thuộc thời gian tạo sự kiện. Không khớp thì hashtags rỗng nhưng vẫn giữ post/interaction. Topic luôn khớp từ hashtag gốc. Chưa có TTL cho cấu hình; không cần index ngoài khóa chính.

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

Topic được xét trước khi lọc hashtag theo dõi. Một nhãn không được theo dõi vẫn có thể làm bài khớp topic. Topic và danh sách hashtag đều dùng cấu hình snapshot batch, không lịch sử interval. Metadata cache giữ topic trong thời gian entry còn tồn tại; sau eviction có thể phân loại lại.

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
| hashtags Silver | Lấy giao tập đầy đủ với nhãn enabled trong snapshot batch nguồn. |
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
| hashtags | Array(String) | Hashtag đang bật trong snapshot batch nguồn. |
| topic_ids | Array(String) | Topic đã phân loại. |
| ingest_time | DateTime64(6, UTC) | Giờ collector ghi trong envelope Kafka (`ingest.ingest_time`), UTC microsecond; không thay `event_time`. |

Với ví dụ D.2, giả sử chỉ spark đang bật trong snapshot batch, topic tech khớp keyword spark và topic full khớp hashtag other, kết quả minh họa là:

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
| ingest_time | DateTime64(6, UTC) | Cùng giá trị collector như dòng `post_changes` tương ứng. |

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
| subject_hashtags | Array(String) | Hashtag đầy đủ trong metadata, lọc theo tập nhãn enabled của snapshot batch nguồn. |
| subject_topic_ids | Array(String) | Topic trong metadata chuẩn của bài đích. |
| ingest_time | DateTime64(6, UTC) | Giờ collector trên activity nguồn; giữ qua enrichment và Kafka enriched. |

Ví dụ A like lúc 12:00 một bài của B tạo lúc 08:00 thì event_time là 12:00, subject_created_at là 08:00, actor_did là A, subject_author_did là B. Nếu like tự thân thì hai DID bằng nhau; dòng vẫn được ghi normalized, BR6 loại ở MV của riêng BR6.

#### D.4.5. Engine, khóa và thông tin truy vết

Ba bảng được định nghĩa tại [001_normalized_tables.sql](../clickhouse/migrations/001_normalized_tables.sql), đều dùng MergeTree và `non_replicated_deduplication_window=10000`.

| Bảng | ORDER BY |
|---|---|
| post_changes | `(event_time,record_uri)` |
| post_watchlist_checks | `(event_time,record_uri)` |
| interaction_changes | `(event_time,subject_uri,interaction_type)` |

ORDER BY là khóa sắp xếp phục vụ lưu/đọc dữ liệu, không phải unique constraint theo URI. Các bảng normalized hiện không khai báo partition, TTL hoặc skip index phụ. Metadata Kafka đầy đủ (offset, topic, …) và giờ xử lý micro-batch không lưu trong ClickHouse; chỉ `ingest_time` collector được persist trong ba bảng normalized. Bronze và state nội bộ giữ phần truy vết còn lại. Writer giữ tọa độ Kafka trong DataFrame nguồn hoặc DataFrame sink để ổn định thứ tự chunk; không có pending SQLite.

#### D.4.6. Counter ingestion tùy chọn (MV + ingest_time)

[Migrations 008](../clickhouse/migrations/008_check_counters.sql) và [009](../clickhouse/migrations/009_check_counter_views.sql) tạo ba bảng `*_check_counter` và ba materialized view projection 1–1 từ normalized. MV không WHERE, không POPULATE. Writer **chỉ** insert normalized (luôn kèm `ingest_time`); khi MV đang **attached**, ClickHouse sao chép dòng sang counter đồng bộ trên đường insert.

| Bảng audit | Field | ORDER BY |
|---|---|---|
| post_changes_check_counter | record_uri, operation, ingest_time | (ingest_time, record_uri) |
| interaction_changes_check_counter | source_record_uri, operation, interaction_type, ingest_time | (source_record_uri, interaction_type, ingest_time) |
| post_watchlist_checks_check_counter | record_uri, ingest_time | (ingest_time, record_uri) |

`PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED` (mặc định false) chỉ chọn attached/detached khi **tạo mới** ba MV lần đầu trong `init-clickhouse` / `migrate-clickhouse`. Runtime đổi bằng `python -m bluesky_processing check-counters --enable|--disable` (ATTACH / DETACH PERMANENTLY SYNC), không restart Spark. Tắt giữ dữ liệu counter; bật lại không backfill cửa sổ đã tắt. Lỗi insert normalized vẫn theo chính sách sink hiện tại; MV không tạo transaction chung với bảng gốc.

Đối soát theo cửa sổ ingestion UTC: [check_ingest_counts.sql](../clickhouse/queries/check_ingest_counts.sql), [check_ingest_vs_normalized.sql](../clickhouse/queries/check_ingest_vs_normalized.sql). Service `bluesky-counter` và bảng `counter_counts` (bucket theo `createdAt`) là luồng độc lập so raw Kafka với processing theo `event_time`, không thay MV audit. Chi tiết vận hành tại [ClickHouse/K](../clickhouse/README.md#k-counter-đối-soát-theo-giờ-thu-thập) và [review backend](processing_backend_review_vi.md).

### D.5. Dữ liệu trạng thái và checkpoint

#### D.5.1. Metadata cache

Hazelcast key URI, value JSON gồm record_uri, author_did, post_created_at, text_raw, text_match, lang, hashtags đầy đủ và topic_ids. `put_if_absent` giữ metadata đầu tiên trong thời gian entry tồn tại. Sau LRU eviction, bài có thể được lấy/phân loại lại bằng rule mới. Cache không được coi là lịch sử metadata chuẩn vĩnh viễn. Không cấu hình TTL; map demo giới hạn 10.000 entry/member bằng LRU lấy mẫu theo partition. Giới hạn entry không phải giới hạn RAM theo byte.

#### D.5.2. Buffer RAM và Kafka

Buffer chỉ chứa interaction cache miss, count và deadline của nhóm. Tập nhãn/rule dùng tham chiếu batch; không có SQL cho từng interaction. Có tối đa 25 URI hoặc 1.000 interaction trước khi flush theo cấu hình mặc định. Cache hit publish trực tiếp, producer có bộ đệm/retry native riêng. Trong lúc flush, thao tác thêm phải chờ; khi xong/lỗi nhóm được clear và timer reset.

Không còn enrichment/state.sqlite3, pending/outbox/staged_batches hay binding SQLite. Kafka kết quả giữ interaction theo retention broker, hai checkpoint Spark lưu offset độc lập. Filesystem Bronze giữ raw Kafka; không tự replay Bronze để phục hồi mất buffer.

#### D.5.3. Snapshot cấu hình

Hashtag/topic/watchlist vẫn đọc PostgreSQL theo batch và freeze trong checkpoint. Batch retry dùng snapshot cũ; batch mới đọc cấu hình mới. Cấu hình hashtag là tập đang bật, không interval; interaction chờ getPosts giữ labels/rules của batch đã nhận nó. Consumer CH không query PostgreSQL vì payload đã hoàn chỉnh.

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

### E.1. Điều phối và chuẩn hóa

| Module / thành phần | Trách nhiệm và ranh giới |
|---|---|
| `__main__.py` | CLI, tạo Spark và run; chọn `stream` hoặc `stream-interactions`; dừng query trước khi đóng runtime nguồn và Spark. |
| `config.py` — `Settings` | Đọc `.env` root và kiểm tra path/giới hạn; tạo Kafka options riêng cho raw và enriched. Không kết nối dịch vụ khi chỉ đọc config. |
| `spark.py`, `kafka_dependencies.py` | Spark session UTC và Kafka connector đã khóa hash; không tự resolve phiên bản mới khi stream chạy. |
| `pipeline.py` — `ProcessingRun`, `prepare_run` | UUID, manifest version 6, latest/resume và checkpoint root riêng cho mỗi stream. |
| `pipeline.py` — `process_batch`, `start_processing` | Bronze → snapshot → seed cache → post/checks CH → interaction buffer; runtime tồn tại xuyên các batch nguồn. |
| `bronze.py` | Raw bytes và metadata Kafka, partition ngày UTC, `_SUCCESS` theo run/batch. |
| `normalize.py` | Parse envelope; chuẩn hóa nội dung, `to_post_changes`, `to_watchlist_checks` bằng Spark/UDF. |
| `interactions.py` | Chuẩn hóa metadata bằng Python; nhận diện like/repost/reply/quote và kiểm tra timestamp/URI bài đích. |

### E.2. Cấu hình nghiệp vụ

| Module / lớp | Trách nhiệm |
|---|---|
| `hashtags.py` — `HashtagStore`, `HashtagSnapshot` | Đọc danh sách enabled từ PostgreSQL; snapshot version 2, tạo `frozenset` labels và lọc phép giao, không interval. |
| `topics.py` — `TopicStore`, `TopicSnapshot`, `TopicRule` | Quản lý dictionary, compile rule từ/cụm từ và hashtag, match topic từ nội dung đầy đủ. |
| `watchlists.py` — `WatchlistStore`, `WatchlistSnapshot`, `WatchlistRule` | Quản lý watchlist, compile keyword và tạo matches cho post nguồn. |
| `snapshots.py` | Ghi/đọc snapshot theo batch, fingerprint, file tạm/fsync/rename; dùng lại khi replay cùng batch. |

Ba Store đọc PostgreSQL ở batch nguồn; interaction đang chờ giữ labels/topic rules trong RAM. Sink Kafka kết quả không query các Store. Hazelcast không thay thế PostgreSQL cấu hình hoặc file snapshot.

### E.3. Enrichment và tích hợp lưu trữ

| Module / lớp | Trách nhiệm và hành vi lỗi |
|---|---|
| `enrichment.py` — `seed_post_metadata` | Chuẩn hóa post Kafka trên driver, dùng `MetadataCache.remember` để giữ metadata đầu tiên còn trong cache. |
| `enrichment.py` — `EnrichmentRuntime` | Sở hữu cache, publisher và buffer; khởi động timer, đóng resource khi dừng hoặc start stream lỗi. |
| `enrichment.py` — `EnrichmentBuffer` | RAM dict, count/timer/RLock, cache hit publish ngay; cache miss flush theo ba ngưỡng, luôn clear/reset nhóm sau xử lý. |
| `metadata_cache.py` — `MetadataCache` | Hazelcast map blocking; `get_all` theo nhóm URI; value JSON, `put_if_absent`, shutdown client. LRU do server cấu hình. |
| `appview.py` — `AppViewClient` | HTTP getPosts 1–25 URI, kiểm tra response; không archive, không retry API lỗi. |
| `interaction_publisher.py` — `InteractionPublisher` | Message version 1, key URI, delivery callback và retry native của kafka-python; không outbox. |
| `interaction_sink.py` | `decode_interaction`, `insert_interaction_batch`, `start_interaction_sink`: consume/validate/chunk; log/bỏ malformed hoặc CH insert lỗi. Đây là các hàm, không phải lớp consumer. |
| `clickhouse.py` — `ClickHouseClient` | Business projection, JSONEachRow, HTTP synchronous và token; không native retry. Source post/checks truyền lỗi ra callback. |

### E.4. Phụ thuộc module và các lớp chính

Sơ đồ phụ thuộc giữ các module ở đúng vai trò. Đường nối biểu diễn dependency; thứ tự thực thi được thể hiện trong các sequence C.1–C.4.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph InterfaceLayer["Điểm vào và stream"]
        Entry["__main__.py"]
        Pipeline["pipeline.py<br/>Stream nguồn và prepare_run"]
        Sink["interaction_sink.py<br/>Stream kết quả"]
    end
    subgraph BusinessLayer["Chuẩn hóa và cấu hình nghiệp vụ"]
        Normalize["normalize.py và interactions.py"]
        Enrich["enrichment.py<br/>Runtime và Buffer"]
        Dictionaries["hashtags.py, topics.py, watchlists.py"]
        Snapshots["snapshots.py"]
    end
    subgraph IntegrationLayer["Tích hợp và cấu hình runtime"]
        RuntimeConfig["config.py, spark.py<br/>kafka_dependencies.py"]
        Bronze["bronze.py"]
        Cache["metadata_cache.py"]
        API["appview.py"]
        Publisher["interaction_publisher.py"]
        Writer["clickhouse.py"]
    end
    subgraph ExternalLayer["Hạ tầng bên ngoài"]
        Files["Bronze và checkpoint files"]
        PG["PostgreSQL"]
        Hazelcast["Hazelcast"]
        AppView["Bluesky AppView"]
        Kafka["Kafka raw và enriched"]
        CH["ClickHouse"]
    end
    Entry --- Pipeline
    Entry --- Sink
    Entry --- RuntimeConfig
    Pipeline --- Normalize
    Pipeline --- Enrich
    Pipeline --- Dictionaries
    Pipeline --- Bronze
    Pipeline --- Writer
    Pipeline --- Files
    Pipeline --- Kafka
    Sink --- Normalize
    Sink --- Kafka
    Sink --- Writer
    Dictionaries --- Snapshots
    Dictionaries --- PG
    Snapshots --- Files
    Bronze --- Files
    Enrich --- Normalize
    Enrich --- Cache
    Enrich --- API
    Enrich --- Publisher
    Cache --- Hazelcast
    API --- AppView
    Publisher --- Kafka
    Writer --- CH
    classDef Interface fill:#FBE7C1,stroke:#595959,color:#222222
    classDef Internal fill:#D8F8F1,stroke:#595959,color:#222222
    classDef External fill:#DCEBFC,stroke:#595959,color:#222222
    class Entry,Pipeline,Sink Interface
    class Normalize,Enrich,Dictionaries,Snapshots,RuntimeConfig,Bronze,Cache,API,Publisher,Writer Internal
    class Files,PG,Hazelcast,AppView,Kafka,CH External
    style InterfaceLayer fill:#FBE7C1,stroke:#595959,color:#222222
    style BusinessLayer fill:#D8F8F1,stroke:#595959,color:#222222
    style IntegrationLayer fill:#D8F8F1,stroke:#595959,color:#222222
    style ExternalLayer fill:#DCEBFC,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

Các lớp chính dưới đây tồn tại trong code; các hàm pipeline/sink không được biến thành lớp giả. `EnrichmentRuntime` sở hữu vòng đời ba thành phần; buffer nhận dependency cache/publisher và tạo `AppViewClient` mặc định.

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
classDiagram
    direction TB
    class Settings {
        +kafka_options(interactions)
    }
    class ProcessingRun {
        +Path checkpoint
        +str run_id
    }
    class HashtagStore {
        +snapshot() HashtagSnapshot
    }
    class TopicStore {
        +snapshot() TopicSnapshot
    }
    class WatchlistStore {
        +snapshot() WatchlistSnapshot
    }
    class HashtagSnapshot {
        +labels() frozenset
    }
    class TopicSnapshot {
        +compile() list
    }
    class WatchlistSnapshot {
        +compile() list
    }
    class EnrichmentRuntime {
        +close()
    }
    class EnrichmentBuffer {
        +dict pending_by_uri
        +int pending_count
        +started_at
        +start()
        +add(rows, labels, topic_rules)
        +flush_due()
        +flush()
        +close()
    }
    class MetadataCache {
        +lookup(uris) dict
        +remember(values) dict
        +close()
    }
    class InteractionPublisher {
        +publish(row) bool
        +flush()
        +close()
    }
    class AppViewClient {
        +get_posts(uris) list
    }
    class ClickHouseClient {
        +check_target()
        +check_interaction_target()
        +insert_posts(posts, run_id, batch_id)
        +insert_watchlist_checks(checks, run_id, batch_id)
        +insert_interaction_rows(rows, token)
    }
    EnrichmentRuntime "1" *-- "1" EnrichmentBuffer : buffer
    EnrichmentRuntime "1" *-- "1" MetadataCache : cache
    EnrichmentRuntime "1" *-- "1" InteractionPublisher : publisher
    EnrichmentBuffer --> MetadataCache : cache
    EnrichmentBuffer --> InteractionPublisher : publisher
    EnrichmentBuffer --> AppViewClient : appview
    EnrichmentBuffer --> Settings : settings
    HashtagStore --> Settings : settings
    TopicStore --> Settings : settings
    WatchlistStore --> Settings : settings
    ClickHouseClient --> Settings : settings
    AppViewClient --> Settings : settings
    HashtagStore ..> HashtagSnapshot : returns
    TopicStore ..> TopicSnapshot : returns
    WatchlistStore ..> WatchlistSnapshot : returns
    style Settings fill:#D8F8F1,stroke:#595959,color:#222222
    style ProcessingRun fill:#FBE7C1,stroke:#595959,color:#222222
    style HashtagStore fill:#D8F8F1,stroke:#595959,color:#222222
    style TopicStore fill:#D8F8F1,stroke:#595959,color:#222222
    style WatchlistStore fill:#D8F8F1,stroke:#595959,color:#222222
    style HashtagSnapshot fill:#FBE7C1,stroke:#595959,color:#222222
    style TopicSnapshot fill:#FBE7C1,stroke:#595959,color:#222222
    style WatchlistSnapshot fill:#FBE7C1,stroke:#595959,color:#222222
    style EnrichmentRuntime fill:#D8F8F1,stroke:#595959,color:#222222
    style EnrichmentBuffer fill:#D8F8F1,stroke:#595959,color:#222222
    style MetadataCache fill:#D8F8F1,stroke:#595959,color:#222222
    style InteractionPublisher fill:#FBE7C1,stroke:#595959,color:#222222
    style AppViewClient fill:#D8F8F1,stroke:#595959,color:#222222
    style ClickHouseClient fill:#D8F8F1,stroke:#595959,color:#222222
```

</div>

Nguồn triển khai: [processing](../processing/src/bluesky_processing/), [schema cấu hình](../backend/db/), [DDL/query CH](../clickhouse/). UI và tính năng phục hồi nâng cao được bàn giao sau. Chưa benchmark RAM/throughput. Các sơ đồ được đối chiếu nội dung với code; chưa preview/export bằng giao diện VS Code trong lần rà soát tài liệu này.
