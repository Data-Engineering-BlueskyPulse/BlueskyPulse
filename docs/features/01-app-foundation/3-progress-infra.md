# 01 — Progress infra

**Trạng thái hiện tại: test hoàn tất; anh đã duyệt commit feature 01 và chuyển sang plan feature 02.** Xem [verification](4-verification.md).

## Implement — hoàn tất code

- T1–T4: backend/dashboard profile app, healthcheck/restart/log rotation và frontend loopback; `.env.example`, ignore artifacts và README cập nhật. Bỏ ignore `docs/features` theo plan.
- Compose `config --quiet`, POM/JSON parse, kiểm tra lockfile và `git diff --check` thành công.
- Hai runtime image build thành công. Chạy đúng hai service mới trong project infra bằng `up -d --no-build --wait ... backend dashboard`; cả hai healthy. App ở http://localhost:3000; GET `/` 200 và health JSON đúng qua proxy.
- Chưa chạy test target, smoke suite project riêng, test mất backend hoặc preview trình duyệt; chưa simplify/test/commit. Startup check ở đây không thay thế nghiệm thu AC.
- Host trong tool lỗi DNS/Keychain helper: dùng config anonymous tạm tại `/private/tmp/blueskypulse-public-docker` và image/dependency network của OrbStack. Giữ nguyên cấu hình/credentials Docker của anh; không cần helper này trong cách chạy bình thường của nhóm.
- Không sửa `.env`, service/volume pipeline, prototype hoặc visualization có sẵn. Giữ hai service app chạy để anh review.

## Bước tiếp theo

Simplify đã xong; dừng chờ anh quyết định sang test. Sau test tiếp tục dừng trước commit.

## Simplify — hoàn tất, chờ anh quyết định test

Rà Compose và runtime: không cần thay đổi thêm. Chỉ source dashboard/nginx.conf và progress/quy trình thay đổi trong khâu simplify; SHA-256 xác nhận 4 file test/setup và 2 file user (prototype/visualization) giữ nguyên. Chưa chạy test target, lint/Vitest/Maven verify hoặc browser preview; chưa commit.

## Test — hoàn tất

Thêm regression test tại infra/tests/test_app_runtime.py để buộc đổi IP: RED trước fix, GREEN sau fix. Runtime policies/smoke/packaging pass; project test đã dọn. Hai app ở localhost:3000 đã cập nhật image được test và healthy. Sáu container dữ liệu/pipeline giữ nguyên ID. Chưa commit.
