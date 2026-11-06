# 01 — Kết quả kiểm thử

Ngày hoàn tất: 07/11/2026, Asia/Ho_Chi_Minh. Môi trường: OrbStack, Linux ARM64. **Khâu test đã xong; anh đã duyệt commit feature 01. Không push/merge trong khâu này.**

## Kết quả

| Kiểm tra | Kết quả thực chạy |
|---|---|
| Backend Maven verify | 3 tests, 0 failures, 0 errors, 0 skipped |
| Frontend ESLint | Pass, max-warnings 0 |
| TypeScript | Pass |
| Frontend Vitest | 15 tests / 2 files pass |
| Production build BE/FE | Pass, runtime images ARM64 |
| Regression proxy đổi IP backend | 1 test: fail trước fix, pass sau fix |
| HTTP smoke | API health, SPA routes, unknown API, healthz pass |
| Chromium thực | 6 scenarios pass: desktop, mobile, 404 recovery, loading/error/retry, không uncaught error, outage thật/retry sau restart |
| Runtime policies | Hai app healthy; BE non-root/không publish host port; FE bind loopback; init/restart/stop/log rotation đúng contract |
| Runtime đóng gói | Không source mount; không `.env` trong app paths; không Maven/Node/npm trong runtime tương ứng |
| Compose config / diff whitespace | Pass |

Backend test có cảnh báo JVM về Mockito dynamic agent; không có test failure/error. Không dùng cảnh báo này làm lý do skip test.

## Đối chiếu AC

| AC | Bằng chứng | Trạng thái |
|---|---|---|
| AC-01 | Build hai runtime trên ARM64, container không có mount source/build tools | Pass trên môi trường đã chạy |
| AC-02 | MockMvc strict JSON; HTTP health qua Nginx khớp hai field contract | Pass |
| AC-03 | HTTP reload các route; Chromium active navigation/404; `/api` và API không tồn tại trả lỗi, không SPA HTML | Pass |
| AC-04 | Chromium 1440×1000 và 375×812; không overflow ngang, mobile menu và keyboard skip link hoạt động; đã xem ảnh | Pass |
| AC-05 | Vitest timeout/abort/invalid response/retry; Chromium loading/503/retry; dừng backend thật rồi đổi IP và retry thành công | Pass sau fix DNS |
| AC-06 | Project test chỉ có backend/dashboard, không tạo volume; sáu container dữ liệu/pipeline giữ nguyên ID và tiếp tục chạy | Pass |
| AC-07 | Inspect health, user, port, init, restart, stop timeout, log rotation; probe tests; healthz HTTP | Pass |
| AC-08 | Build/test/run Docker từ root trong project riêng; README và link kiểm tra; runtime không chứa env/build tools | Pass trong phạm vi OrbStack; chưa thử độc lập trên máy mới/Windows |

## Lỗi được phát hiện và sửa trong khâu test

Sau khi backend dừng/khởi động lại, Docker cấp IP mới. Health nội bộ backend trả 200 nhưng Nginx vẫn proxy tới IP cũ, gây 502/504 và retry UI không phục hồi.

Đã thêm [regression test](../../../infra/tests/test_app_runtime.py) dùng container tạm giữ IP cũ để buộc backend đổi IP. Test fail trước fix với `Proxy kept the old backend IP after restart`; sau fix pass, 1 test trong 9,289 giây. Nginx dùng upstream shared zone và Docker resolver với cache 5 giây; cơ chế `resolve` được đối chiếu [tài liệu Nginx](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#server). Không thay API contract hoặc test suite BE/FE hiện hữu.

Outage có thể trả 502 hoặc 504 tùy lỗi kết nối/timeout. Cả hai đều là lỗi API, không phải dữ liệu rỗng hoặc HTML fallback.

## Lệnh kiểm tra chính

Từ root, dùng Docker context OrbStack và `.env` hiện hữu:

```sh
docker build --target test -t blueskypulse-backend:test backend
docker build --target test -t blueskypulse-dashboard:test dashboard
docker compose --env-file .env -f infra/docker-compose.yml config --quiet
DASHBOARD_PORT=13000 docker compose --env-file .env -f infra/docker-compose.yml -p blueskypulse-app-test --profile app up -d --build --wait backend dashboard
python3 infra/tests/test_app_runtime.py -v
```

PowerShell: đặt `$env:DASHBOARD_PORT="13000"` trước lệnh Compose, thay vì cú pháp gán biến đầu dòng. Script regression cần Python 3 standard library và Docker CLI, chỉ cho phép tác động project `blueskypulse-app-test`.

Trong môi trường tool, Docker CLI dùng anonymous config tạm vì Keychain/DNS host bị chặn; build/dependency đi qua OrbStack. Giữ nguyên Docker config/credentials của anh. Browser check dùng Playwright 1.56.1 trong Docker, cài tooling ở thư mục tạm ngoài repo; không thêm dependency frontend. Script browser/HTTP/inspect là công cụ kiểm chứng tạm, không phải E2E suite được duy trì; regression DNS đã lưu trong repo.

## Evidence

- [Tổng hợp test](evidence/test-summary.json)
- [HTTP smoke](evidence/smoke-results.json)
- [Runtime inspect](evidence/runtime-results.json)
- [Browser scenarios](evidence/browser-checks.json)
- [Outage thật và retry](evidence/outage-check.json)
- [Desktop](evidence/desktop.png), [mobile](evidence/mobile.png), [backend down](evidence/backend-down.png)

Chrome host không khởi động được trong môi trường tool; Chromium Docker đã kiểm tra thay thế. Script browser ban đầu được sửa selector nút đổi tên và thêm chờ React navigation; không sửa assertion nghiệp vụ hoặc source ứng dụng để lách test.

## Giới hạn và trạng thái bàn giao

- Chưa thử AMD64, Windows/PowerShell, Safari/Firefox hoặc một máy mới độc lập; không coi các phạm vi này đã pass.
- Chỉ nghiệm thu feature nền tảng; chưa có auth, workspace, BR API hoặc dữ liệu phân tích.
- Đã dọn đúng hai container và network project test; không xóa volume/image hoặc checkpoint.
- App ở http://localhost:3000 đã cập nhật bằng image được kiểm tra, hai service healthy; health qua Nginx đúng JSON.
- Hash của test suite hiện hữu và file prototype/visualization của anh giữ nguyên. Anh đã duyệt commit feature 01 và chuyển sang lập plan feature 02.

Kiểm chứng tại khâu commit: chạy lại test layer Docker không dùng cache layer test; Maven 3/3 và Vitest 15/15, lint/typecheck/build đều đạt trên source chuẩn bị commit. Regression/HTTP/browser giữ kết quả lượt test phía trên vì source tương ứng không đổi.
