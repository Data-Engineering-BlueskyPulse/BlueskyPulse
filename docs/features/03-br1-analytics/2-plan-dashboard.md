# 03 — Plan code dashboard

Mục tiêu: /topics là BR1 đầy đủ thao tác trên API fixture, live chưa kết nối hiển thị đúng.
Kiến trúc: app layout + features/br1/{api,types,hooks,pages,components}; native fetch/React + SVG/table, không dependency mới.
Làm sau BE contract ổn định; xem [contract](2-contract.md), [requirements](1-requirements.md).

## Bản đồ file

Root dashboard/:
1. `src/features/br1/types/br1.types.ts`, `src/types/analytics.types.ts`: DTO BR1/envelope chung.
2. `src/features/br1/api/br1.api.ts`: meta/labels/series/top/evidence query builder; giữ labels repeated đúng contract, encode URI params; dùng shared HTTP client.
3. `src/features/br1/hooks/useBr1.ts`: meta bootstrap, draft/applied query state, loading/error/generation guard, selection tối đa5, lifecycle evidence.
4. `src/features/br1/pages/Br1Page.tsx`: source notice/live unavailable, query/form, KPI per-label, chart/table và drawer.
5. `src/features/br1/components/Br1Filters.tsx`, `Br1Summary.tsx`: filters và KPI/partial legend.
6. `src/features/br1/components/Br1Chart.tsx`, `Br1Table.tsx`, `Br1TopList.tsx`: SVG line/bar không nối qua null; table thay chart; legend/tooltip và chọn Top label.
7. `src/features/br1/components/EvidenceDrawer.tsx`: title/scope/paging/plain text/focus trap/Escape/restore focus; không thêm dialog library.
8. Sửa `src/app/layouts/AppShell.tsx` mount /topics thực thay placeholder, giữ route/quyền các BR khác; sửa `src/lib/http.ts` nhận optional AbortSignal cho GET, compose cùng timeout10s, giữ CSRF/write semantics. Sửa styles/globals.css và dashboard README.
9. `src/features/br1/api/br1.api.test.ts`, `src/features/br1/pages/Br1Page.test.tsx`; bổ sung `src/lib/http.test.ts` chỉ các case signal/abort mới; giữ assertions cũ.
10. `dashboard/e2e/br1.mjs`: browser fixture/live states/perms/window/evidence/mobile; infra runner được ghi plan infra.

Mẫu đã đọc: AppShell /topics hiện placeholder, AuthContext có principal/session effective permissions, lib/http.ts có timeout + ApiError; style nền tảng. Không sửa prototype hoặc thêm UI primitives rỗng.

## Task implement

- [x] T1: Typed API + optional AbortSignal GET; stale response không ghi đè state, abort không hiện lỗi của query mới | AC-03,08,10 | file:1–3,8,9.
- [x] T2: Meta bootstrap phân biệt live pending/fixture; defaults cố định từ meta, nhãn minh họa luôn hiện | AC-01,02 | file:3,4 | kiểm tra preview.
- [x] T3: Filters draft/apply, preset/custom UTC, timezone chỉ format, max5, label không có giữ error; không tự round/clamp request | AC-03,04,09 | file:3–5,9 | kiểm tra preview.
- [x] T4: Line chart SVG có gap/null, legend/tooltip, per-label KPI, Top N và table; không gắn growth/baseline/toàn mạng | AC-05,06,09,11 | file:4–6,9 | kiểm tra preview.
- [x] T5: Drawer theo label/bucket clipped window, paging; gating evidence.read và backend403; text escaped; focus restore | AC-07,08,11 | file:3,7,9 | kiểm tra preview.
- [x] T6: GET401 xử lý logout state qua AuthProvider refresh, 403 refresh permissions không tự retry; 5xx/network retry giữ unavailable; clear view khi user/workspace đổi | AC-08,10 | file:3,8,9.
- [x] T7: E2E desktop/mobile, no overflow, keyboard, stale responses, session expired khi đang xem chart/drawer; README | AC-09–12 | file:8–10 | kiểm tra preview.

## Tương tác mặc định

Fixture mode meta trả bounds/defaults; frontend dùng chúng thay Date.now. Top N riêng với selection, click Top thay selection bằng1 label đó. Bấm điểm/bar mở evidence nếu đủ quyền; chọn tab bảng và nút “Xem bài làm căn cứ” cung cấp đường đi bằng bàn phím tương đương. Đổi kind giữ window/bucket/timezone nhưng xóa selection/drawer cũ, lấy default hợp lệ mới. Không cache response xuyên user/workspace.

Line chart quá nhiều bucket vẫn giữ bảng, giới hạn server10000 points; tooltip hiển thị UTC khoảng bucket + timezone nhãn. Custom nhập UTC rõ ràng, không dùng datetime-local rồi giả làm Z. Preset kết thúc tại fixture to, không chọn tương lai. Live default chưa có nguồn không dựng controls giả rồi trả empty.

## Kiểm chứng

`docker buildx build --load --target test --no-cache-filter test -t blueskypulse-dashboard:test dashboard` → lint/typecheck/Vitest/build pass. Fixtures HTTP theo URL giữ test health/session cũ. Kiểm API error/unknown label, totals oracle, not_tracked gap, no summed KPI, Escape/focus/paging; test request A về sau B không lộ state cũ và 401 dọn drawer.

Không coi screenshot prototype là kết quả app. Source/fixture labels/dates phải thể hiện rõ trên preview trước khi hỏi sang khâu kế tiếp.

Implement ruling: App.test.tsx fixture bổ sung analytics/meta live unavailable; assertion “Chưa triển khai” chuyển sang Watchlist sau navigation vì /topics nay là BR1 thật. Giữ assertion cũ cho các trang chưa implement; không giả BR1 thành placeholder để giữ test.

Giao diện giữ palette foundation: navy #0f1b2d, xanh dữ liệu #245ec7, nền #f4f6f9, text phụ #596579, trạng thái minh họa amber #b45c29. Typography local fallback hiện có; bố cục trái: scope/filters → KPI từng nhãn → chart/table → Top list; drawer native dialog cho evidence. Không thêm ảnh/trang trí; bảng luôn là đường thao tác bàn phím tương đương SVG.

Map helper bổ sung: statusText nằm cạnh types BR1 để đáp ứng fast-refresh lint, không export non-component từ Br1Summary.

Phạm vi bổ sung anh duyệt ở simplify: dark theme toàn app theo hai ảnh reference, AuthPages.tsx thêm nav đăng ký/đăng nhập + copy giới thiệu; globals.css dùng semantic color tokens, Br1Chart đổi palette/grid cho nền tối. Giữ validation/password/session và API hiện có. Không thêm fake overview metrics hoặc nút demo đăng nhập từ prototype.
