# 01 — Plan code infra và nghiệm thu tích hợp

Mục tiêu: chạy BE/FE bằng một lệnh, không kéo pipeline vào startup.
Giữ nguyên volume, service đang có, prototype và `.env` thật.
Làm sau backend/dashboard; không migration hoặc init DB trong feature này.

## Bản đồ file

1. `infra/docker-compose.yml` (sửa) — thêm backend/dashboard profile app.
2. `.env.example` (sửa) — DASHBOARD_PORT.
3. `.gitignore` (sửa) — backend/target, dashboard/node_modules, dashboard/dist, coverage; bỏ rule `docs/features` hiện có để tài liệu feature được track, giữ nguyên ignore khác và không ignore lockfile.
4. `infra/README.md` (sửa) — thêm hướng dẫn app và giới hạn dữ liệu.
5. `docs/features/01-app-foundation/3-progress-backend.md` (sửa khi implement).
6. `docs/features/01-app-foundation/3-progress-dashboard.md` (sửa khi implement).
7. `docs/features/01-app-foundation/3-progress-infra.md` (sửa khi implement).
8. `docs/features/01-app-foundation/4-verification.md` và `evidence/` (tạo tại test).
9. `infra/tests/test_app_runtime.py` (tạo tại test) — regression hành vi phục hồi proxy khi Docker đổi IP backend; chỉ chạy trên project test cố định.

## Task implement

- [x] T1: Thêm Compose build/profile/port/healthcheck/dependency/restart/logging theo contract | AC-06, AC-07 | file: 1.
- [x] T2: Env mẫu, ignore artifacts và bỏ ignore `docs/features`; không đổi `.env`, service cũ hoặc volume | AC-01, AC-08 | file: 2, 3.
- [x] T3: README PowerShell-compatible commands từ root; chỉ start/stop service app, không hướng dẫn `down -v` | AC-06, AC-08 | file: 4.
- [x] T4: Ghi task/status và thực trạng vào progress; chờ anh quyết định simplify | AC-01–08 | file: 5–7.

## Khâu simplify (cần anh duyệt implement trước)

Rà diff feature: bỏ abstraction/dependency không dùng, gom logic lặp nếu cần; giữ contract/test. Không tự hoàn tác file user; nếu không có điểm cần sửa thì ghi rõ “không thay đổi”. Dừng hỏi để sang test.

## Khâu test (cần anh duyệt simplify trước)

1. Chạy hai target test và runtime build trong plan BE/FE.
2. `docker compose --env-file .env -f infra/docker-compose.yml config --quiet` → exit 0; không in config chứa secret.
3. Smoke test bằng Compose project riêng `blueskypulse-app-test`, DASHBOARD_PORT=13000, chỉ backend/dashboard. Không start các DB/pipeline để tránh chiếm cổng container hiện hữu.
4. `DASHBOARD_PORT=13000 docker compose --env-file .env -f infra/docker-compose.yml -p blueskypulse-app-test --profile app up -d --build backend dashboard` (PowerShell dùng `$env:DASHBOARD_PORT="13000"` trước lệnh).
5. Kiểm tra ps: backend/dashboard healthy; GET `http://127.0.0.1:13000/api/v1/health` đúng JSON; GET `/topics` trả shell; `/healthz` 200. Chỉ hai service app chạy trong project riêng, BE không có host port.
6. Chạy `python3 infra/tests/test_app_runtime.py -v` (Python standard library + Docker CLI) để kiểm tra IP backend đổi mà proxy phục hồi; test chỉ tác động project `blueskypulse-app-test`. Stop backend trong project test: dashboard vẫn trả shell và API lỗi không trả index.html; preview thử retry nếu có browser; start lại backend, retry thành công.
7. Kiểm tra preview 375px/1440px; không có browser thì báo chưa kiểm chứng, không coi là pass.
8. Dừng/xóa đúng hai container project test sau nghiệm thu, không xóa volume/image, không tác động project `infra`. Ghi `4-verification.md`: AC → check thực chạy, kết quả, skip/rủi ro.

Build/test có thể cần tải package/image; dùng escalation khi sandbox chặn network/Docker. Không restart pipeline hiện hữu.

## Khâu commit (cần anh duyệt test trước)

Cập nhật quy trình sau feature 01: dùng một nhánh `App_Implement`, không tạo nhánh feature; kiểm tra diff và stage đúng file trong ba plan, tài liệu folder feature và README quy trình. Không stage prototype/visualization/roadmap chưa track của user. Commit dự kiến `feat(app): bootstrap backend dashboard and Docker runtime`. Không push hoặc mở PR. Dừng để anh quyết định feature 02.
