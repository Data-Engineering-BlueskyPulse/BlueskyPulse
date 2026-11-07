# Verification — single-container runtime (07/11/2026)

**ĐẠT trong phạm vi local ARM64/Chromium.** Feature03 + dark UI đã commit `1edc24b` trước tối ưu. Phần tối ưu là thay đổi tiếp theo trên App_Implement, chưa commit/push.

## Kết quả hiện tại

- Một container `infra-app` trong project `infra`, host `127.0.0.1:3000` → Spring8080. Không còn UI13000 hoặc port5432/8123/9094/8080 của stack cũ.
- React được build rồi copy vào Spring static trong root Dockerfile. Chỉ Java/non-root runtime; không có Nginx/Node/Maven runtime service riêng.
- DB app là H2 file trong volume `infra_application-data`; session JDBC, CSRF, PBKDF2 và workspace permissions giữ nguyên. Không dùng DB in-memory cho account/runtime; test Maven dùng H2 memory và browser dùng H2 file volume riêng.
- Đo tại thời điểm idle sau startup: **241.1MiB / 768MiB**, CPU xem mẫu đo trong runtime.json; đây là mẫu đo, không cam kết mức RAM cố định. Compose giới hạn1.5CPU/768MB, JVM heap70% container.

## Tests thực chạy trên source cuối

| Nhóm | Kết quả | Bằng chứng |
|---|---|---|
| Docker target test / Maven verify | **28 tests pass**, 0 failure/error/skip, gồm auth/session/concurrency/BR1/Flyway và SPA routing | `/private/tmp/bsp-monolith-final-be-tests.log` |
| Docker target frontend-test | **32 tests pass**, lint/typecheck/build pass | `/private/tmp/bsp-monolith-final-fe-tests.log` |
| Chromium browser | PASS register/login/create workspace, SPA deep link, BR1/evidence, CSRF403/logout401, dark mobile, recreate giữ data+session | [Browser result](evidence/browser.json), `/private/tmp/bsp-monolith-final-browser.log` |
| Import dữ liệu cũ | **40 account, 28 workspace**; password/workspace ID/active session giữ được | [Migration result](evidence/migration.json) |
| Final runtime / isolation | One app/port3000; old PG/Kafka/CH volumes vẫn tồn tại | [Runtime result](evidence/runtime.json) |
| Config / whitespace / review | Compose app/test/pipeline config quiet; diff check pass; read-only independent review không thấy blocker | Lượt tool07/11 |

Ảnh: [desktop](evidence/monolith-desktop.png), [mobile](evidence/monolith-mobile.png).

## Data migration và cutover

1. Backup PG pipeline và PG preview bằng pg_dump vào `data/backups/runtime-consolidation`; permissions folder0700/file0600, ngoài git/build context.
2. Export tám bảng app gồm user/workspace/membership/binding/overrides/audit/session/attributes. Pipeline PG chưa có app schema; nguồn app là PG preview.
3. Import một lần vào H2 rỗng bằng LocalDatabaseImport, transaction toàn bộ, đọc cột theo schema và chuyển UUID/timestamp/bytea sang kiểu H2. Container importer network none, không port, tạm chạy root để đọc private backup; sau khi kết thúc đặt lại volume owner10001 và xóa container importer. Normal app chạy non-root và không cấu hình import-file.
4. Browser trên project test riêng kiểm session còn hợp lệ sau force recreate app container với file DB volume. Không tạo dữ liệu test mới vào app-data chính.
5. Freeze app cũ; export snapshot cuối và đối chiếu tất cả business rows không thay đổi so với snapshot đã import. Backup PG cuối trước shutdown.
6. Bật app3000 dùng H2; kiểm mật khẩu cũ, đúng workspace ID, và cookie của một active session đã import trả200. Không ghi email/password/hash/cookie vào evidence.
7. Dừng/gỡ11 container app/pipeline cũ, dọn project browser test. Giữ `infra_postgres-data`, `infra_kafka-data`, `infra_clickhouse-data` và processing/data, không prune hoặc xóa volume. Chỉ app mới còn chạy.

## Lựa chọn và sửa trong quá trình thực hiện

- H2 thay vì SQLite để tiếp tục dùng JDBC transactions/Flyway/Spring Session embedded có sẵn hỗ trợ. App không có Redis/queue ở runtime hiện tại nên không thêm một queue RAM không được dùng. Kafka/Spark/CH source thuộc data milestone tương lai, tách sang Compose pipeline optional; không giả mô phỏng pipeline đó trong app.
- H2 migration dùng SQL standard timestamp with time zone/json/binary large object; PostgreSQL migration cũ được giữ nguyên nội dung trong vendor folder. Hai câu SQL test đổi sang portable update+select và tên cột sentinel_value, giữ nguyên các assertions nghiệp vụ.
- SPA test dùng HTTP thật để thực hiện welcome-page forward; MockMvc không tự dispatch forward nên bản test đầu nhận body rỗng dù status200. Missing assets/API không fallback HTML, API/Actuator vẫn được security guard bảo vệ.
- Root .dockerignore whitelist source cần build, bao gồm dashboard/public cho assets tương lai. Source .env/backups/data không vào context.
- Review minor còn lại: comment nguồn PostgreSQL trong H2 migration copy còn nguyên. Không sửa V1 đã migrate chỉ để đổi comment vì sẽ đổi Flyway checksum. Importer phải dùng offline/network-isolated không có writer, như cách đã thực hiện.

## Chạy lại

Từ root:

```sh
docker buildx build --load --target frontend-test -t blueskypulse-app:frontend-test .
docker buildx build --load --target test -t blueskypulse-app:test .
docker compose --env-file .env -f infra/docker-compose.test.yml up -d --build --wait
mkdir -p /private/tmp/blueskypulse-browser
docker run --rm -v /private/tmp/blueskypulse-browser:/tools -w /tools node:22-alpine npm install --no-save --package-lock=false playwright@1.56.1
python3 infra/tests/test_monolith_runtime.py --browser-tools /private/tmp/blueskypulse-browser
docker compose --env-file .env -f infra/docker-compose.test.yml down
```

Mac này thêm `--docker-config /private/tmp/blueskypulse-public-docker --docker-host unix:///Users/viet/.orbstack/run/docker.sock` vào Python runner. Browser image pin digest trong runner. Test project không publish host port và không mount volume chính.

Chưa kiểm AMD64/Windows/Safari/Firefox, crash/power-loss recovery, tải nhiều user, HTTPS deploy hoặc live analytics/data collection. Không còn test Postgres service outage/Nginx DNS trong kiến trúc mới vì hai service đó đã bỏ; thay bằng embedded DB/session, routing và recreate persistence tests. Không có test bị skip trong suites đã chạy; warning Mockito dynamic Java agent và npm deprecated packages là warning hiện có.

## Regroup infra theo yêu cầu tiếp theo

Root compose.yml include infra/docker-compose.yml. Project/service cùng tên infra, container infra-app: `docker compose up infra` hoặc `docker compose up -d infra`. Dữ liệu được copy khi H2 đã dừng và diff byte PASS; volume gốc vẫn giữ dự phòng. Source build context được config kiểm là repository root. Lệnh root đã chạy thành công, readiness/deep link và login bằng account cũ PASS. [Bằng chứng](evidence/infra-group.json). Runtime result trước regroup ghi lại tên project cũ ở thời điểm đo. Không cần chạy lại Java/React suites vì thay đổi này chỉ Compose/docs; đã kiểm trực tiếp startup/data/smoke.

> Historical: superseded by [split runtime](../03b-split-runtime/verification.md) theo yêu cầu FE/BE/DB riêng.
