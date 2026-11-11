# BlueskyPulse

BlueskyPulse is a data engineering project for collecting Bluesky events, normalizing them, building analytical rollups, and serving business requirements BR1-BR6.

## Repository layout

- `docs/` - design documents for the data plane and business requirements.
- `infra/` - local infrastructure for Kafka, ClickHouse, PostgreSQL, Hazelcast, and Spark.
- `collector/` - Python Jetstream ingestion and sample backfill.
- `processing/` - PySpark streams, raw Bronze Parquet, Hazelcast/AppView enrichment, and ClickHouse loading.
- `clickhouse/` - numbered DDL migrations and BR1-BR6 materialized views.
- `backend/` - Spring Boot API, alert worker, and PostgreSQL schema.
- `dashboard/` - frontend application.
- `contracts/` - shared normalized-record schemas and examples.

## Current status

The collector/processing data path and ClickHouse rollups/queries are implemented alongside the design documents. Processing uses Spark for raw Kafka and an enriched-interaction Kafka sink, Hazelcast for post metadata, and an in-memory AppView miss buffer. AppView and final publish/interaction-insert failures follow the documented demo drop policy; Kafka publishing uses configurable native retries. Backend API/UI remain separate work. See [runtime verification and limits](processing/README.md).

## Shared environment configuration

Use only the repository-root `.env`, copied from [.env.example](.env.example) if missing. Collector and processing use the same Kafka and ClickHouse variable names; processing-only options retain the `PROCESSING_` prefix.

Run Compose from the repository root with an explicit interpolation file:

```powershell
docker compose --env-file .env -f infra/docker-compose.yml up -d processing
```

Compose injects only each service's `environment` mapping; it does not mount the root `.env` into containers. Host commands read the same root file. See [the host/Docker variable mapping](infra/README.md#b-build-và-chuẩn-bị) for endpoint differences.

## Design references

Read the documents in `docs/` in order: overview, ingestion, processing, and serving.


## Bổ sung: runtime bluesky / infra — 07/11/2026

Các mục phía trên được giữ nguyên. Phần bổ sung này mô tả cấu hình và lệnh chạy hiện hành sau khi tách FE, BE, DB.

### Run and trace

Create .env from .env.example only if missing. From root:

```sh
docker compose up -d --build --wait
```

