# Tài Liệu Thiết Kế BlueskyPulse — Chạy Collector và Processing bằng Docker Compose

**Phiên bản:** 2.0.2

**Ngày cập nhật:** 2026-11-10

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Cách làm việc](#a-cách-làm-việc)
- [B. Build và chuẩn bị](#b-build-và-chuẩn-bị)
- [C. Chạy realtime](#c-chạy-realtime)
- [D. Terminal và dừng dịch vụ](#d-terminal-và-dừng-dịch-vụ)
- [E. Hazelcast và Kafka interaction](#e-hazelcast-và-kafka-interaction)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 2.0.2 | 2026-11-10 | Nhóm BlueskyPulse | Hazelcast là hạ tầng dùng chung, khởi động mặc định cùng Compose và không phụ thuộc profile processing. |
| 2.0.1 | 2026-11-10 | Nhóm BlueskyPulse | Bổ sung init-postgres và lệnh sink trong hướng dẫn chạy; sửa mô tả topic initializer và phạm vi kiểm chứng. |
| 2.0.0 | 2026-11-10 | Nhóm BlueskyPulse | Hazelcast LRU và topic interaction, hai Spark stream riêng, cấu hình retry producer native. |
| 1.2.0 | 2026-10-31 | Nhóm BlueskyPulse | Thống nhất .env root cho nội suy Compose và cấu hình host; Kafka/ClickHouse dùng chung tên biến. |
| 1.1.0 | 2026-10-31 | Nhóm BlueskyPulse | Processing insert Silver trực tiếp ClickHouse; bổ sung migration và option checkpoint tùy chọn resume. |
| 1.0.0 | 2026-10-31 | Nhóm BlueskyPulse | Dùng Compose cho collector và processing trên Linux; VS Code/Git ở host, bỏ workflow Dev Container. |

## A. Cách làm việc

Mở repository bằng VS Code trên Windows như bình thường. Git và extension tiếp tục chạy trên host; collector và processing chạy trong hai container Linux riêng, khai báo tại [docker-compose.yml](docker-compose.yml). Không dùng Reopen in Container.

Các lệnh dưới đây chạy từ PowerShell tại repository root, với Docker Desktop ở chế độ Linux containers. Người dùng tự build và khởi động; cấu hình không tự chạy khi mở VS Code. Hai service ứng dụng có profile riêng, chỉ được bật khi được chọn rõ ràng. Container chạy `sleep infinity` để chờ; worker và stream chỉ chạy khi người dùng gọi command qua `exec`.

Source `collector/src` và `processing/src` được bind mount; sửa code rồi khởi động lại process/container để dùng thay đổi. Khi đổi dependency hoặc Dockerfile, build lại image. Python và dependency nằm trong từng container, không cài vào Python Windows. Collector giữ Dockerfile Python 3.11 hiện có; processing giữ Python 3.15, Java 25 và các lockfile/audit hiện có. Luồng mới thêm Hazelcast/Kafka client cho processing; cập nhật lockfile Python hiện có cho dependency mới, không sửa code collector. Các báo cáo audit cũ giữ nguyên ngày/phạm vi của chúng.

## B. Build và chuẩn bị

Chỉ dùng một file cấu hình: `.env` ở repository root. Tạo từ `.env.example` nếu chưa có, giữ nguyên file đang dùng:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

Mọi lệnh Compose dưới đây chạy từ repository root và có `--env-file .env` để nguồn nội suy được xác định rõ. Không dùng `env_file:` để truyền toàn bộ cấu hình vào mọi container, không mount/copy `.env` vào image. Chỉ các khóa trong `environment:` của service được truyền vào container; biến môi trường của terminal vẫn có ưu tiên cao hơn file.

| Nhóm | Biến trong root `.env` | Khi chạy Docker |
|---|---|---|
| Kafka | Giữ nguyên `KAFKA_BOOTSTRAP`, `KAFKA_TOPIC_LIVE`, `KAFKA_TOPIC_BACKFILL`, `KAFKA_TOPIC_DLQ` của collector | Processing dùng lại tên biến có cùng ý nghĩa. Bootstrap nội bộ Docker giữ `kafka:9092`; không đổi listener/port; kafka-init giữ raw topic và tạo thêm topic enriched cấu hình ở E. |
| PostgreSQL | Giữ nguyên `POSTGRES_DSN` của collector | Giữ nguyên service PostgreSQL và DSN Docker của collector; không bổ sung bộ biến hoặc đổi hành vi collector. |
| ClickHouse | `CLICKHOUSE_URL`, `CLICKHOUSE_DB`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | Processing dùng chung tên và database/credentials; endpoint nội bộ giữ `http://clickhouse:8123` như trước. |
| Processing | `PROCESSING_*` cho paths, Spark, giới hạn batch/HTTP | Chỉ bổ sung option riêng của processing; cache Docker giữ `.cache/container` như trước. |

Collector giữ nguyên code, giá trị mặc định và cách đọc `.env` đã có. Chỉ đổi processing để đọc cùng `.env` root và dùng lại tên biến chung; không đọc `processing/.env`. Không thêm bộ biến `_DOCKER` riêng. Các địa chỉ nội bộ Docker khác địa chỉ host được giữ tại mapping Compose vốn có; việc gom env không thay đổi port hoặc cấu hình Kafka.

```powershell
docker compose --env-file .env -f infra/docker-compose.yml build collector processing
docker compose --env-file .env -f infra/docker-compose.yml up -d postgres kafka kafka-init clickhouse hazelcast
docker compose --env-file .env -f infra/docker-compose.yml --profile collector --profile processing up -d collector processing
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector db migrate
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing prepare-kafka
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-postgres
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
```

Database đã có từ trước: thêm `ingest_time`, bảng counter và MV (009):

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing migrate-clickhouse
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing check-counters --enable
```

Trong `.env`, `PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED=true` chỉ áp dụng khi **tạo mới** MV; với DB hiện có dùng lệnh `check-counters` ở trên. `infra/up.sh --with-pipeline` hoặc `--full` tự chạy `migrate-clickhouse` và `--enable` khi biến đó là `true`. Đối soát: [check_ingest_counts.sql](../clickhouse/queries/check_ingest_counts.sql), [check_ingest_vs_normalized.sql](../clickhouse/queries/check_ingest_vs_normalized.sql); Grafana dashboard *Jetstream counter reconciliation* có panel theo `ingest_time`.

Chờ PostgreSQL và Kafka sẵn sàng trước khi chạy migration. `prepare-kafka` tải/kiểm tra connector theo lockfile và chính sách audit đã có. Migration SQL của collector được copy vào image và mount tại `/app/migrations`.

Kiểm tra job đã có trước khi tạo job mới:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector job list
```

Nếu chưa có job phù hợp, tạo một lần:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector job create-realtime --name processing-realtime-create --collections app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost --kinds commit --operations create --topic bsky.raw.jetstream.live
```

Tên topic trong ví dụ là mặc định. Nếu đổi `KAFKA_TOPIC_LIVE`, phải tạo topic raw tương ứng và đặt `--topic` của job collector trùng với cấu hình processing; `kafka-init` vẫn khai báo ba tên raw cố định. Topic enriched được initializer lấy riêng từ `PROCESSING_KAFKA_INTERACTION_TOPIC` như E.

Worker nhận job realtime đang chờ trong PostgreSQL; pause các job cũ không phù hợp trước khi demo. Không cần API key cho luồng realtime này.

## C. Chạy realtime

Mở stream nguồn trước collector vì raw query mới đọc từ `latest`. Mở sink ở terminal riêng; sink query mới đọc từ `earliest` trên topic enriched. Log hiển thị trong terminal của từng process:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing stream
```

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing stream-interactions
```

Chờ raw query bắt đầu đọc Kafka, rồi chạy collector ở terminal thứ ba:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector worker run --types realtime --concurrency 1
```

Collector kết nối `kafka:9092` và `postgres:5432`. Processing nguồn đọc topic `bsky.raw.jetstream.live`, không có khoảng chờ trigger cố định: lưu raw Bronze Parquet, insert post/watchlist vào CH và chuyển interaction qua Hazelcast/buffer Python tới topic enriched. Sink riêng consume topic kết quả rồi insert interaction vào CH. Init-postgres tạo ba dictionary; cấu hình bằng CLI theo [processing/I–K](../processing/README.md#i-hashtag-theo-dõi-và-rollup-br1), danh sách hashtag trống thì hashtag đầu ra rỗng nhưng record vẫn được giữ. Mọi lần chạy đều lưu checkpoint. Mặc định `stream` tạo run mới từ latest; thêm `--checkpoint` để tiếp tục run gần nhất tại root mặc định, hoặc `--checkpoint data/checkpoints/demo` để override root. Sink có cùng các flag resume nhưng root mặc định `interaction-sink`, tách khỏi `processing-live` của nguồn. Không chạy hai query trên cùng root. Chạy fresh sink lần nữa có thể đọc lại topic kết quả và tạo trùng CH; dùng resume để tiếp tục offset đã lưu.

## C2. Chạy nền (profile `pipeline`)

Thay cho ba terminal ở mục C. Ba service dưới profile `pipeline` dùng lại image và mount của `collector`/`processing`:

| Service | Việc | Restart |
| --- | --- | --- |
| `processing-stream` | `stream --checkpoint` | `on-failure:5` |
| `processing-sink` | `stream-interactions --checkpoint` | `on-failure:5` |
| `collector-worker` | `worker run --types realtime --concurrency 1` | `unless-stopped` |

`--checkpoint` tiếp tục run gần nhất của root mặc định, lần đầu thì tạo run mới. Stream lỗi lặp lại chỉ được khởi động lại tối đa 5 lần rồi dừng, để lỗi như ClickHouse 252 không thành vòng crash vô hạn.

Điều kiện trước lần đầu: đã chạy `db migrate`, `prepare-kafka`, `init-postgres` (tạo cả `pipeline_heartbeat`), `init-clickhouse`, và job realtime ở trạng thái `running` (`job list`, `job resume <id>`). Checkpoint cũ khác `pipeline_version` sẽ làm stream từ chối khởi động; chọn hoặc dọn root trước.

```sh
# Thứ tự: stream nguồn, sink, rồi collector (stream nguồn đọc từ latest).
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline up -d processing-stream processing-sink
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline up -d collector-worker
# hoặc cả stack: infra/up.sh --with-pipeline

docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline logs -f processing-stream
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline stop collector-worker processing-sink processing-stream
```

Không chạy `stream` hoặc `stream-interactions` bằng tay khi các service này đang chạy: hai query không được dùng chung checkpoint root. Dừng service trước khi chạy tay.

ClickHouse cần cho processing; Kafka UI bật thêm khi cần:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml up -d kafka-ui clickhouse
```

## D. Terminal và dừng dịch vụ

Mở shell trong container đang chạy:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec collector sh
docker compose --env-file .env -f infra/docker-compose.yml exec processing bash
```

Chạy lệnh riêng mà không cần mở shell:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector job list
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing inspect-bronze
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive and not pipeline_live'
```

Chạy test Spark với container tạm sau khi dừng stream, nếu cần kiểm chứng Linux:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml stop processing
docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps --entrypoint python -e PROCESSING_SPARK_TESTS=1 processing -m pytest tests -q -p no:cacheprovider -k 'not invalid_spark_archive and not pipeline_live'
```

Muốn mở container tạm để thao tác thủ công:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps --entrypoint sh collector
docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps --entrypoint bash processing
```

Dừng riêng ứng dụng, giữ hạ tầng và dữ liệu:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml stop collector processing
```

Image processing đã build và suite integration ngày 2026-11-10 đã kiểm chứng Kafka/PostgreSQL/Hazelcast/CH thật cùng AppView fixture; kết quả/phạm vi ở [processing README](../processing/README.md). Chưa chạy Jetstream → collector live hoặc benchmark. Lần rà tài liệu này không khởi động thêm dịch vụ. Cấu hình F5 attach debugger không nằm trong bước Compose này.

## E. Hazelcast và Kafka interaction

Hazelcast 5.6.0 là hạ tầng dùng chung, không có profile; lệnh `docker compose --env-file .env -f infra/docker-compose.yml up -d` khởi động Hazelcast cùng các service hạ tầng mặc định. Khi chỉ định danh sách service cho `up`, thêm `hazelcast` như ở B; processing cũng khai báo phụ thuộc Hazelcast. Cấu hình một member tại [hazelcast.yaml](hazelcast.yaml). Map default LRU/10.000 entry theo member, không TTL, không backup trong demo. Health endpoint chỉ phục vụ healthcheck; cổng host bind loopback. `PROCESSING_HAZELCAST_MEMBERS` trên host là `["localhost:5701"]`, container dùng `["hazelcast:5701"]`.

kafka-init tạo thêm topic `${PROCESSING_KAFKA_INTERACTION_TOPIC}` (mặc định bsky.enriched.interactions), sáu partition và retention bảy ngày như các topic raw. Mỗi message là một interaction, không phải một chunk 1.000.

Chạy hai lệnh `stream --checkpoint` và `stream-interactions --checkpoint` trong hai terminal container. Chúng dùng hai checkpoint root riêng, sink maxOffsetsPerTrigger=1.000. Producer retry native cấu hình bằng JSON `PROCESSING_KAFKA_PRODUCER_CONFIG` của kafka-python; ví dụ `{"retries":5,"retry_backoff_ms":200,"delivery_timeout_ms":120000}`. Không copy tên option có dấu chấm của Java/librdkafka vào client này. Sau delivery failure cuối cùng log/bỏ. CH urllib không có native retry. Không có phục hồi buffer RAM/SQLite.


## F. Chạy backend và dashboard cùng infra

App chạy bằng [docker-compose.app.yml](docker-compose.app.yml), gồm `frontend` (React/Nginx) và `backend` (Spring Boot). Backend dùng chung PostgreSQL của infra, bảng app/session nằm trong schema `app` và được Flyway quản lý khi khởi động. Không cần thêm database/container PostgreSQL cho app; Kafka, ClickHouse, Hazelcast và các lệnh pipeline ở trên vẫn chạy riêng.

### Khởi động

Chạy từ repository root, dùng `.env` hiện có theo mục B. Khởi động PostgreSQL trước để có sẵn database và network cho backend:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml up -d --wait postgres
docker compose --env-file .env -f infra/docker-compose.app.yml up -d --build --wait
docker compose --env-file .env -f infra/docker-compose.app.yml ps
```

| Thành phần | Địa chỉ mặc định | Cấu hình trong `.env` |
|---|---|---|
| Dashboard | http://localhost:3000; proxy `/api` sang backend | `DASHBOARD_PORT` |
| Backend API | http://localhost:8081 | `APP_BACKEND_PORT` |
| PostgreSQL cho app | `postgres:5432`, database `bluesky`, schema `app` | `APP_DB_DOCKER_URL`, `APP_DB_USERNAME`, `APP_DB_PASSWORD` |

Thông tin đăng nhập DB phải khớp PostgreSQL đang chạy; network dùng `APP_INFRA_NETWORK` (mặc định `infra_default`). App không yêu cầu Java/Node trên host khi chạy Docker.

`APP_ANALYTICS_MODE=live` (mặc định) cho backend đọc ClickHouse khi `APP_CLICKHOUSE_DOCKER_URL` (backend Docker) hoặc `APP_CLICKHOUSE_URL` (backend native) được đặt; nếu để trống, trang analytics báo nguồn chưa kết nối. Số liệu chỉ có khi pipeline đã ghi dữ liệu. `APP_ANALYTICS_MODE=fixture` hiển thị dữ liệu mẫu có nhãn, dùng cho test/e2e.

### Cập nhật, xem log và dừng app

Sau khi sửa code hoặc dependency, chạy lại lệnh `up -d --build --wait` ở trên để build và cập nhật app. Sau khi đổi biến môi trường backend, tạo lại riêng backend:

```powershell
docker compose --env-file .env -f infra/docker-compose.app.yml up -d --no-deps --build --wait backend
docker compose --env-file .env -f infra/docker-compose.app.yml logs --tail 100 -f frontend backend
```

Dừng app mà giữ infra và dữ liệu PostgreSQL:

```powershell
docker compose --env-file .env -f infra/docker-compose.app.yml stop frontend backend
```

Giữ nguyên named volume và `processing/data/` khi cập nhật; không dùng `down -v`. Việc khởi động app không chạy collector job, Spark stream hoặc backfill. Collector/processing vẫn chạy bằng các lệnh ở B–C; profile tools hiện tại trong Compose là `tools`.

Hướng dẫn chạy FE/BE độc lập hoặc native: [local runtime](../docs/app/local-runtime.md). Kiểm thử app dùng project riêng với PostgreSQL tạm, không dùng DB/volume demo; xem [hướng dẫn kiểm thử](../docs/app/verification.md) để chạy bộ kiểm tra hiện hành thay cho các lệnh theo từng feature cũ.
