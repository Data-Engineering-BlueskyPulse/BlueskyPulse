# Tài Liệu Thiết Kế BlueskyPulse — Counter

**Phiên bản:** 1.0.0

**Ngày cập nhật:** 2026-11-23

**Tác giả:** Nhóm BlueskyPulse

**Trạng thái:** Mô tả implementation hiện tại của `counter/`. Khi README, comment SQL hoặc tài liệu processing mô tả khác mã nguồn, tài liệu này theo **mã nguồn** và ghi điểm khác biệt ở [mục K](#k-hạn-chế-đã-biết-và-đề-xuất-cải-tiến).

Tài liệu này trả lời câu hỏi **service `bluesky-counter` đếm gì, ghi ở đâu, và dùng số đó để đối soát processing như thế nào**. Collector bàn giao envelope vào Kafka (xem [collector_design_vi.md](collector_design_vi.md)). Processing chuẩn hóa và ghi ClickHouse (xem [03](03_processing_vi.md) và [processing_system_design_vi.md](processing_system_design_vi.md)). Counter đứng cạnh hai luồng đó: cùng đọc topic live, không đi qua Spark, và ghi bảng tổng `counter_counts`.

Lệnh chạy nằm ở [mục H](#h-cấu-hình-và-vận-hành). Hạ tầng Compose nằm trong [infra/README.md](../infra/README.md).

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Mục tiêu, phạm vi và thuật ngữ](#a-mục-tiêu-phạm-vi-và-thuật-ngữ)
- [B. Kiến trúc tổng thể](#b-kiến-trúc-tổng-thể)
- [C. Hợp đồng đầu vào](#c-hợp-đồng-đầu-vào)
- [D. Phân loại sự kiện](#d-phân-loại-sự-kiện)
- [E. Tích lũy, flush và commit offset](#e-tích-lũy-flush-và-commit-offset)
- [F. Bảng `counter_counts`](#f-bảng-counter_counts)
- [G. Đối soát với processing](#g-đối-soát-với-processing)
- [H. Cấu hình và vận hành](#h-cấu-hình-và-vận-hành)
- [I. Bảo đảm dữ liệu](#i-bảo-đảm-dữ-liệu)
- [J. Kiểm thử](#j-kiểm-thử)
- [K. Hạn chế đã biết và đề xuất cải tiến](#k-hạn-chế-đã-biết-và-đề-xuất-cải-tiến)
- [L. Hướng phát triển](#l-hướng-phát-triển)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.0.0 | 2026-11-23 | Nhóm BlueskyPulse | Thiết kế luồng counter từ mã nguồn: consumer độc lập, phân loại record/interaction/malformed, flush vào `counter_counts`, và cách đọc lệch so với MV `*_check_counter`. |

## A. Mục tiêu, phạm vi và thuật ngữ

### A.1. Mục tiêu

1. Đếm sự kiện Jetstream **ngay trên topic raw live**, trước Spark, enrichment và sink.
2. Gom số đếm theo phút UTC của `ingest.ingest_time` (cùng trục giờ collector với các bảng `*_check_counter`).
3. Tách hai thước đo trên cùng một message:
   - **record:** một commit Jetstream của collection đang theo dõi.
   - **interaction:** một cạnh like, repost, reply hoặc quote suy ra từ record `create`.
4. Ghi tổng đã gom vào ClickHouse để Grafana và câu SQL đối soát so với những gì processing thực sự ghi.
5. Giữ consumer group riêng, để đếm không làm dịch offset của processing.

### A.2. Ngoài phạm vi

| Hạng mục | Nơi xử lý |
|---|---|
| Thu thập Jetstream, cursor, lease | Collector, xem [collector_design_vi.md](collector_design_vi.md). |
| Chuẩn hóa post, watchlist, enrichment AppView, ghi bảng nghiệp vụ | Processing. |
| Audit “processing đã ghi đủ vào ClickHouse chưa” | Materialized view `mv_*_check_counter` (migration `008`/`009`). Counter không gắn/tắt các MV này. |
| Topic `bsky.raw.jetstream.backfill` và DLQ | Không có consumer counter. Service chỉ subscribe `KAFKA_TOPIC_LIVE`. |
| Khử trùng theo `payload.seq`, đếm follow/profile/block, đếm watchlist | Không làm. Message collection khác ba collection feed bị bỏ qua, không vào `malformed`. |
| API HTTP, UI riêng | Không có. Đọc số qua ClickHouse, Grafana và file SQL trong `clickhouse/queries/`. |

### A.3. Hai lớp đếm cùng tên “counter”

Trong repo có hai cơ chế độc lập. Cả hai dùng giờ collector, và không thay thế nhau.

| | Service `bluesky-counter` | MV `*_check_counter` |
|---|---|---|
| Nguồn | Kafka topic live, envelope raw | Dòng vừa insert vào `post_changes`, `interaction_changes`, `post_watchlist_checks` |
| Kết quả | Bảng `counter_counts` (tổng theo phút) | Ba bảng dòng: `post_changes_check_counter`, `interaction_changes_check_counter`, `post_watchlist_checks_check_counter` |
| Bật/tắt | Chạy hoặc dừng process `counter-worker` | `python -m bluesky_processing check-counters --enable/--disable` |
| Ý nghĩa lệch | “Kafka có bao nhiêu” so với “processing đã ghi bao nhiêu” | “Normalized có bao nhiêu” so với “bảng audit có bao nhiêu” |

Đọc dashboard theo thứ tự đó: audit MV phải lệch 0 trong cửa sổ, rồi mới kết luận lệch giữa Jetstream và processing.

### A.4. Thuật ngữ

| Thuật ngữ | Ý nghĩa trong counter |
|---|---|
| **Envelope** | JSON collector ghi vào Kafka: `schema_version`, `ingest`, `message`. Counter chỉ đọc value. |
| **Bucket** | Đầu phút UTC của mốc thời gian đã chọn, dạng `YYYY-MM-DD HH:MM:SS`. |
| **`metric=record`** | Một message hợp lệ thuộc post, like hoặc repost, mọi `operation`. |
| **`metric=interaction`** | Một quan hệ suy ra từ record `create` có URI bài đích hợp lệ. |
| **`metric=malformed`** | Value không phải JSON object, hoặc `message.payload` không phải object. |
| **`CountKey`** | Khóa gom trong bộ nhớ: bucket, topic, collection, operation, metric, interaction_type. |
| **Flush** | Một lần `INSERT` các tổng đang giữ, gắn một `flush_id` UUID. |
| **Consumer group** | Mặc định `bluesky-counter`. Offset của group này không dùng chung với Spark. |

## B. Kiến trúc tổng thể

### B.1. Sơ đồ thành phần

<div style="background-color: white; padding: 20px; border-radius: 4px;">

```mermaid
flowchart TB
    subgraph In["Đầu vào"]
        COL["Collector<br/>realtime"] --> KAFKA[("Kafka<br/>bsky.raw.jetstream.live")]
    end
    subgraph Counter["bluesky-counter"]
        direction TB
        CONS["CounterConsumer<br/>group bluesky-counter<br/>auto-commit tắt"]
        CLS["classify<br/>record · interaction · malformed"]
        ACC["CounterAccumulator<br/>tổng trong bộ nhớ"]
        CONS --> CLS --> ACC
    end
    subgraph CH["ClickHouse database bluesky"]
        direction TB
        CC[("counter_counts")]
        NORM[("post_changes<br/>interaction_changes<br/>post_watchlist_checks")]
        AUD[("*_check_counter<br/>MV 009")]
        NORM --> AUD
    end
    subgraph Read["Đọc đối soát"]
        GRAF["Grafana<br/>Ingest-time counter reconciliation"]
        SQL["ops_counter_summary.sql<br/>ops_counter_reconcile.sql"]
    end
    KAFKA --> CONS
    KAFKA --> PROC["Processing<br/>stream + interaction sink"]
    PROC --> NORM
    ACC -->|flush mỗi 10 giây<br/>và khi tắt| CC
    CC --> GRAF
    AUD --> GRAF
    CC --> SQL
    classDef internal fill:#D8F8F1,stroke:#595959,color:#222222
    classDef store fill:#DCEBFC,stroke:#595959,color:#222222
    classDef iface fill:#FBE7C1,stroke:#595959,color:#222222
    class CONS,CLS,ACC,PROC internal
    class KAFKA,CC,NORM,AUD store
    class GRAF,SQL,COL iface
    style In fill:#FDF8F1,stroke:#595959,color:#8A8A8A
    style Counter fill:#F4FCF8,stroke:#595959,color:#8A8A8A
    style CH fill:#F7FBFE,stroke:#595959,color:#8A8A8A
    style Read fill:#F3E8FF,stroke:#595959,color:#222222
    linkStyle default stroke:#595959
```

</div>

Đọc từ trái sang. Collector ghi envelope vào topic live. Hai consumer độc lập đọc cùng topic: processing đi đường chuẩn hóa, counter đi đường đếm. Counter không đọc bảng normalized và không ghi các bảng đó. Grafana đặt `counter_counts.bucket` cạnh `*_check_counter.ingest_time`.

### B.2. Tiến trình

- Một process `bluesky-counter run` là một vòng `poll` đồng bộ của `confluent_kafka.Consumer`. Không có asyncio, không có thread pool, không có PostgreSQL.
- `enable.auto.commit` tắt. Offset chỉ được commit đồng bộ sau khi `INSERT` ClickHouse thành công.
- Toàn bộ tổng của process nằm trong một `dict` trên RAM. Process chết trước khi flush thành công thì các số chưa ghi biến mất; Kafka giao lại message chưa commit.
- Compose tách hai service từ cùng một image:
  - `counter` (profile `tools`): `sleep infinity`, mount `src/` và `migrations/`, dùng cho lệnh một lần `init-clickhouse`.
  - `counter-worker` (profile `pipeline`): `bluesky-counter run`, `restart: on-failure:5`, `stop_grace_period: 30s`.
- `infra/up.sh --full` mới tạo bảng và bật `counter-worker`. `--with-pipeline` bật collector và processing, không bật counter.

### B.3. Luồng một message

1. `poll` tối đa `COUNTER_POLL_TIMEOUT_SECONDS` (mặc định 1 giây). Hết giờ mà không có message thì chỉ kiểm tra đến lúc flush.
2. Message lỗi của client Kafka làm vòng lặp thoát, rồi khối `finally` flush lần cuối.
3. Value được giải mã UTF-8 và `json.loads`. Lỗi giải mã thành một khóa `malformed`.
4. Envelope hợp lệ đi qua `classify_envelope`. Kết quả là không khóa, một khóa, hoặc nhiều khóa.
5. Mỗi khóa cộng `count` trong accumulator.
6. Nếu đã qua `COUNTER_FLUSH_SECONDS` kể từ lần flush thành công gần nhất (hoặc từ lúc process khởi động) và accumulator còn số, process insert rồi commit.
7. SIGINT và SIGTERM chỉ đặt cờ dừng. Hết lần `poll` hiện tại, `finally` flush nốt, commit, rồi `close()` consumer.

## C. Hợp đồng đầu vào

Counter đọc value JSON của envelope `raw_jetstream_event` (schema collector, `schema_version` 1). Key và header Kafka không được dùng.

Các trường thực sự được đọc:

| Đường dẫn | Dùng để |
|---|---|
| `ingest.ingest_time` | Bucket phút UTC. Mốc ưu tiên. |
| `message.payload.collection` | Lọc `app.bsky.feed.post`, `app.bsky.feed.like`, `app.bsky.feed.repost`. |
| `message.payload.operation` | Cột `operation`. Interaction chỉ xét khi giá trị là `create`. |
| `message.payload.record` | Object, hoặc chuỗi JSON object. Từ đây lấy `createdAt`, `subject`, `reply`, `embed`. |
| `message.payload.time` | Bucket dự phòng khi không có `ingest_time` và không có `createdAt`. |
| Tên topic của message | Cột `kafka_topic`. Subscribe chỉ một topic, nên giá trị thực tế là topic live. |

Collector realtime luôn ghi `ingest.ingest_time` ở UTC, microsecond, hậu tố `Z`. Bucket vì vậy là phút collector nhận sự kiện, cùng trục với `ingest_time` mà processing copy sang bảng normalized.

Thứ tự chọn mốc giờ trong `bucket_for_envelope`:

1. `ingest.ingest_time` nếu parse được thành datetime có timezone.
2. `record.createdAt`.
3. `payload.time`.
4. `datetime.now(UTC)` của process counter.

Chuỗi không có timezone làm `ValueError` và làm rơi cả lần `poll` (exception không được nuốt trong vòng lặp). Message đó chưa được cộng số, offset chưa commit, process thoát qua `finally`. Lần chạy sau đọc lại message và lỗi lại cho đến khi message đó ra khỏi topic hoặc mã được sửa. Đây là điểm kẹt đã biết, xem [K.1](#k1-mức-cao).

`malformed` không đi qua `bucket_for_envelope`. Khóa malformed luôn dùng giờ UTC hiện tại của process, làm tròn xuống phút.

## D. Phân loại sự kiện

`classify.py` lặp lại luật rút quan hệ của `processing/src/bluesky_processing/interactions.py`: cùng regex URI bài, cùng chỗ đọc like/repost `subject.uri`, reply `reply.parent.uri`, quote trong `app.bsky.embed.record` và `app.bsky.embed.recordWithMedia`. Counter dừng ở bước rút quan hệ. Processing còn enrich metadata bài đích qua AppView rồi mới ghi `interaction_changes`.

### D.1. Ba kết cục

| Điều kiện | Khóa sinh ra |
|---|---|
| Value không phải JSON, JSON không phải object, hoặc `payload` không phải object | Một khóa `metric=malformed`, collection/operation/interaction_type rỗng. |
| `collection` không thuộc ba collection feed | Danh sách rỗng. Message bị bỏ, không đếm. |
| Collection thuộc post, like, repost | Luôn một khóa `metric=record`. Thêm khóa `metric=interaction` theo mục D.2. |

`record` dạng chuỗi được `json.loads`. Chuỗi không phải JSON, hoặc JSON không phải object, được coi là không có record: vẫn có khóa `record`, không có interaction.

### D.2. Interaction

Chỉ khi `operation == "create"` và record là object. URI phải khớp:

```text
at://did:<phần không chứa />/app.bsky.feed.post/<rkey không chứa / ? #>
```

| Collection | Cạnh | Nguồn URI |
|---|---|---|
| `app.bsky.feed.like` | `like` | `record.subject.uri` |
| `app.bsky.feed.repost` | `repost` | `record.subject.uri` |
| `app.bsky.feed.post` | `reply` | `record.reply.parent.uri` |
| `app.bsky.feed.post` | `quote` | `record.embed.record.uri` khi embed là `app.bsky.embed.record`, kể cả khi embed bọc trong `app.bsky.embed.recordWithMedia` |

Một post `create` vừa reply vừa quote sinh **ba** khóa: một `record`, một interaction `reply`, một interaction `quote`. Like hoặc repost `create` có URI hợp lệ sinh hai khóa: một `record`, một interaction. `delete` và `update` chỉ có khóa `record`. URI sai hoặc thiếu làm mất cạnh đó, khóa `record` vẫn còn.

Các khóa của cùng một message dùng chung bucket và topic.

### D.3. Ví dụ đếm

Message post `create` lúc `ingest_time = 2024-06-01T15:40:22.123456Z`, có reply và quote hợp lệ, vào accumulator dưới ba dòng logic (chưa flush):

| bucket | collection | operation | metric | interaction_type | count |
|---|---|---|---|---|---|
| `2024-06-01 15:40:00` | `app.bsky.feed.post` | `create` | `record` |  | +1 |
| `2024-06-01 15:40:00` | `app.bsky.feed.post` | `create` | `interaction` | `reply` | +1 |
| `2024-06-01 15:40:00` | `app.bsky.feed.post` | `create` | `interaction` | `quote` | +1 |

`createdAt` của record không đổi bucket khi `ingest_time` có mặt. Test `test_bucket_uses_collector_ingest_time_not_created_at` khóa hành vi này.

## E. Tích lũy, flush và commit offset

### E.1. Accumulator

`CounterAccumulator` là `dict[CountKey, int]`. `CountKey` là dataclass đóng băng, nên hai message cùng phút, cùng collection, cùng operation và cùng metric cộng vào một ô.

`rows_for_flush(flush_id)` xuất mọi ô thành dict đúng cột insert. Thứ tự dòng theo thứ tự chèn của dict. Sau insert thành công, `clear()` xóa toàn bộ dict. Flush lỗi giữ nguyên dict để lần sau ghi lại cùng các số đó.

Không có ngưỡng theo số dòng. Một phút cao điểm nằm trọn trong RAM cho đến khi đủ thời gian flush.

### E.2. Khi nào flush

`_maybe_flush` chạy sau mỗi message và sau mỗi poll rỗng:

- Accumulator trống thì không làm gì, và không đặt lại mốc thời gian.
- `time.monotonic() - _last_flush >= counter_flush_seconds` thì flush. Mốc này được gán lúc khởi tạo consumer và sau mỗi flush thành công.

Mặc định 10 giây. Message đầu tiên có thể nằm trong RAM gần đủ một chu kỳ nếu nó đến ngay sau lúc process khởi động hoặc ngay sau flush trước.

Tắt process luôn gọi `_flush(commit=True)` trong `finally`, kể cả khi chưa đủ 10 giây, miễn accumulator còn số.

### E.3. Một lần flush thành công

1. Sinh `flush_id = uuid4()`.
2. Dựng các dòng từ accumulator.
3. `POST` HTTP tới ClickHouse: `INSERT INTO counter_counts (...) FORMAT JSONEachRow`, kèm `date_time_input_format=best_effort` và `session_timezone=UTC`.
4. Xóa accumulator, cập nhật mốc flush.
5. `consumer.commit(asynchronous=False)` — commit offset đã được client lưu cho các partition đang giữ.
6. Log `counter_flushed` với `flush_id` và số dòng (số khóa, không phải tổng `count`).

`enable.auto.offset.store` để mặc định của librdkafka (bật). Offset của message đã `poll` được lưu cục bộ ngay khi nhận, và chỉ thành commit của group sau bước 5.

### E.4. Flush thất bại

Mọi exception của insert bị bắt, log `counter_flush_failed`, rồi return. Accumulator giữ số. `commit` không được gọi.

Vòng lặp vẫn `poll` tiếp và cộng thêm vào cùng dict. Lần flush sau ghi **một** lần tổng đã cộng dồn, rồi commit toàn bộ offset đã poll kể từ commit trước. Đường này không nhân đôi số, chừng nào process còn sống đến một lần insert thành công.

Insert xong mà `commit` ném lỗi thì exception không được bắt trong `_flush`. Accumulator đã xóa, offset chưa chắc đã commit, `close()` trong `finally` không chạy. Khởi động lại sẽ đọc lại message và insert thêm dòng mới. Xem [I](#i-bảo-đảm-dữ-liệu).

### E.5. Client ClickHouse

`ClickHouseClient` mở một `httpx.Client` mới cho mỗi request, timeout `CLICKHOUSE_TIMEOUT_SECONDS` (mặc định 30 giây, field `clickhouse_timeout_seconds`). User và mật khẩu đi header `X-ClickHouse-User` / `X-ClickHouse-Key`. URL không được chứa user hoặc password.

`apply_migrations` đọc mọi `*.sql` trong `counter/migrations/` theo tên file, tách theo dấu `;`, chạy từng câu còn nội dung. Không có bảng lịch sử migration. Chạy lại an toàn vì câu hiện có là `CREATE TABLE IF NOT EXISTS`.

## F. Bảng `counter_counts`

Migration `counter/migrations/001_counter_counts.sql`:

| Cột | Kiểu | Nguồn |
|---|---|---|
| `bucket` | `DateTime('UTC')` | Đầu phút đã chọn ở mục C. |
| `kafka_topic` | `LowCardinality(String)` | Tên topic của message. |
| `collection` | `LowCardinality(String)` | Collection, hoặc rỗng nếu malformed. |
| `operation` | `LowCardinality(String)` | `payload.operation`, hoặc rỗng. |
| `metric` | `LowCardinality(String)` | `record`, `interaction`, `malformed`. |
| `interaction_type` | `LowCardinality(String)` | `like`, `repost`, `reply`, `quote`, hoặc rỗng. |
| `flush_id` | `UUID` | Một UUID cho cả lần flush. |
| `count` | `UInt64` | Tổng số khóa giống nhau trong lần flush đó. |
| `flushed_at` | `DateTime64(3, 'UTC')` | `now64(3)` phía server. Client không gửi cột này. |

Engine `MergeTree`, `PARTITION BY toYYYYMM(bucket)`, `ORDER BY (bucket, kafka_topic, collection, operation, metric, interaction_type, flush_id)`.

Mỗi flush thành công thêm dòng mới. Cùng một khóa logic ở hai phút hoặc hai lần flush là hai dòng, phân biệt bằng `bucket` và `flush_id`. Câu đọc đúng là `sum(count)` có điều kiện `metric`, không phải `count()`.

Ví dụ tổng commit post `create` trong một cửa sổ:

```sql
SELECT sum(count)
FROM counter_counts
WHERE metric = 'record'
  AND collection = 'app.bsky.feed.post'
  AND operation = 'create'
  AND bucket >= toDateTime('2026-11-23 00:00:00', 'UTC')
  AND bucket <  toDateTime('2026-11-23 01:00:00', 'UTC');
```

`bucket` là đầu phút, nên cửa sổ `[from, to)` theo phút. Một sự kiện `15:40:22` nằm trong bucket `15:40:00` và thỏa `bucket >= 15:40:00 AND bucket < 15:41:00`.

## G. Đối soát với processing

### G.1. Trục thời gian

`counter_counts.bucket` là phút của `ingest.ingest_time`. Cột `ingest_time` trên bảng normalized và trên `*_check_counter` là cùng mốc đó, độ phân giải microsecond.

Bảng nghiệp vụ (`post_changes`, `interaction_changes`) còn có `event_time`, lấy từ thời điểm sự kiện Bluesky. Dashboard Grafana lọc `bucket` và `ingest_time` cùng time range. So `bucket` với `event_time` trộn hai trục và tạo lệch giả khi processing xử lý backlog hoặc khi `createdAt` khác giờ collector nhận.

File [ops_counter_reconcile.sql](../clickhouse/queries/ops_counter_reconcile.sql) hiện lọc `counter_counts` theo `bucket` và lọc `post_changes` / `interaction_changes` theo `event_time`. File đó không phải câu đối soát theo giờ collector. Câu đúng trục ingest là dashboard và các query `*_check_counter`.

### G.2. Việc so được và việc so không được

| Kiểm tra | Vế counter | Vế processing | Khi nào lệch là bất thường |
|---|---|---|---|
| Post theo operation | `sum(count)` với `metric=record`, `collection=app.bsky.feed.post` | `count()` của `post_changes_check_counter` cùng operation, lọc `ingest_time` | Lệch sau khi hai consumer đã đọc cùng một đoạn offset và MV gắn suốt cửa sổ. |
| Like / repost / reply / quote | `sum(count)` với `metric=interaction` và `interaction_type` tương ứng | `count()` của `interaction_changes_check_counter` | Counter lớn hơn processing là hệ quả enrichment bỏ bớt (AppView không trả bài, sink bỏ operation khác `create`). Processing lớn hơn counter là lệch cần xem. |
| Malformed | `metric=malformed` | Không có bảng tương ứng | Chỉ là chất lượng payload raw. |
| Watchlist | Counter không đếm | `post_watchlist_checks_check_counter` | Không so với `counter_counts`. Chỉ so normalized với MV. |
| Follow, profile, collection khác | Bị bỏ | Processing cũng không ghi ba bảng feed từ các collection đó | Không xuất hiện ở hai vế. |

Audit nội bộ processing, tách khỏi service counter, là [check_ingest_vs_normalized.sql](../clickhouse/queries/check_ingest_vs_normalized.sql): `count()` bảng normalized so với `count()` bảng `*_check_counter` trên cùng `ingest_time`. Delta bằng 0 khi ba MV gắn trong suốt cửa sổ. MV tắt giữa chừng để lại audit thiếu và không tự backfill.

### G.3. Vì sao interaction hai vế khác nhau dù cùng luật rút URI

Counter đếm cạnh ngay trên record raw. Processing chỉ ghi `interaction_changes` sau khi enrichment hoàn tất và sink chấp nhận. Cùng một like `create` vì vậy luôn tăng counter, và chỉ tăng processing khi bài đích được hydrate. Grafana gọi phần counter lớn hơn processing ở các hàng interaction là `ENRICHMENT_DROP`. Hàng post `create` lệch thì là `MISMATCH`.

Counter cũng đếm `update` và `delete` ở `metric=record`. Interaction của các operation đó không được sinh. So interaction phải lọc `metric=interaction`, không lấy tổng `metric=record` của like/repost trừ khi cố ý so số commit với số cạnh (URI hỏng làm commit cao hơn cạnh).

### G.4. Grafana

Dashboard provision sẵn: *Ingest-time counter reconciliation*, uid `bluesky-counter-reconcile`, timezone UTC, profile Compose `observability`.

Thứ tự panel:

1. **Audit MV** — normalized so với `*_check_counter`. Đọc trước.
2. **Stat** — tổng message đã đếm, interaction suy ra, post create hai phía, malformed, enrichment dropped.
3. **Đối chiếu** — từng check, `delta = counter − processing`, cột trạng thái.
4. **Chi tiết Jetstream** — `counter_counts` theo collection × operation và theo loại interaction.
5. **Biểu đồ** — cùng các chuỗi theo thời gian.

Nguồn SQL tóm tắt tay: [ops_counter_summary.sql](../clickhouse/queries/ops_counter_summary.sql).

## H. Cấu hình và vận hành

### H.1. Biến môi trường

`Settings` đọc file `.env` ở thư mục gốc repo (`counter/../.env`). Biến lạ bị bỏ qua. Tên field pydantic khớp tên biến in hoa.

| Biến | Mặc định trong mã | Ý nghĩa |
|---|---|---|
| `KAFKA_BOOTSTRAP` | `localhost:9094` | Broker. Trong Compose service dùng `kafka:9092`. |
| `KAFKA_TOPIC_LIVE` | `bsky.raw.jetstream.live` | Topic duy nhất được subscribe. |
| `COUNTER_GROUP_ID` | `bluesky-counter` | Group id. |
| `COUNTER_AUTO_OFFSET_RESET` | `earliest` | Khi group chưa có offset. `.env.example` đặt `latest`. Compose dùng giá trị `.env`, và chỉ rơi về `earliest` khi biến trống. |
| `COUNTER_FLUSH_SECONDS` | `10` | Chu kỳ flush khi còn số trong RAM. |
| `COUNTER_POLL_TIMEOUT_SECONDS` | `1` | Timeout mỗi lần `poll`. Cũng là độ trễ tối đa để nhận SIGTERM. |
| `CLICKHOUSE_URL` | `http://localhost:8123` | HTTP interface. Compose: `http://clickhouse:8123`. |
| `CLICKHOUSE_DB` | `bluesky` | Database. |
| `CLICKHOUSE_USER` / `CLICKHOUSE_PASSWORD` | `bluesky` / `bluesky` | Header xác thực, không nhét vào URL. |
| `CLICKHOUSE_TIMEOUT_SECONDS` | `30` | Timeout HTTP từng request. |
| `LOG_LEVEL` | `INFO` | Typer đọc riêng cho logging. Giá trị `Settings.log_level` không điều khiển logger của lệnh `run`. |

### H.2. Lệnh

Trên host, từ môi trường đã cài package `counter/`:

```bash
bluesky-counter init-clickhouse
bluesky-counter run
```

Trong Compose, image `blueskypulse-counter:local`, entrypoint image là `bluesky-counter` nhưng service Compose ghi đè `entrypoint` thành rỗng và gọi binary trong `command`.

```bash
# Một lần: tạo counter_counts. up.sh --full đã gọi lệnh này.
docker compose --env-file .env -f infra/docker-compose.yml \
  --profile tools run --rm --no-deps counter bluesky-counter init-clickhouse

# Consumer dài hạn. up.sh --full đã bật service này.
docker compose --env-file .env -f infra/docker-compose.yml \
  --profile pipeline up -d counter-worker
```

`init-clickhouse` in một dòng JSON: `{"database": "...", "migrations": ["001_counter_counts.sql"]}`.

### H.3. Vị trí trong `up.sh`

| Lệnh | Counter |
|---|---|
| `infra/up.sh` | Bật container `counter` (profile `tools`) ở trạng thái ngủ. Không tạo bảng, không consume. |
| `infra/up.sh --with-pipeline` | Thêm collector-worker, processing-stream, processing-sink. Gắn MV check_counter nếu `.env` có `PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED=true`. Không bật `counter-worker`. |
| `infra/up.sh --full` | Thêm `init-clickhouse`, `counter-worker`, Grafana. |

Muốn đối soát đủ hai vế thì chạy `--full` (hoặc `--with-pipeline` rồi tự bật counter và Grafana), và để MV check_counter ở trạng thái attached trước khi có dữ liệu cần đo. Bật MV muộn không điền lại các insert đã xảy ra lúc MV detached.

### H.4. Reset để đo lại một cửa sổ

[infra/scripts/reset_ingest_reconcile.sh](../infra/scripts/reset_ingest_reconcile.sh) dừng bốn worker pipeline, xóa checkpoint Spark của stream và interaction sink, `TRUNCATE` `counter_counts` cùng ba bảng `*_check_counter`, gắn lại MV, rồi bật lại bốn worker. Script không xóa bảng normalized và không reset offset group `bluesky-counter`.

Sau khi Kafka bị xóa topic hoặc offset không còn khớp dữ liệu, group counter cần reset riêng, như gợi ý trong [reset_processing_after_kafka_reset.sh](../infra/scripts/reset_processing_after_kafka_reset.sh):

```bash
kafka-consumer-groups --bootstrap-server localhost:9094 \
  --group bluesky-counter --reset-offsets --to-latest \
  --all-topics --execute
```

`--to-earliest` nếu cần đếm lại phần retention còn giữ. Reset offset trong lúc `counter-worker` đang chạy sẽ bị group coordinator từ chối; dừng worker trước.

### H.5. Log vận hành

| Sự kiện | Khi nào |
|---|---|
| `counter_started` | Sau subscribe, kèm topic, group id, chu kỳ flush. |
| `counter_flushed` | Insert và commit xong. |
| `counter_flush_failed` | Insert lỗi, offset chưa commit, số vẫn nằm trong RAM. |
| `counter_shutdown_signal` | Nhận SIGINT hoặc SIGTERM. |
| `counter_stopped` | Sau flush cuối và `close()`. |

Không có healthcheck Compose, không có heartbeat, không có metric Prometheus.

### H.6. Sự cố thường gặp

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Grafana trống ở `counter_counts` nhưng processing có số | `counter-worker` chưa chạy (`up.sh` không phải `--full`), hoặc group đang ở `latest` và đã bỏ qua phần đầu topic. | Bật worker; xem lag group `bluesky-counter`. |
| `delta` audit MV khác 0 | MV detached một đoạn, hoặc bật sau khi writer đã insert. | `check-counters --enable`. Cửa sổ lúc tắt sẽ thiếu mãi. |
| Interaction counter cao hơn processing | Enrichment bỏ bài đích. | Đọc hàng `ENRICHMENT_DROP` trên dashboard trước khi coi là mất dữ liệu ingest. |
| Post create lệch dù MV audit bằng 0 | Hai consumer không cùng đoạn offset, counter chưa flush phút hiện tại, hoặc processing loại message trước khi insert. | Chờ hết chu kỳ flush; so lag hai group; thu hẹp cửa sổ tới phút đã commit. |
| Process restart liên tục, log `ValueError: Source timestamps must include a timezone` | Một message trên topic có timestamp không timezone. | Consumer kẹt trên message đó. Cần sửa mã để bỏ qua, hoặc đưa message ra khỏi topic. |
| Số tăng gấp đôi sau restart | Insert đã xong, commit offset chưa xong. | Không có dedup. Ghi nhận cửa sổ bị nhiễm; truncate và đọc lại nếu cần số sạch. |
| `init-clickhouse` báo bảng đã tồn tại theo schema cũ | Migration không có bước `ALTER`. | Tự `ALTER` hoặc tạo lại bảng khi chưa cần giữ số. |

## I. Bảo đảm dữ liệu

Mô hình là **at-least-once cộng dồn**, không phải exactly-once.

| Tình huống | `counter_counts` | Offset group |
|---|---|---|
| Đang chạy, chưa tới chu kỳ flush | Chưa có dòng của các message mới | Chưa commit |
| Insert thành công, commit thành công | Thêm một lô, `sum(count)` tăng đúng một lần | Đã commit tới message đã poll |
| Insert lỗi, process còn sống | Chưa có dòng mới | Chưa commit; lần flush sau ghi tổng đã cộng thêm |
| Chết sau insert, trước commit | Lô đã nằm trên ClickHouse | Chưa commit; lần chạy sau insert thêm một lô nữa với `flush_id` khác |
| Chết trước insert | Không thêm dòng | Chưa commit; lần chạy sau đếm lại từ offset đã commit |
| Flush lúc tắt bị lỗi | Không thêm dòng của số đang nằm RAM | Không commit; lần chạy sau đếm lại |

Hệ quả khi đọc:

- `sum(count)` có thể **cao hơn** số message thực nếu từng có cửa sổ “insert xong, commit chưa xong”.
- `sum(count)` **thấp hơn** số message đã vào topic khi consumer còn giữ số trong RAM, khi group bắt đầu từ `latest`, khi message thuộc collection không theo dõi, hoặc khi message malformed bị xếp vào phút theo đồng hồ process thay vì phút `ingest_time`.
- Không có khóa idempotent theo `(topic, partition, offset)` hay `payload.seq`. `flush_id` chỉ tách các lần ghi, không chống ghi trùng.
- Nhiều process cùng `COUNTER_GROUP_ID` chia partition. Tổng toàn group vẫn là tổng từng partition, vì mỗi message thuộc một partition. Hai process cùng group id và cùng một cấu hình là cách nhân ngang, không phải hai bản sao đếm trùng. Hai process **khác** group id sẽ đếm trùng toàn bộ topic vào cùng bảng.
- Commit là commit offset đã lưu của mọi partition đang assign, không phải commit từng message vừa nằm trong lô. Message poll sau một lần insert lỗi vẫn được commit cùng lần insert thành công tiếp theo, và số của chúng đã nằm trong cùng dict nên vẫn được ghi một lần.

Thứ tự trong partition không ảnh hưởng kết quả vì đầu ra là tổng. Rebalance làm một process khác đọc tiếp từ offset đã commit; số chưa flush của process cũ chỉ còn nếu process đó kịp flush trong lúc thu hồi. Compose hiện chạy một `counter-worker`.

## J. Kiểm thử

Chạy từ `counter/`: `python -m pytest tests/ -v`. Không cần Kafka hay ClickHouse. HTTP ClickHouse được `pytest-httpx` mock.

| File | Nội dung |
|---|---|
| `tests/test_classify.py` | Post trần chỉ có `record`; bucket lấy `ingest_time` khi khác `createdAt`; reply và quote; quote bọc `recordWithMedia`; like và repost; delete chỉ có `record`; URI sai bỏ interaction; collection lạ bị bỏ; JSON hỏng thành `malformed`. |
| `tests/test_accumulator.py` | Hai lần cộng cùng khóa ra `count = 2`; `clear()` hết pending. |
| `tests/test_consumer.py` | Commit chỉ sau insert thành công; insert lỗi thì không commit và giữ số; `run` khi đã có cờ dừng vẫn flush cuối rồi `close`. |
| `tests/test_clickhouse.py` | Body JSONEachRow và câu `INSERT INTO counter_counts`. |

Khoảng trống: chưa có test vòng `poll` với broker giả, chưa kiểm tra timestamp thiếu timezone làm chết process, chưa kiểm tra fallback bucket sang `createdAt` / `payload.time` / `now`, chưa có test migration trên ClickHouse thật, chưa có test hai lần flush cùng khóa tạo hai dòng và `sum(count)` cộng lại.

## K. Hạn chế đã biết và đề xuất cải tiến

### K.1. Mức cao

| # | Hạn chế | Ảnh hưởng | Đề xuất |
|---|---|---|---|
| 1 | Không exactly-once. Insert và commit offset là hai bước. | Restart đúng khe giữa hai bước làm `sum(count)` tăng gấp đôi đoạn đã ghi. | Ghi kèm offset đã flush và bỏ qua khi đọc lại, hoặc dùng bảng `Replacing` theo khóa message. Ít nhất tách `commit` lỗi khỏi đường “đã xóa accumulator”. |
| 2 | Timestamp không timezone làm `ValueError` thoát cả process. `finally` flush phần đã cộng, rồi process dừng; message lỗi chưa được cộng nên vẫn ở lại để lần sau lỗi tiếp. | `restart: on-failure` lặp vô hạn, lag đứng trên một message. | Bắt lỗi parse, đếm `malformed`, đi tiếp. |
| 3 | Số chưa flush chỉ nằm trên RAM. `stop_grace_period` 30 giây trong khi timeout ClickHouse mặc định 30 giây. | `docker stop` có thể SIGKILL giữa insert cuối. Rơi vào mục 1, hoặc mất lô nếu insert chưa tới server và offset chưa commit — lần chạy sau đếm lại được nếu process thực sự khởi động lại. | Flush theo kích thước lô để lần tắt ngắn hơn; giảm timeout lúc shutdown. |

### K.2. Mức trung bình

| # | Hạn chế | Ảnh hưởng | Đề xuất |
|---|---|---|---|
| 4 | Không trần số khóa trong RAM. | Một chu kỳ 10 giây lúc backlog lớn giữ mọi bucket/collection đang thấy. | Flush thêm khi số khóa hoặc tổng `count` vượt ngưỡng. |
| 5 | `malformed` dùng `now()` của counter, bỏ `ingest_time` dù envelope có thể vẫn parse được ở nhánh payload hỏng. | Malformed rơi vào phút xử lý, lệch khỏi cửa sổ collector. | Nếu JSON là object, lấy bucket từ `ingest` trước khi kết luận payload hỏng. |
| 6 | Chỉ subscribe topic live. | Backfill và DLQ không có mặt trong `counter_counts`. So với processing hiện vẫn khớp vì processing cũng chỉ đọc live; so với toàn bộ collector thì thiếu. | Thêm consumer hoặc cùng group subscribe thêm topic khi processing đọc backfill. |
| 7 | [ops_counter_reconcile.sql](../clickhouse/queries/ops_counter_reconcile.sql) lọc processing theo `event_time` trong khi bucket là phút ingest. | Chạy file này trực tiếp tạo delta giả. Dashboard không dùng câu này cho panel chính. | Đổi vế processing sang `*_check_counter.ingest_time`, cùng cửa sổ với bucket. |
| 8 | [processing/README.md](../processing/README.md) và [processing_system_design_vi.md](processing_system_design_vi.md) còn câu “`counter_counts` bucket theo `createdAt`”. Mã, `.env.example`, comment migration và Grafana dùng `ingest.ingest_time`. | Người vận hành chọn sai trục. | Sửa hai câu đó cho khớp `classify.py`. |
| 9 | `.env.example` đặt `COUNTER_AUTO_OFFSET_RESET=latest`, mặc định mã và fallback Compose là `earliest`. | Bản sao `.env.example` bỏ qua lịch sử topic; chạy tay không có `.env` thì đọc từ đầu retention. | Chọn một mặc định và ghi trong `.env.example` đúng giá trị vận hành mong muốn. |
| 10 | Không sổ migration. | Đổi schema sau này sẽ không được áp lên bảng đã tạo. | Bảng `schema_migrations` giống các service khác, hoặc để ClickHouse init của infra chạy file này. |
| 11 | Hai group id khác nhau cùng insert một bảng sẽ nhân đôi mọi số, không có cảnh báo. | `sum(count)` sai mà không nhìn schema là biết. | Ghi `group_id` vào dòng, hoặc từ chối chạy khi phát hiện group lạ đã ghi. |

### K.3. Mức thấp

| # | Hạn chế | Đề xuất |
|---|---|---|
| 12 | `Settings.log_level` không được lệnh `run` dùng; Typer tự đọc `LOG_LEVEL`. | Một đường cấu hình. |
| 13 | Mỗi request ClickHouse tạo `httpx.Client` mới. | Giữ một client cho vòng đời process. |
| 14 | Không healthcheck, không lag metric. | Log định kỳ số pending, tuổi lô cũ nhất, và lag group; healthcheck dựa trên log flush gần nhất. |
| 15 | Comment đầu `001_counter_counts.sql` đúng trục ingest; một số câu ở tài liệu processing thì chưa. | Xem mục 8. |

Thứ tự nên sửa: mục 2 (process không được chết vĩnh viễn trên một message), rồi mục 1 và 3 (không nhân đôi khi tắt), rồi mục 7 và 8 (đọc đối soát đúng trục).

## L. Hướng phát triển

1. **Khóa idempotent theo offset hoặc `seq`.** Giữ mô hình tổng theo phút, nhưng mỗi flush ghi watermark `(topic, partition, offset)` và lần đọc lại không cộng message đã nằm dưới watermark.
2. **Cùng cửa sổ với audit MV trong mọi câu SQL.** `ops_counter_reconcile.sql` lọc `ingest_time` trên `*_check_counter`, bỏ so sánh với `event_time`.
3. **Đếm backlog chưa flush.** Gauge số khóa đang nằm RAM và thời điểm message cũ nhất, để dashboard không kết luận thiếu dữ liệu trong 10 giây cuối.
4. **Topic backfill.** Khi processing có consumer backfill, counter subscribe cùng topic với group riêng và cùng luật phân loại.
5. **Bỏ qua an toàn.** Message hỏng timestamp, record không parse, payload lạ đều thành `malformed` hoặc bị bỏ có log, và vòng `poll` tiếp tục.