This starts project **bluesky** with three containers: frontend (http://localhost:3000), backend (internal8080), db (PostgreSQL, no host DB port). View each log independently:

```sh
docker compose logs -f frontend
docker compose logs -f backend
docker compose logs -f db
```

To start both app and the preserved data infrastructure in their own groups with one command:

```sh
./infra/up.sh
```

Project **infra** contains Kafka, ClickHouse, pipeline PostgreSQL and optional collector/processing/Kafka UI tools. Kafka UI: http://localhost:8080; ClickHouse HTTP: http://localhost:8123. The tooling containers are shells (sleep infinity), not automatically active collectors/streams. No replay/backfill is performed by startup.

The dashboard currently shows marked BR1 fixture data. It does not yet read the shared live ClickHouse source. Data-source isolation/live integration remains the next data milestone.

See [runtime/flow/log guide](infra/README.md), [latest split verification](docs/features/03b-split-runtime/verification.md), backend/ and dashboard/. Prior single-container/H2 documentation is superseded by this split runtime. Existing H2 backups/volumes and infra checkpoints are preserved.


## Current application team guide

See the [English application runbook and verification guide](docs/app/README.md) for the current split Docker runtime, test commands and milestone limitations. Earlier sections remain historical context.


## Rebuild the app after code updates

If the UI still shows an older version after updating the code, rebuild and recreate the frontend and backend containers. Run this from a terminal on the host machine, in the repository root, with Docker running and the app database already started:

```sh
docker compose --env-file .env \
  -f infra/docker-compose.app.yml \
  up -d --no-deps --build --wait backend frontend
```

This rebuilds the FE/BE images and updates their containers. The database container, database volumes and separate data infrastructure remain in place. A container restart alone reuses its existing image and does not build updated source code.

After the command succeeds, reload <http://localhost:3000>. If the browser still displays the previous UI, perform a hard refresh. The command runs on the host, rather than in a container's Exec terminal: the runtime containers contain compiled assets and the application JAR, without the source/build tools needed to rebuild them.

## macOS local development and shared PostgreSQL — 2026-11-10

FE and BE can each run natively or in Docker. Start with the [macOS setup/debug guide](docs/app/macos-development.md). Use `./app.sh db-up`, then `./app.sh be-local` and `./app.sh fe-local` in separate terminals; or use `./app.sh be-docker` / `./app.sh fe-docker`. The one persistent PostgreSQL now belongs to infra; application tables stay in schema `app`. This supersedes the earlier separate app-DB topology. Old app storage is preserved for rollback; test databases remain isolated.

## Hướng dẫn chạy app và pipeline live hiện hành — 2026-11-11

Phần này cập nhật các đoạn lịch sử phía trên: backend Spring Boot và dashboard React đã có, app dùng PostgreSQL chung của project `infra` (schema `app`), và đã có adapter đọc ClickHouse thật. Project app là `blueskyapp`, gồm `backend` và `frontend`. Frontend gọi API backend; backend dùng tài khoản ClickHouse chỉ đọc.

### 1. Chuẩn bị và chạy app

Cần Docker Engine/Docker Desktop/OrbStack đang chạy, Docker Compose và mạng để tải image/dependency. Chạy các lệnh trên host, từ thư mục gốc repo. Chạy toàn bộ bằng Docker không cần cài Java/Node trên host.

```sh
# Chỉ tạo nếu chưa có; giữ nguyên .env và thông tin DB hiện hữu.
[ -f .env ] || cp .env.example .env

docker compose --env-file .env -f infra/docker-compose.yml up -d --wait postgres
docker compose --env-file .env -f infra/docker-compose.app.yml up -d --build --wait backend frontend
docker compose --env-file .env -f infra/docker-compose.app.yml ps
```

Mở <http://localhost:3000>, đăng ký/đăng nhập, tạo workspace và hoàn tất hoặc bỏ qua viewing preferences. Người tạo workspace có quyền Admin. Backend mặc định ở <http://localhost:8081>; cổng có thể đổi trong `.env`. Với DB đã có, giữ đúng `APP_DB_USERNAME`, `APP_DB_PASSWORD` và `APP_DB_DOCKER_URL`; Flyway quản lý migration schema app khi backend khởi động.

`APP_ANALYTICS_MODE=fixture` dùng dữ liệu mẫu có nhãn, không cần chạy pipeline. Muốn đọc dữ liệu thật thì tiếp tục bước 2. App live vẫn xem được dữ liệu đã lưu khi pipeline dừng; điều đó không chứng minh dữ liệu đang được cập nhật.

### 2. Kết nối app với ClickHouse thật

Khởi động ClickHouse:

```sh
docker compose --env-file .env -f infra/docker-compose.yml up -d --wait clickhouse
```

Nếu chưa có tài khoản `bluesky_app`, tạo theo [hướng dẫn tài khoản chỉ đọc](clickhouse/access/README.md). Có thể dùng client trong container, không cần cài `clickhouse-client` trên host. Với database mặc định `bluesky`, chạy từ root:

```sh
APP_PASSWORD_SHA256=$(python3 -c 'import getpass,hashlib; p=getpass.getpass("New app ClickHouse password (20+ characters): "); assert len(p)>=20; print(hashlib.sha256(p.encode()).hexdigest())')

# Chỉ chạy tiếp khi bước trên thành công và biến hash không rỗng.
: "${APP_PASSWORD_SHA256:?Password hash is required}"
docker compose --env-file .env -f infra/docker-compose.yml exec -T \
  -e "APP_PASSWORD_SHA256=$APP_PASSWORD_SHA256" clickhouse sh -c \
  'exec clickhouse-client --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" --param_password_sha256="$APP_PASSWORD_SHA256" --multiquery' \
  < clickhouse/access/001_app_readonly_user.sql
unset APP_PASSWORD_SHA256
```

Lưu mật khẩu vừa chọn trong password manager. Script giữ nguyên mật khẩu của user đã tồn tại; chạy lại không phải thao tác đổi mật khẩu. Script cấp quyền cho `bluesky.*`; nếu dùng database khác, cần điều chỉnh phạm vi quyền tương ứng trước khi chạy.

Sửa các biến sau trong `.env` hiện có, giữ secret ngoài commit:

```dotenv
APP_ANALYTICS_MODE=live
APP_CLICKHOUSE_DOCKER_URL=http://clickhouse:8123
APP_CLICKHOUSE_URL=http://localhost:8123
APP_CLICKHOUSE_DB=bluesky
APP_CLICKHOUSE_USER=bluesky_app
# Điền mật khẩu gốc vừa chọn vào APP_CLICKHOUSE_PASSWORD.
```

`APP_CLICKHOUSE_DOCKER_URL` dành cho backend Docker; `APP_CLICKHOUSE_URL` dành cho backend native. `CLICKHOUSE_USER`/`CLICKHOUSE_PASSWORD` của processing vẫn phải có quyền ghi; không thay chúng bằng user chỉ đọc của app. Shell đang export biến cùng tên sẽ ưu tiên hơn `.env`; bỏ export cũ nếu cấu hình không khớp.

Tạo lại backend để nhận môi trường mới; `restart` đơn thuần không cập nhật biến môi trường:

```sh
APP_ANALYTICS_MODE=live docker compose --env-file .env -f infra/docker-compose.app.yml \
  up -d --no-deps --build --force-recreate --wait backend frontend
```

Sau đăng nhập và chọn workspace, xem request `/api/v1/analytics/meta` trong Network của trình duyệt: phải có `meta.source_mode="live"`, `meta.fixture_id=null`, `data.available=true`. Chỉ riêng `available=true` chưa phân biệt live với fixture. `meta.last_updated_at` là giờ tạo response, không phải giờ bài mới nhất đi vào pipeline. Khi ClickHouse chưa có dữ liệu, cần chạy luồng ở bước 3–5 để kiểm chứng nội dung.

### 3. Chuẩn bị một luồng pipeline mới

App đã có Overview, Topics & hashtags, Watchlist, Top posts, Languages, Authors, Activity hours và Management, cùng account/workspace/member/role/preferences. Luồng live bài đăng → topic → app đã được kiểm chứng. Collector hiện gửi batch khi đủ 50 sự kiện hoặc sau khoảng 1 giây, đồng thời flush khi dừng bằng SIGTERM/Ctrl+C. Chạy liên tục vẫn cần lưu ý: Activity hours chưa công bố trung bình/xếp hạng live khi thiếu coverage; Management lưu cấu hình chưa đồng nghĩa batch đã áp dụng. Danh mục dùng chung pipeline, không phải dữ liệu cấu hình riêng từng workspace.

Một luồng mới dùng **topic raw mới + topic enriched mới + checkpoint root mới**. Giữ checkpoint v5 cũ nguyên trạng; không đổi số version trong manifest và không xóa checkpoint để vượt lỗi. Tạo checkpoint sink mới trên topic enriched cũ có thể đọc lại interaction và ghi trùng dữ liệu. Thêm topic/hashtag mới cũng không tự backfill lịch sử.

Ví dụ dưới đây dùng session `live-20261111b`; chọn suffix chưa từng dùng, rồi ghi các giá trị tương ứng vào `.env` để những lần restart sau vẫn dùng đúng cấu hình:

```dotenv
KAFKA_TOPIC_LIVE=bsky.raw.live-20261111b
PROCESSING_KAFKA_INTERACTION_TOPIC=bsky.enriched.live-20261111b
PROCESSING_CHECKPOINT_DIR=data/checkpoints/live-20261111b
PROCESSING_ENRICHMENT_MAX_URIS=25
PROCESSING_ENRICHMENT_MAX_ROWS=1000
```

Root tương đối tính từ thư mục `processing/`. Hai service tự tạo root con `processing-live` và `interaction-sink`, đều dùng manifest version 6 hiện hành. Khi resume cùng luồng, giữ nguyên cả topic, checkpoint và cấu hình nguồn/đích. Đổi session chỉ áp dụng cho lượt mới, không phải cách restart thường ngày. Lượt smoke test cũ dùng root `source`/`sink` riêng nên không tự khớp hai root mặc định này; không dùng ví dụ tạo mới để thay cho resume lượt đó.

Khởi động dependency và build image:

```sh
docker compose --env-file .env -f infra/docker-compose.yml up -d --wait postgres kafka clickhouse hazelcast
docker compose --env-file .env -f infra/docker-compose.yml --profile tools build collector processing
```

Lần đầu trên môi trường mới, khởi tạo schema; môi trường đã có schema thì không cần chạy lại các bước init dưới đây:

```sh
docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps collector bluesky-collector db migrate
docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps processing python -m bluesky_processing init-postgres
docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps processing python -m bluesky_processing init-clickhouse
```

Nếu DB đã có danh mục nhưng chưa có bảng `pipeline_heartbeat`, chạy riêng lệnh `init-postgres` ở trên để bổ sung bảng; lệnh giữ dữ liệu danh mục hiện có.

Chuẩn bị dependency Kafka của Spark:

```sh
docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps processing python -m bluesky_processing prepare-kafka
```

Tạo đúng hai topic mới đã chọn ở trên, chỉ một lần. Nếu topic đã tồn tại hoặc lệnh lỗi, dừng kiểm tra trước khi tiếp tục; không dùng lại một topic có lịch sử như thể nó là lượt mới:

```sh
for BP_TOPIC in bsky.raw.live-20261111b bsky.enriched.live-20261111b; do
  docker compose --env-file .env -f infra/docker-compose.yml exec -T kafka \
    /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 \
    --create --topic "$BP_TOPIC" --partitions 6 --replication-factor 1 \
    --config retention.ms=604800000 --config max.message.bytes=8388608 || break
done
```

### 4. Cấu hình bài test, job và service chạy nền

Trong Management, tạo topic ID `live_smoke_20261111b`, tên `Live smoke test`, keyword `bplive20261111b`, bật enabled. Có thể thêm tracked hashtag `bplive20261111b` và watchlist dùng cùng keyword. Với ô nhập chip, nhấn Enter trước Save. Cấu hình trước khi khởi động stream và đăng bài; hashtag chỉ được giữ theo snapshot và khoảng hiệu lực.

Dùng tài khoản Bluesky thật của người đăng bài test. Collector đọc sự kiện công khai không cần đăng nhập; DID dùng để lọc đúng tài khoản. Thay handle dưới đây, không có ký tự `@`:

```sh
BP_HANDLE='your-handle.bsky.social'
BP_DID=$(curl -fsS --get 'https://bsky.social/xrpc/com.atproto.identity.resolveHandle' \
  --data-urlencode "handle=$BP_HANDLE" | python3 -c 'import json,sys; print(json.load(sys.stdin)["did"])')
printf '%s\n' "$BP_DID"
```

Chỉ tiếp tục khi kết quả là DID đúng tài khoản. Dừng các worker/stream chạy tay trước khi chuyển sang service nền; không chạy hai stream trên cùng checkpoint. Kiểm tra job hiện có và pause từng job cũ không dùng bằng `job pause <id>`; worker có thể nhận bất kỳ job realtime đủ điều kiện, không chỉ job mới:

```sh
docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps collector bluesky-collector job list

# Chỉ tạo một job cho session này; lưu ID được trả về.
docker compose --env-file .env -f infra/docker-compose.yml run --rm --no-deps collector \
  bluesky-collector job create-realtime --name live-20261111b \
  --dids "${BP_DID:?Resolve the test account DID first}" \
  --collections app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost \
  --kinds commit --operations create --topic bsky.raw.live-20261111b
```

Bật hai stream, kiểm tra log có `query_id`, không có exception. Lần đầu cho source khoảng 20 giây khởi tạo offset trên topic rỗng rồi mới bật collector:

```sh
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline up -d processing-stream processing-sink
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline logs --tail 80 processing-stream processing-sink

# Sau khi hai query sẵn sàng:
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline up -d collector-worker
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline logs --tail 80 collector-worker
```

Đăng bài mới từ đúng tài khoản sau khi collector kết nối:

```text
Live pipeline test bplive20261111b #bplive20261111b
```

Collector tự gửi batch sau khoảng 1 giây khi nguồn ít sự kiện; không cần dừng worker để bài được gửi. Spark, mạng và metadata cache của app có thể làm thời gian hiển thị dài hơn. Khi dừng bình thường bằng SIGTERM/Ctrl+C, collector flush batch còn lại trước khi thoát. Kill cưỡng bức hoặc máy sập vẫn có thể làm mất phần RAM chưa gửi.

Collector có restart policy `unless-stopped`; hai stream là `on-failure:5`. Việc `stop` chủ động không tự khởi động lại container.

### 5. Xác nhận dữ liệu lên app, xem log và resume

Tìm bài trong ClickHouse bằng cột `text_raw`:

```sh
docker compose --env-file .env -f infra/docker-compose.yml exec -T clickhouse sh -c \
  'exec clickhouse-client --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" --database "$CLICKHOUSE_DB" --query "$1"' sh \
  "SELECT record_uri,event_time,text_raw,topic_ids,hashtags FROM post_changes WHERE position(text_raw,'bplive20261111b') > 0 ORDER BY event_time DESC LIMIT 5 FORMAT Vertical"
```

Có dòng đúng `record_uri`, nội dung và `topic_ids` là bài đã qua collector → Kafka → processing → ClickHouse. Không in dòng nào nghĩa là chưa có bài khớp, không phải lệnh hỏng. `event_time` lưu UTC; giờ Việt Nam cộng 7 giờ. `hashtags=[]` có thể do chưa bật hashtag đúng thời điểm hiệu lực, không có nghĩa toàn bộ bài bị mất.

Đợi khoảng 30 giây để metadata cache cập nhật, reload app, vào Topics & hashtags, chọn `Live smoke test` và khoảng thời gian chứa bài, Apply rồi mở evidence. Đối chiếu cùng URI/link bài và metadata `source_mode=live` để xác nhận đầy đủ tới giao diện. Cửa sổ mặc định bám mốc dữ liệu đã lưu nên có thể cần chọn lại khoảng giờ. Bài tự đăng chỉ kiểm chứng luồng bài/topic; like/repost/enrichment và các trang analytics khác cần lượt test riêng, lưu ý job chỉ thu hoạt động của DID đã chọn.

Lệnh theo dõi:

```sh
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline ps -a
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline logs --tail 100 -f collector-worker processing-stream processing-sink
docker compose --env-file .env -f infra/docker-compose.app.yml logs --tail 100 -f backend frontend
```

Dừng theo thứ tự collector trước, để source xử lý xong rồi mới dừng source; để sink xử lý hết topic enriched rồi dừng sink. Dừng app riêng khi cần:

```sh
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline stop collector-worker
# Chờ source xử lý hết dữ liệu, theo dõi log/offset.
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline stop processing-stream
# Chờ sink xử lý hết topic enriched.
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline stop processing-sink
docker compose --env-file .env -f infra/docker-compose.app.yml stop frontend backend
```

Lần sau dùng nguyên `.env`, topic và checkpoint của session này, bật lại hai stream rồi collector bằng lệnh bước 4; không tạo lại job/topic. Nếu đã pause job, dùng `bluesky-collector job resume <id>` trước khi chạy worker. Nếu chỉ đổi code, build lại image tương ứng rồi dùng `up -d --build` để cập nhật container. Giữ nguyên volume và `processing/data/`; không dùng `down -v` trên stack chính. Nếu gặp checkpoint không tương thích hoặc ClickHouse 252, dừng stream để điều tra, không reset offset, replay hay nâng giới hạn partition như một bước khởi động thông thường.

Nghiệm thu tự động dùng môi trường test riêng:

```sh
python3 infra/scripts/verify_app.py --suite full --output artifacts/app-verification/manual-full
```

Bộ kiểm tra trên không thay thế nghiệm thu live các trang analytics và form Management mới. Chi tiết kiểm thử: [verification guide](docs/app/verification.md); phát triển native/mixed Docker: [macOS guide](docs/app/macos-development.md).
