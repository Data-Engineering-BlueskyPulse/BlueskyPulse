# 03 — Progress dashboard

- Anh đã duyệt plan và triển khai feature03. Thực hiện implement, không tự chuyển simplify/test/commit.

## Implement

- /topics dùng BR1 thực: meta/filters, tối đa5 selection, SVG không nối null, table, Top N, KPI theo từng nhãn, native dialog evidence/paging/focus/Escape, hiển thị fixture/timezone/window và lỗi. AbortSignal + stale guard; 401/403 refresh auth context.
- App.test.tsx bổ sung fixture meta; giữ assertion placeholder cho Watchlist sau navigation vì /topics nay đã có trang thực. Không thay tests để né lỗi BR1. Thêm typed API, no-source/null UI, abort và timezone regression.
- Docker lint/typecheck/Vitest/build pass32/32 (`/private/tmp/bsp03-fe-test4.log`). Vòng đầu phát hiện helper export vi phạm fast-refresh, vòng sau phát hiện import/ReactNode type; đã sửa source, giữ assertions.
- Preview runner `infra/tests/test_br1_runtime.py` + `dashboard/e2e/br1.mjs`; lượt đầu pass fixture/oracle/evidence/Escape/mobile/live/perms. Lượt sau chạy thêm timezone invalid/recover trên source mới nhất. Kết quả cuối sẽ ghi dưới đây.

- Kết quả source cuối: BE26/26 (0 fail/error/skip), FE32/32 + lint/typecheck/build; browser preview PASS gồm invalid timezone/recover, fixture/live, bảng/evidence/Escape, hashtag, mobile, quyền evidence (`/private/tmp/bsp03-browser-final.log`). Preview13000 đang healthy để anh review.
- Ảnh/kết quả: [preview](preview/browser.json), [desktop](preview/br1-desktop.png), [mobile](preview/br1-mobile.png), [evidence](preview/br1-evidence.png). Không coi đây là khâu test nghiệm thu đã hoàn tất.
- Implement hoàn tất; chờ anh duyệt simplify, chưa commit. Full session/DB outage/DNS regression, hai user BR1 scope và stale-response matrix sẽ được nghiệm thu ở khâu test.

## Simplify + navy-black UI — 2026-11-07

- Anh bổ sung yêu cầu navy-black toàn ứng dụng theo hai ảnh. globals.css gom màu thành semantic tokens; nền #0b1220, sidebar #080e19, panel #131c2d, input #0d1420, text #e7edf7/#a3afc2, accent #79a5ff.
- Áp dụng auth, onboarding, workspace settings, shell/placeholder, BR1 form/chart/table/Top/drawer và error/empty/loading; chart palette sáng + grid dùng token. Auth giữ login/register thật, thêm tab navigation và bố cục tối hai cột theo reference. Không thêm chức năng demo login hoặc số liệu overview chưa implement.
- Docker lint/typecheck/Vitest32/32/build pass (`/private/tmp/bsp03-dark-fe-test.log`). Browser BR1 pass với invalid timezone/recover, live/fixture, evidence, Escape, mobile, deny quyền; browser account pass register/login/create/settings/reload/logout + auth mobile không overflow/uncaught errors.
- Ảnh mới: [register desktop](preview/dark/register-desktop.png), [register mobile](preview/dark/register-mobile.png), [settings](preview/dark/settings-desktop.png), [settings mobile](preview/dark/settings-mobile.png), [BR1](preview/br1-desktop.png), [drawer](preview/br1-evidence.png). Logs `/private/tmp/bsp03-dark-browser.log`, `/private/tmp/bsp03-dark-auth-browser.log`.

- Handoff: simplify xong; chờ anh duyệt test nghiệm thu. Chưa commit/push, theo gate người dùng thay cho auto commit trong P5.

- Anh duyệt commit sau simplify/dark UI và chuyển tối ưu Docker. Commit theo approval này; kết quả26 BE/32 FE + preview là kiểm tra đã chạy, không coi ma trận nghiệm thu còn lại đã hoàn tất.
