# 02 — Progress infra

- Anh đã duyệt implement; cập nhật file map theo prompt cấu trúc. Giữ một branch App_Implement.
- Ruling: ghi tiến độ tại đây; không auto commit/task hoặc chuyển simplify/test, theo gate người dùng. Kiểm tra compile/lint/test trong implement là kiểm tra phát triển, không thay nghiệm thu khâu test.

## Implement — 2026-11-07

- Implement: Compose app inject APP_DB_* / secure cookie, depends_on PostgreSQL; Compose standalone test dùng PostgreSQL tmpfs, port UI 13000, không volume demo. README phân biệt build test image và chạy tests.
- Development check: cả Compose config --quiet pass; BE/FE runtime build và test project up --wait healthy. Preview `http://localhost:13000` được giữ chạy để anh xem; cleanup command trong infra README.
- Container IDs 6 service dữ liệu/pipeline demo giữ nguyên, app feature 01 trên port 3000 giữ nguyên. Không sửa .env thật, public pipeline schema hoặc checkpoint; không commit/push.
- Chưa chạy DNS restart regression, backend restart/session persistence, DB outage hoặc kiểm tra đa nền tảng trong khâu này. Formal test cần duyệt sau simplify.

- Handoff: preview đang chạy, dữ liệu test tmpfs không phải dữ liệu demo. Implement hoàn tất, chờ duyệt simplify.

## Simplify — 2026-11-07

- Rà Docker/Compose: giữ config hiện tại, chưa cần thêm abstraction hoặc dependency. Tạm stop backend/dashboard project test trong lúc chạy BE suite để tránh dùng fixture đồng thời; PostgreSQL tmpfs giữ chạy.
- Build lại hai runtime preview từ source simplify; khởi động lại preview 13000 sau suite. Project demo cổng 3000 và các service pipeline giữ nguyên.
- Snapshot hash `/private/tmp/bsp02-simplify-before.json`: test files, migration, .env, prototype và visualization giữ nguyên. git diff --check pass.

- Handoff: simplify hoàn tất, chờ anh duyệt test nghiệm thu; chưa commit. Gate người dùng ưu tiên lệnh auto commit/P6 trong template P5.

## Test nghiệm thu — 2026-11-07

- BE 11/11 pass, FE 27/27 + lint/typecheck/build pass, proxy đổi IP 1/1 pass. Browser rộng 6 scenarios pass nhưng lượt tăng assertion DB error FAIL, không kết luận acceptance xanh.
- Blocker: API session khi DB unavailable trả 504 HTML qua Nginx và 500 HTML trực tiếp backend, thay vì JSON503. Chẩn đoán CannotCreateTransactionException bị filter bỏ lọt + proxy timeout5s bằng connection timeout5s.
- Thêm e2e ESM + Python coordinator có guard project và finally restore DB; ESLint thêm globals đúng môi trường e2e. Không sửa source nghiệp vụ hoặc runtime config trong khâu test.
- Báo cáo đầy đủ: [4-verification.md](4-verification.md). Chờ anh quyết định sửa lỗi và chạy lại test, chưa commit.

## Sửa lỗi và test lại — 2026-11-07

- Anh đã duyệt sửa bug DB/session. SessionFailureFilter + ApiErrorHandlers xử lý CannotCreateTransactionException; Nginx read timeout8s. Regression mới 4 tests có 1 error trước sửa → cả4 pass sau sửa.
- Kết quả cuối: Maven15/15, Vitest27/27 + lint/typecheck/build; Chromium6 scenarios gồm JSON503 qua proxy và recovery; proxy đổi IP1/1. Backend trực tiếp JSON503 sau5.07s. Không skip test hoặc hạ assertion.
- [Báo cáo cập nhật](4-verification.md), [summary](evidence/test-summary.json). Blocker cũ đã giải quyết. Chưa commit; chờ anh duyệt khâu commit theo quy trình.

- Anh đã duyệt commit feature 02 và chuyển sang lập plan feature 03 trên App_Implement. Không push.
