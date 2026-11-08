# Tài Liệu Thiết Kế BlueskyPulse — Chạy Collector và Processing bằng Docker Compose

**Phiên bản:** 1.2.0

**Ngày cập nhật:** 2026-10-31

**Tác giả:** Nhóm BlueskyPulse

## Mục lục

- [Lịch sử thay đổi](#lịch-sử-thay-đổi)
- [A. Cách làm việc](#a-cách-làm-việc)
- [B. Build và chuẩn bị](#b-build-và-chuẩn-bị)
- [C. Chạy realtime](#c-chạy-realtime)
- [D. Terminal và dừng dịch vụ](#d-terminal-và-dừng-dịch-vụ)

## Lịch sử thay đổi

| Phiên bản | Ngày | Tác giả | Nội dung |
|---|---|---|---|
| 1.2.0 | 2026-10-31 | Nhóm BlueskyPulse | Thống nhất .env root cho nội suy Compose và cấu hình host; Kafka/ClickHouse dùng chung tên biến. |
| 1.1.0 | 2026-10-31 | Nhóm BlueskyPulse | Processing insert Silver trực tiếp ClickHouse; bổ sung migration và option checkpoint tùy chọn resume. |
| 1.0.0 | 2026-10-31 | Nhóm BlueskyPulse | Dùng Compose cho collector và processing trên Linux; VS Code/Git ở host, bỏ workflow Dev Container. |

## A. Cách làm việc

Mở repository bằng VS Code trên Windows như bình thường. Git và extension tiếp tục chạy trên host; collector và processing chạy trong hai container Linux riêng, khai báo tại [docker-compose.yml](docker-compose.yml). Không dùng Reopen in Container.

Các lệnh dưới đây chạy từ PowerShell tại repository root, với Docker Desktop ở chế độ Linux containers. Người dùng tự build và khởi động; cấu hình không tự chạy khi mở VS Code. Hai service ứng dụng có profile riêng, chỉ được bật khi được chọn rõ ràng. Container chạy `sleep infinity` để chờ; worker và stream chỉ chạy khi người dùng gọi command qua `exec`.

Source `collector/src` và `processing/src` được bind mount; sửa code rồi khởi động lại process/container để dùng thay đổi. Khi đổi dependency hoặc Dockerfile, build lại image. Python và dependency nằm trong từng container, không cài vào Python Windows. Collector giữ Dockerfile Python 3.11 hiện có; processing giữ Python 3.15, Java 25 và các lockfile/audit hiện có. Bước này không thêm debugger hay package mới, không tạo lockfile/audit mới cho collector.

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
| Kafka | Giữ nguyên `KAFKA_BOOTSTRAP`, `KAFKA_TOPIC_LIVE`, `KAFKA_TOPIC_BACKFILL`, `KAFKA_TOPIC_DLQ` của collector | Processing dùng lại tên biến có cùng ý nghĩa. Bootstrap nội bộ Docker giữ `kafka:9092`; không đổi Kafka listener, port hoặc topic initializer. |
| PostgreSQL | Giữ nguyên `POSTGRES_DSN` của collector | Giữ nguyên service PostgreSQL và DSN Docker của collector; không bổ sung bộ biến hoặc đổi hành vi collector. |
| ClickHouse | `CLICKHOUSE_URL`, `CLICKHOUSE_DB`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | Processing dùng chung tên và database/credentials; endpoint nội bộ giữ `http://clickhouse:8123` như trước. |
| Processing | `PROCESSING_*` cho paths, Spark, giới hạn batch/HTTP | Chỉ bổ sung option riêng của processing; cache Docker giữ `.cache/container` như trước. |

Collector giữ nguyên code, giá trị mặc định và cách đọc `.env` đã có. Chỉ đổi processing để đọc cùng `.env` root và dùng lại tên biến chung; không đọc `processing/.env`. Không thêm bộ biến `_DOCKER` riêng. Các địa chỉ nội bộ Docker khác địa chỉ host được giữ tại mapping Compose vốn có; việc gom env không thay đổi port hoặc cấu hình Kafka.

```powershell
docker compose --env-file .env -f infra/docker-compose.yml build collector processing
docker compose --env-file .env -f infra/docker-compose.yml up -d postgres kafka kafka-init clickhouse
docker compose --env-file .env -f infra/docker-compose.yml up -d collector processing
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector db migrate
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing prepare-kafka
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing init-clickhouse
```

Chờ PostgreSQL và Kafka sẵn sàng trước khi chạy migration. `prepare-kafka` tải/kiểm tra connector theo lockfile và chính sách audit đã có. Migration SQL của collector được copy vào image và mount tại `/app/migrations`.

Kiểm tra job đã có trước khi tạo job mới:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector job list
```

Nếu chưa có job phù hợp, tạo một lần:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector job create-realtime --name processing-realtime-create --collections app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost --kinds commit --operations create --topic bsky.raw.jetstream.live
```

Worker nhận job realtime đang chờ trong PostgreSQL; pause các job cũ không phù hợp trước khi demo. Không cần API key cho luồng realtime này.

## C. Chạy realtime

Tự chạy processing trước vì query mới mặc định đọc từ `latest`. Chờ query bắt đầu đọc Kafka, rồi chạy worker collector ở terminal khác. Log hiển thị ngay trong terminal đang chạy command:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec processing python -m bluesky_processing stream
```

```powershell
docker compose --env-file .env -f infra/docker-compose.yml exec collector bluesky-collector worker run --types realtime --concurrency 1
```

Collector kết nối `kafka:9092` và `postgres:5432`. Processing đọc topic `bsky.raw.jetstream.live`, xử lý micro-batch không có khoảng chờ trigger cố định, chỉ ghi raw Bronze Parquet và insert post đã chuẩn hóa vào ClickHouse. Mọi lần chạy đều lưu checkpoint. Mặc định `stream` tạo run mới từ latest; thêm `--checkpoint` để tiếp tục run gần nhất tại root mặc định, hoặc `--checkpoint data/checkpoints/demo` để override root. Không chạy hai query trên cùng root checkpoint; không dùng checkpoint Bronze/Silver của phiên bản cũ.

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

Đã kiểm tra cấu hình Compose và đường dẫn tĩnh. Chưa build/chạy image hoặc kiểm chứng end-to-end. Cấu hình F5 attach debugger không nằm trong bước Compose này.


## E. Backend và dashboard — app profile

Backend/dashboard đã có tài khoản, workspace và session PostgreSQL ở feature 02; UI phân tích vẫn hiển thị phần chưa triển khai. App dùng PostgreSQL schema app, chưa phụ thuộc Kafka/Spark/ClickHouse. Không cần cài Java/Node trên host.

Từ repository root, dùng `.env` hiện có (máy mới tạo từ `.env.example` theo mục B):

```powershell
docker compose --env-file .env -f infra/docker-compose.yml --profile app up -d --build backend dashboard
docker compose --env-file .env -f infra/docker-compose.yml ps backend dashboard
docker compose --env-file .env -f infra/docker-compose.yml logs --tail 100 backend dashboard
```

Mở http://localhost:3000. Backend chỉ có port nội bộ 8080, Nginx proxy `/api`. Dashboard chỉ bind `127.0.0.1`; Kafka UI hiện tại vẫn dùng cổng 8080 của host.

Đổi port trong PowerShell khi cần:

```powershell
$env:DASHBOARD_PORT="13000"
docker compose --env-file .env -f infra/docker-compose.yml --profile app up -d --build backend dashboard
Remove-Item Env:DASHBOARD_PORT
```

Chỉ dừng app, giữ các container dữ liệu/pipeline khác:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml stop dashboard backend
```

Mỗi service mới có healthcheck, restart policy và log rotation 10 MB × 3. `/api/v1/health` báo process backend hoạt động; `/healthz` báo Nginx hoạt động, không chứng minh pipeline hoặc DB sẵn sàng. Kiểm thử feature dùng project riêng, không dùng/xóa named volume hoặc checkpoint demo.

Các lệnh chạy test trong Docker:

```powershell
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test run --build --rm backend-tests
docker build --target test -t blueskypulse-dashboard:test dashboard
docker compose --env-file .env -f infra/docker-compose.yml config --quiet
```

Trạng thái build/kiểm chứng thực tế xem progress của [feature 02](../docs/features/02-account-workspace/0-idea.md); không xem hướng dẫn chạy là bằng chứng đã kiểm thử thành công.

Kiểm tra hồi quy proxy sau khi restart backend và đổi IP (Python 3 standard library + Docker CLI):

```powershell
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test up -d --build --wait backend dashboard
python3 infra/tests/test_app_runtime.py -v
```

Script chỉ tác động project kiểm thử cố định `blueskypulse-app-test`, dừng/khởi động backend test và giữ chỗ IP bằng container tạm rồi tự dọn container đó. Không chạy trên app/pipeline của nhóm. Sau kiểm tra, dừng và gỡ riêng backend/dashboard của project test khi không cần nữa.

## Feature 02: account/workspace metadata and isolated tests

Backend now depends on healthy PostgreSQL. `APP_DB_URL`, `APP_DB_USERNAME`, `APP_DB_PASSWORD` configure its JDBC datasource separately from Python DSNs. Default local URL ends with `?currentSchema=app`; Flyway owns only `app`, including session tables. Do not point a test command at the demo database. Secure cookies are controlled by `APP_SESSION_COOKIE_SECURE` (false for local HTTP).

From the repository root, run backend tests before runtime/browser checks; do not run both against the fixture simultaneously:

```sh
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test run --build --rm backend-tests
docker build --target test -t blueskypulse-dashboard:test dashboard
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test up -d --build --wait backend dashboard
```

Fixture UI is http://localhost:13000. Test PostgreSQL uses tmpfs, no host database port and no named demo volumes. Backend test image compiles tests at build time; its container command runs Maven verification. Runtime images remain independent. Sessions survive backend restart while the same PostgreSQL is running. Restarting the disposable PostgreSQL fixture can lose its tmpfs data; it is not the demo service.

After reviewing the fixture UI, clean up only this project:

```sh
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test --profile test down
```

No `down -v`, volume prune, collector replay or rollup rebuild is part of this workflow.

## Feature03 BR1

`APP_ANALYTICS_MODE=live` is the default and reports SOURCE_NOT_CONNECTED. Set `APP_ANALYTICS_MODE=fixture` explicitly on the backend to serve the marked BR1 demo. Fixture bounds are 2026-10-26 to 2026-11-02 UTC; default window is the last24 hours of those bounds, independent of the machine date. Synthetic posts never enter PG/ClickHouse, and pipeline binding stays pending. No live adapter is implemented yet.


## Bổ sung: runtime bluesky / infra — 07/11/2026

Các mục phía trên được giữ nguyên. Phần bổ sung này mô tả cấu hình và lệnh chạy hiện hành sau khi tách FE, BE, DB.

The latest user decision separates FE, BE and DB for debugging. Group **bluesky** is the app; group **infra** is the data plane. Root compose.yml includes docker-compose.app.yml; infra/docker-compose.yml defines the data plane.

### App (three containers)

```sh
# repository root
docker compose up -d --build --wait
docker compose ps
docker compose logs -f frontend
docker compose logs -f backend
docker compose logs -f db
```

Frontend serves port3000; backend and app PostgreSQL are private to the project network. FE proxies /api to backend with dynamic DNS and an8s read timeout (DB timeout5s). Missing API/assets do not fall back to SPA HTML. Backend uses Flyway schema app and JDBC sessions, PBKDF2/CSRF/workspace permissions as before.

DB data persists in bluesky_app-postgres. APP_POSTGRES_PASSWORD sets its local password (defaultbluesky); retain it across restarts. APP_ANALYTICS_MODE=fixture shows explicitly marked synthetic data, live returns source-not-connected. No Redis is needed.

```sh
docker compose restart frontend
docker compose restart backend
docker compose exec db psql -U bluesky -d bluesky
```

### Data infrastructure and flow

One helper starts both groups:

```sh
./infra/up.sh
```

It starts PG/Kafka/ClickHouse, runs kafka-init once with --rm/if-not-exists, starts the tools profile, then the app. Or control data services independently:

```sh
docker compose --env-file .env -f infra/docker-compose.yml up -d --wait postgres kafka clickhouse
docker compose --env-file .env -f infra/docker-compose.yml --profile init run --rm --no-deps kafka-init
docker compose --env-file .env -f infra/docker-compose.yml --profile tools up -d collector processing kafka-ui
```

- Kafka UI http://localhost:8080: raw topics/partitions.
- ClickHouse HTTP http://localhost:8123: stored normalized/rollup data.
- Pipeline PostgreSQL localhost5432: jobs/dictionaries, separate from the app DB.
- Processing Bronze/checkpoints remain under processing/data.

```sh
docker compose --env-file .env -f infra/docker-compose.yml --profile tools logs -f collector
docker compose --env-file .env -f infra/docker-compose.yml --profile tools logs -f processing
docker compose --env-file .env -f infra/docker-compose.yml logs -f kafka clickhouse postgres
docker compose --env-file .env -f infra/docker-compose.yml exec clickhouse sh -c 'clickhouse-client --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" --database "$CLICKHOUSE_DB" --query "SELECT count() FROM post_changes"'
```

Collector and processing use sleep infinity so container startup does not create jobs, consume/replay Kafka or rebuild rollups. To run actual collection/processing, use the CLI workflow in collector/README.md and processing/README.md, substituting this Compose file. Inspect existing job/checkpoint/offset state before starting. No live job was started during this migration. UI3000 remains fixture until a scoped live adapter is implemented.

### What was optimized / what stays separate

- Kafka init is a temporary task, not a persistent extra container. Tools are optional via profile; starting just app needs no data services. Kafka heap is bounded256–512MB; app FE128MB/BE768MB/DB256MB with log rotation.
- Keep Kafka and ClickHouse separate because they are independent stateful stores. Keep collector and processing separate because logs, retry and Spark restart should be independent. Combining them under one supervisor would reduce visible container count while coupling failures and not removing compute work.
- Keep app DB separate from pipeline DB for lifecycle/log isolation. A shared PG server with two databases could save one container, but app/pipeline restarts would be coupled; it is not selected for the current debugging requirement.

### Test

```sh
docker buildx build --load --target test -t bluesky-backend:test backend
docker compose --env-file .env -f infra/docker-compose.test.yml run --rm backend-tests
docker buildx build --load --target test -t bluesky-frontend:test dashboard
docker compose --env-file .env -f infra/docker-compose.test.yml --profile runtime up -d --no-build --wait db backend frontend
python3 infra/tests/test_split_runtime.py --browser-tools /private/tmp/blueskypulse-browser
docker compose --env-file .env -f infra/docker-compose.test.yml --profile runtime --profile test down
```

Tests use bluesky-test with a PostgreSQL tmpfs and no host ports; they never point at app/infra data. Browser tooling is Playwright1.56.1 in the supplied tools directory, image pinned in runner. See verification for actual runs. Old monolith/PG-Nginx runners target older topology and are historical.

### Data safety and history

H2 was frozen and copied to private data/backups/split-runtime, then all eight tables exported and imported transactionally into new app PG. Counts/password/original workspace were verified. H2 volumes including infra_application-data, the earlier PG backups, infra_postgres-data/infra_kafka-data/infra_clickhouse-data and processing checkpoints remain. No volume prune/delete, replay/backfill or rollup rebuild was performed. Do not use down -v for app/data upgrades.


## 2026-11-08 — Watchlist analytics acceptance (Feature 05)

The current split-runtime coordinator is `infra/tests/test_watchlist_runtime.py`. Start the disposable runtime with `docker compose --env-file .env -f infra/docker-compose.test.yml --profile runtime up -d --build --wait db backend frontend`, then run the coordinator with `--docker-config`, `--docker-host` and `--browser-tools` paths for your machine. Browser tooling must provide Playwright 1.56.1 from `/tools/package.json`.

The coordinator checks fixed project/service labels, no published ports, no persistent mounts, and tmpfs PostgreSQL before changing test-user overrides, fixture/live mode, restarting the test backend, or pausing the test DB. It cleans only the `bluesky-test` runtime afterward, without deleting volumes. Older runners above describe earlier topology; retain them as history. Feature 05 verification and screenshots are in `docs/features/05-watchlist-analytics/4-verification.md` and its `evidence/` directory. No main app or data-pipeline deployment is part of this test command.


## 2026-11-08 — Top posts acceptance (Feature06)

Start isolated test runtime with `docker compose --env-file .env -f infra/docker-compose.test.yml -p bluesky-test --profile runtime up -d --build --wait db backend frontend`, then run `python3 infra/tests/test_top_posts_runtime.py --docker-config <config-dir> --docker-host <socket> --browser-tools <playwright-tools-dir>`. Use existing Playwright1.56.1 tooling and matching image. The runner verifies fixed project labels/no host ports/no persistent mounts/tmpfs DB, checks oracle and real synthetic-user overrides, switches test source mode, restarts test BE and pauses/unpauses test DB, then cleans only that test project without volume deletion.

Top posts and Watchlist coordinators now wait for health through the frontend proxy after backend recreation/restart; direct backend health can become ready before Nginx recovers its upstream. Tests sharing bluesky-test must run serially. Full test results and limits are in docs/features/06-top-posts/4-verification.md (local docs). No main deployment or live data adapter is part of this command.


## 2026-11-08 — Languages acceptance (Feature07)

Start the current disposable runtime and run the Languages coordinator:

```sh
docker compose --env-file .env -f infra/docker-compose.test.yml -p bluesky-test --profile runtime up -d --build --wait db backend frontend
python3 infra/tests/test_language_runtime.py --docker-config <config-dir> --docker-host <socket> --browser-tools <playwright-tools-dir>
```

The coordinator explicitly selects `language-analytics.mjs --acceptance`; running the browser script without that flag retains the smaller implementation preview. Acceptance checks the exact two-hour/default-day language oracle, whole-window distincts/ratios, unknown share before selected-language filtering, clipped aligned buckets, supported all-scope hashtags and explicit topic restrictions. It also exercises delayed responses, field errors/retry, real test-user permission overrides, fixture/live mode, test-backend restart, test-DB pause/recovery, logout and a second account.

The fixed `bluesky-test` project must have no published host ports or persistent mounts; PostgreSQL must use tmpfs. These guards run before test-only mutations. Recovery readiness is checked through frontend Nginx. The runner cleans only this disposable project without `-v`; main app/data containers and volumes are preserved. Run all coordinators sharing this project serially. Playwright1.56.1 must be available from the supplied tools directory. Current results, logs and screenshots are recorded locally in `docs/features/07-language-analytics/4-verification.md` and `evidence/`; no live ClickHouse adapter or main deployment is included.
