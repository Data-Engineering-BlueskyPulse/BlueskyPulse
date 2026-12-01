# BlueskyPulse

BlueskyPulse là dự án data engineering thu thập sự kiện realtime từ mạng xã hội Bluesky, chuẩn hóa và tổng hợp dữ liệu để phục vụ dashboard phân tích (topic, hashtag, watchlist, bài nổi bật, ngôn ngữ, tác giả, khung giờ hoạt động).

Luồng dữ liệu chính:

```text
Bluesky Jetstream → collector → Kafka → processing (Spark + Hazelcast) → ClickHouse → backend (Spring Boot) → dashboard (React)
                                  └────→ counter ─────────────────────→ ClickHouse → Grafana (đối soát số liệu)
```

| Thư mục | Nội dung |
|---|---|
| `collector/` | Thu thập sự kiện từ Jetstream, đẩy vào Kafka. |
| `processing/` | Spark stream chuẩn hóa, enrich metadata bài viết, ghi ClickHouse. |
| `counter/` | Consumer độc lập đếm sự kiện raw để đối soát với processing. |
| `clickhouse/` | Migration bảng, materialized view và câu query phân tích. |
| `backend/` | Spring Boot API, tài khoản/workspace, đọc ClickHouse. |
| `dashboard/` | Giao diện React. |
| `infra/` | Docker Compose, script khởi động, cấu hình Grafana. |
| `docs/` | Tài liệu thiết kế chi tiết. |

## Chạy dự án (pipeline đầy đủ + counter)

Hướng dẫn dưới đây là một lần chạy mới hoàn toàn trên máy chưa có dữ liệu. Tất cả lệnh chạy trên host, tại thư mục gốc repo. Cần Docker (Docker Desktop/OrbStack/Docker Engine) có Compose, `python3` và kết nối mạng.

### 1. Tạo file cấu hình

```sh
[ -f .env ] || cp .env.example .env
```

Giữ `PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED=true` (mặc định trong `.env.example`) để Grafana có số liệu đối soát.

> Máy đã từng chạy và muốn làm lại từ đầu: lệnh dưới đây **xóa toàn bộ dữ liệu** (PostgreSQL, Kafka, ClickHouse, Grafana và checkpoint Spark), không khôi phục được.
>
> ```sh
> docker compose --env-file .env -f infra/docker-compose.app.yml down
> docker compose --env-file .env -f infra/docker-compose.yml --profile tools --profile pipeline --profile observability down -v
> rm -rf processing/data/checkpoints
> ```

### 2. Build image và khởi động hạ tầng

```sh
docker compose --env-file .env -f infra/docker-compose.yml --profile tools build collector processing counter
docker compose --env-file .env -f infra/docker-compose.yml up -d --wait postgres kafka clickhouse hazelcast
docker compose --env-file .env -f infra/docker-compose.yml --profile init run --rm --no-deps kafka-init
```

### 3. Khởi tạo schema (chỉ lần đầu)

```sh
DC="docker compose --env-file .env -f infra/docker-compose.yml --profile tools"
$DC run --rm --no-deps collector bluesky-collector db migrate
$DC run --rm --no-deps processing python -m bluesky_processing init-postgres
$DC run --rm --no-deps processing python -m bluesky_processing init-clickhouse
$DC run --rm --no-deps processing python -m bluesky_processing prepare-kafka
```

### 4. Tạo tài khoản ClickHouse chỉ đọc cho backend (chỉ lần đầu)

```sh
APP_PASSWORD_SHA256=$(python3 -c 'import getpass,hashlib; p=getpass.getpass("App ClickHouse password (20+ chars): "); assert len(p)>=20; print(hashlib.sha256(p.encode()).hexdigest())')
: "${APP_PASSWORD_SHA256:?Password hash is required}"
docker compose --env-file .env -f infra/docker-compose.yml exec -T \
  -e "APP_PASSWORD_SHA256=$APP_PASSWORD_SHA256" clickhouse sh -c \
  'exec clickhouse-client --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" --param_password_sha256="$APP_PASSWORD_SHA256" --multiquery' \
  < clickhouse/access/001_app_readonly_user.sql
unset APP_PASSWORD_SHA256
```

Điền vào `.env` (không commit file này):

```dotenv
APP_CLICKHOUSE_USER=bluesky_app
APP_CLICKHOUSE_PASSWORD=<mật khẩu vừa nhập>
```

### 5. Tạo job thu thập realtime (chỉ lần đầu)

```sh
docker compose --env-file .env -f infra/docker-compose.yml --profile tools run --rm --no-deps collector \
  bluesky-collector job create-realtime --name realtime-default \
  --collections app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost \
  --kinds commit --operations create --topic bsky.raw.jetstream.live
```

Kiểm tra bằng `bluesky-collector job list` (cùng tiền tố lệnh trên). Mỗi lần chạy lại không cần tạo job mới.

### 6. Khởi động toàn bộ

```sh
./infra/up.sh --full
```

Script này bật hạ tầng, áp migration ClickHouse, gắn materialized view đối soát, chạy `processing-stream`, `processing-sink`, `collector-worker`, `counter-worker`, Grafana, rồi build và chạy backend + dashboard.

Mở dashboard, đăng ký tài khoản và tạo workspace. Dữ liệu xuất hiện sau khi pipeline chạy được một lúc.

### Theo dõi và dừng

```sh
# Trạng thái và log pipeline
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline ps -a
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline logs -f --tail 100 collector-worker processing-stream processing-sink counter-worker

# Log app
docker compose --env-file .env -f infra/docker-compose.app.yml logs -f --tail 100 backend frontend

# Dừng (giữ dữ liệu): collector trước, sau đó processing và counter, cuối cùng app
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline stop collector-worker
docker compose --env-file .env -f infra/docker-compose.yml --profile pipeline stop processing-stream processing-sink counter-worker
docker compose --env-file .env -f infra/docker-compose.app.yml stop frontend backend
```

Lần sau chỉ cần `./infra/up.sh --full`: stream tiếp tục từ checkpoint cũ. Không dùng `down -v` nếu muốn giữ dữ liệu.

## Đường dẫn localhost

| Dịch vụ | Địa chỉ | Ghi chú |
|---|---|---|
| Dashboard | <http://localhost:3000> | `DASHBOARD_PORT` |
| Backend API | <http://localhost:8081> | `APP_BACKEND_PORT`; health: <http://localhost:8081/actuator/health> |
| Grafana | <http://localhost:3001> | `GRAFANA_PORT`; đăng nhập `admin` / `admin` (đổi trong `.env`) |
| Kafka UI | <http://localhost:8080> | |
| ClickHouse HTTP | <http://localhost:8123> | Giao diện SQL: <http://localhost:8123/play> |
| Kafka (từ host) | `localhost:9094` | Trong Docker: `kafka:9092` |
| PostgreSQL | `localhost:5432` | DB/user/password: `bluesky` |
| Hazelcast | `localhost:5701` | |

## Tài liệu thêm

- Thiết kế hệ thống: [`docs/`](docs/)
- Thiết kế counter: [`docs/counter_design_vi.md`](docs/counter_design_vi.md)
- Runbook và kiểm thử app: [`docs/app/README.md`](docs/app/README.md), [`docs/app/verification.md`](docs/app/verification.md)
- Phát triển native trên macOS (`./app.sh`): [`docs/app/macos-development.md`](docs/app/macos-development.md)
- Hạ tầng Compose: [`infra/README.md`](infra/README.md)
