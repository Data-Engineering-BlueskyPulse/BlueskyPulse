# 02 — Plan code infra

Mục tiêu: ứng dụng có PostgreSQL metadata/session và test DB độc lập.
Chỉ thêm schema app lúc implement; không chạy migration trong khâu plan, không sửa volume/checkpoint/pipeline.
Làm cùng backend config và sau đó tích hợp dashboard; xem [contract](2-contract.md).

## Bản đồ file

1. Sửa `infra/docker-compose.yml` — backend environment APP_DB_* và depends_on postgres healthy; healthcheck vẫn liveness.
2. Sửa `.env.example` — APP_DB_URL/USERNAME/PASSWORD và APP_SESSION_COOKIE_SECURE, không sửa .env thật.
3. Tạo `infra/docker-compose.test.yml` standalone — postgres tmpfs, backend, dashboard, backend-tests; không host DB port hoặc named volume demo.
4. Sửa `infra/README.md` — app run, test lifecycle, migration namespace, session semantics.
5. Docs feature: progress 3 service; `4-verification.md` và evidence ở khâu test.

## Config/test fixture đã chọn

- Main Compose: JDBC URL nội bộ `jdbc:postgresql://postgres:5432/bluesky?currentSchema=app`; username/password mặc định local cùng service hiện tại, cấu hình bằng APP_DB_* riêng cho backend. Không tái dùng Python DSN, không đọc metadata từ public.
- Flyway quản lý schema app trong DB bluesky. Không đổi credentials/schema collector hoặc mount .env vào container; backend không gọi ClickHouse ở feature này.
- Standalone test Compose: postgres:16-alpine, DB `blueskypulse_app_test`, credentials test-only, tmpfs /var/lib/postgresql/data, không port host; healthcheck trước consumers.
- backend-tests build target test và command mvn verify, APP_DB_* trỏ postgres fixture; run --rm để trả exit code suite. Không cần Docker socket/Testcontainers hoặc H2.
- backend/dashboard runtime test dùng cùng fixture sau khi Maven tests đã kết thúc; không chạy UI và suite đồng thời. Test fixtures tạo ID/email riêng, không ảnh hưởng dữ liệu ngoài project này. Nếu cần DB rỗng, chỉ recreate postgres tmpfs của project test trước UI.
- Test frontend host port 13000; backend chỉ port nội bộ. Backend readiness thêm db, liveness/public health giữ contract feature 01. DB unavailable: không hiện lỗi như mất phiên.

## Task implement

- [x] T1: Main Compose/env mẫu cho datasource/session; giữ nguyên postgres service và volume hiện hữu | AC-13,14 | file: 1,2.
- [x] T2: Standalone test fixture và commands chạy full BE suite với PostgreSQL thật | AC-01–09,13,14 | file: 3.
- [x] T3: README lifecycle và cảnh báo chỉ reset DB fixture đúng project; không down -v/prune demo | AC-13,14 | file: 4.
- [x] T4: Progress ghi source, build thực chạy và chặn; không tự chuyển khâu/commit | AC-01–14 | file: 5.

## Khâu simplify

Rà code/dependency/config vừa thêm, giữ migration đã chốt và AC. Chỉ sửa diff feature 02; dừng hỏi trước test.

## Khâu test

1. FE test target; BE `compose -f infra/docker-compose.test.yml -p blueskypulse-app-test run --build --rm backend-tests` (thêm --env-file .env từ root).
2. Runtime fixture `up -d --build --wait backend dashboard` từ standalone test file; health API public, protected API 401, missing CSRF 403, cookie/session thật.
3. Browser register → login → workspace → settings → reload → backend restart → logout; hai user không thấy nhau; CSRF/expiry/5xx không logout sai; desktop/mobile screenshot.
4. Chạy lại `infra/tests/test_app_runtime.py -v` với fixture runtime để giữ regression DNS feature 01; app DB vẫn chạy khi chỉ backend đổi IP.
5. Compose config quiet, schema sentinel/public preserved, migrate lại idempotent và concurrency không orphan.
6. Dọn đúng containers/network của project test (postgres chỉ tmpfs), không xóa volume/image/checkpoint demo. Report AC → kết quả/skip; dừng hỏi commit.

## Khâu commit

Chỉ sau khi anh duyệt test; stage feature 02 và docs, commit nối tiếp trên App_Implement sau feature 01@3d0999a, không tạo nhánh. Không stage prototype/visualization/roadmap local hoặc push/PR tự động. Sau commit dừng trước feature 03 trừ khi anh đã chỉ định bước tiếp theo.

Map bổ sung khâu test: `infra/tests/test_account_workspace_runtime.py` điều phối restart/DB outage/role fixtures với guard project; `dashboard/e2e/account-workspace.mjs` browser acceptance thật. Không thêm app dependency, không sửa nguồn BE/FE để phục vụ test. Playwright dùng tool container riêng.

Bổ sung `dashboard/eslint.config.js`: globals Node/browser cho e2e mjs, giữ lint source ứng dụng.
