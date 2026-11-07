# 03 — Progress infra

- Anh đã duyệt plan và triển khai feature03. Thực hiện implement, không tự chuyển simplify/test/commit.

## Implement

- Main env APP_ANALYTICS_MODE mặc định live; standalone runtime default fixture, Maven tests không ép mode. Root .env thật không đổi. Test images đổi tag feature03-test; không thêm service/dependency.
- Mode switch runner guard project/validate UUID test, chờ proxy phục hồi sau recreate; browser không mount Docker socket. Finally restore fixture để review13000.
- Build runtime BE/FE pass. Preview có PG tmpfs riêng, app demo3000 và sáu service data/pipeline không thay đổi. Formal account/session/DB-outage regression và DNS check toàn bộ dành khâu test sau simplify.

- Kết quả source cuối: BE26/26 (0 fail/error/skip), FE32/32 + lint/typecheck/build; browser preview PASS gồm invalid timezone/recover, fixture/live, bảng/evidence/Escape, hashtag, mobile, quyền evidence (`/private/tmp/bsp03-browser-final.log`). Preview13000 đang healthy để anh review.
- Ảnh/kết quả: [preview](preview/browser.json), [desktop](preview/br1-desktop.png), [mobile](preview/br1-mobile.png), [evidence](preview/br1-evidence.png). Không coi đây là khâu test nghiệm thu đã hoàn tất.
- Implement hoàn tất; chờ anh duyệt simplify, chưa commit. Full session/DB outage/DNS regression, hai user BR1 scope và stale-response matrix sẽ được nghiệm thu ở khâu test.

## Simplify + navy-black UI — 2026-11-07

- Không sửa Compose/dependency ở simplify; build lại hai runtime image feature03-test và khôi phục preview13000 healthy. Sáu service pipeline/data và app demo3000 không bị restart trong lượt này.
- Snapshot `/private/tmp/bsp03-simplify-before.json` xác nhận mọi test cũ + .env/migration/prototype/visualization giữ nguyên. git diff --check pass. Browser tooling vẫn nằm tmp, không thêm npm dependency.

- Handoff: simplify xong; chờ anh duyệt test nghiệm thu. Chưa commit/push, theo gate người dùng thay cho auto commit trong P5.

- Anh duyệt commit sau simplify/dark UI và chuyển tối ưu Docker. Commit theo approval này; kết quả26 BE/32 FE + preview là kiểm tra đã chạy, không coi ma trận nghiệm thu còn lại đã hoàn tất.
