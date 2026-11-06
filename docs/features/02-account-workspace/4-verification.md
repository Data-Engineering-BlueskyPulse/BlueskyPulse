# Feature 02 — Nghiệm thu sau sửa lỗi (2026-11-07)

**Kết luận: ĐẠT trong phạm vi môi trường local ARM64/Chromium đã kiểm; anh đã duyệt commit.** Lượt cuối chạy source sau simplify + bản sửa DB/session được anh duyệt, trên App_Implement. PostgreSQL fixture thuộc project blueskypulse-app-test, tmpfs riêng.

## Kết quả thực chạy

| Nhóm | Kết quả | Bằng chứng |
|---|---|---|
| Maven verify + PostgreSQL thật | **15/15 pass**, 0 fail/error/skip | `/private/tmp/bsp02-fix-be-tests.log` |
| ESLint / TypeScript / Vitest / Vite | **27/27 pass**, lint/typecheck/build pass | `/private/tmp/bsp02-fix-fe-tests.log`; fresh test layer --no-cache-filter test |
| Browser Chromium 141 | **6 scenario pass**, không JS errors | [Browser results](evidence/browser-results.json), `/private/tmp/bsp02-fix-browser.log` |
| Backend trực tiếp khi DB outage | **503 JSON SERVICE_UNAVAILABLE**, 5.07s | [Direct probe](evidence/direct-backend-outage.json) |
| DB outage qua Nginx và UI | **503 JSON**, unavailable, retry giữ đúng phiên | Assertions trong dashboard/e2e/account-workspace.mjs; [runtime](evidence/runtime-results.json) |
| Nginx khi backend đổi IP | **1/1 pass**, 7.444s | `/private/tmp/bsp02-fix-proxy.log` |
| Runtime isolation / demo containers | Pass | [Isolation](evidence/isolation-results.json) |
| Compose / whitespace / protected files | config --quiet, diff --check, hashes pass | Test/migration cũ, .env, prototype và visualization giữ nguyên |

[Tổng hợp máy đọc](evidence/test-summary.json). Ảnh lượt cuối: [desktop](evidence/settings-desktop.png), [mobile](evidence/settings-mobile.png), [DB unavailable](evidence/database-unavailable.png), [User read-only](evidence/user-readonly.png).

## Lỗi đã sửa và kiểm tra hồi quy

Trước sửa, API session khi DB không cho kết nối trả 500 Tomcat HTML trực tiếp backend và 504 HTML qua Nginx. Xem [bằng chứng trước sửa](evidence/timeout-failure.json).

- Spring Session ném CannotCreateTransactionException khi không mở được transaction JDBC. SessionFailureFilter trước đó chỉ nhận DataAccessException nên bỏ lọt, dẫn tới servlet error dispatch tiếp tục chạm DB.
- Bổ sung CannotCreateTransactionException vào filter boundary và controller advice. Giữ nguyên việc rethrow lỗi không liên quan và không ghi đè response đã commit.
- Nginx proxy_read_timeout tăng 5s → 8s, sau DB connection timeout5s và trước HTTP client10s. Probe trực tiếp đo 5.07s; proxy hiện nhận JSON503 trước timeout.
- Regression mới SessionFailureFilterTest: transaction error → safe JSON503, wrapped DataAccess error → 503, unrelated error → propagate, committed response → preserve/rethrow. Trước sửa 4 test có 1 error đúng lỗi transaction; sau sửa cả 4 pass trong suite15.
- Giữ nguyên assertion DB outage yêu cầu đúng JSON503; không chấp nhận 500/504 để làm test xanh. Browser kiểm cả code SERVICE_UNAVAILABLE, UI không logout sai, retry khôi phục phiên.

Không còn blocker đã biết trong các AC đã chạy. Test không chứng minh mọi tình huống mất kết nối giữa transaction, lỗi commit đang gửi response hoặc môi trường production.

## Acceptance criteria

| AC | Bằng chứng / kết quả |
|---|---|
| 01–02 | Register/canonical email/hash/no auto-login/validation/strict DTO/concurrent duplicate (Maven); browser register field error rồi đăng nhập thật: pass |
| 03 | Cookie HttpOnly/Lax/path, session ID rotation, credentials; reload và hai browser giữ phiên sau backend restart: pass |
| 04 | Logout chỉ phiên hiện tại, force expiry; browser session hết hạn về login, browser khác vẫn hợp lệ: pass |
| 05 | Missing/stale CSRF bị chặn; client retry chính xác [403,200] sau xóa token server; không retry forbidden: pass |
| 06–07 | Concurrent create đúng một workspace/binding, rollback không orphan, strict client ID; hai browser thấy dữ liệu riêng: pass |
| 08–09 | Admin12/User6/override/manage-read; User readonly và direct PUT403; DB grant có hiệu lực request kế tiếp: pass |
| 10 | Loading/anonymous/onboarding/unavailable, real DB outage không logout sai; retry giữ session và expiry xóa UI cá nhân: pass |
| 11–12 | Register/login/create/edit/logout 1440/375, keyboard focus/menu, không overflow/JS error, localStorage rỗng, User readonly: pass; chưa audit accessibility toàn diện |
| 13 | Flyway migrate lặp, sentinel public, namespace app; không sửa migration CLI/schema pipeline: pass trên PG fixture |
| 14 | Readiness DB503, liveness/publichealth200; backend DB error JSON503 trực tiếp và qua proxy; Docker fixture cách ly: pass |

## Chạy lại từ root

```sh
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test stop backend dashboard
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test run --build --rm backend-tests
docker buildx build --load --target test --no-cache-filter test -t blueskypulse-dashboard:test dashboard
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test up -d --build --wait backend dashboard
mkdir -p /private/tmp/blueskypulse-browser
docker run --rm -v /private/tmp/blueskypulse-browser:/tools -w /tools node:22-alpine npm install --no-save --package-lock=false playwright@1.56.1
python3 infra/tests/test_account_workspace_runtime.py --browser-tools /private/tmp/blueskypulse-browser
python3 infra/tests/test_app_runtime.py -v
```

Browser image pin theo digest trong coordinator; Playwright tooling tách khỏi dependency app. Mac phiên này thêm --docker-config /private/tmp/blueskypulse-public-docker --docker-host unix:///Users/viet/.orbstack/run/docker.sock cho Python runners. Coordinator guard project, validate UUID fixture, finally restore DB ALLOW_CONNECTIONS; browser không mount Docker socket. Actuator kiểm tra nội bộ backend vì Nginx chỉ proxy /api.

Harness đã sửa trong khâu test trước: prime token client sau reload trước khi xóa token server; probe /actuator nội bộ backend thay vì SPA; e2e dùng ESM và globals Node/browser, giữ lint source ứng dụng.

## Giới hạn và dọn dẹp

Không có test skip trong các suite đã chạy. Chưa kiểm AMD64/Windows/PowerShell/Safari/Firefox, HTTPS Secure cookie runtime, idle thực chờ đủ30 phút (expiry force bằng fixture), DB restart/mất dữ liệu hoặc production. Mockito vẫn cảnh báo dynamic Java agent.

Cuối lượt test dọn riêng project test bằng compose down, không -v/prune/replay; dữ liệu demo và checkpoint giữ nguyên. Preview13000 sẽ dừng, ảnh/docs giữ cho review. App demo feature01 cổng3000 giữ nguyên. Chưa commit/push.
