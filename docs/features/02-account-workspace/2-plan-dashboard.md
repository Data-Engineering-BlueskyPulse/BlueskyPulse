# 02 — Plan code dashboard

Mục tiêu: register/login/workspace/settings/logout và guard phiên thật.
Kiến trúc: AuthProvider + native forms, cookie same-origin/memory CSRF; dùng router/style hiện có, không thêm thư viện.
Làm sau contract/backend. Xem [requirements](1-requirements.md), [contract](2-contract.md).

## Bản đồ file

1. Sửa `dashboard/src/app/App.tsx` — routes/guards; main.tsx giữ BrowserRouter hiện có.
2. Tạo `dashboard/src/app/layouts/AppShell.tsx` — chuyển shell/nav/health placeholder từ App, không đổi health client.
3. Tạo `dashboard/src/lib/http.ts`, `dashboard/src/features/auth/api/auth.api.ts và features/workspace/api/workspace.api.ts; types trong từng feature` — typed DTO/ApiError, request/CSRF và account/workspace API.
4. Tạo `dashboard/src/features/auth/hooks/auth-context.ts`, `dashboard/src/app/providers/AuthProvider.tsx`, `dashboard/src/app/router/RouteGuards.tsx` — state/guards/context; tách hook/context khỏi component để lint refresh pass.
5. Tạo `dashboard/src/features/auth/pages/AuthPages.tsx và features/workspace/pages/CreateWorkspacePage.tsx` — RegisterPage/LoginPage/CreateWorkspacePage.
6. Tạo `dashboard/src/features/workspace/pages/WorkspaceSettingsPage.tsx` — đọc/sửa workspace theo quyền.
7. Sửa `dashboard/src/styles/globals.css`, `dashboard/README.md` — auth/settings responsive, flow chạy/test.
8. Sửa `dashboard/src/app/App.test.tsx` — bổ sung mock /auth/me với workspace và chờ auth bootstrap; giữ assertions route/health, fetch health mock riêng theo URL.
9. Tạo `dashboard/src/lib/http.test.ts`, `dashboard/src/features/auth/api/auth.api.test.ts` — CSRF/error contracts.
10. Tạo `dashboard/src/features/auth/pages/AuthFlow.test.tsx` — register/login/guards/create/settings/logout/session errors.

Tham chiếu: App/health/test/style feature 01, dashboard AGENTS, prototype auth (chỉ đọc). Không đổi package/dependency/lockfile trong feature này.

## Task implement

- [x] T1: Client DTO/request, memory token và retry CSRF đúng một lần; credential/field errors khác 401 session | AC-03,05,10 | file: 3,9.
- [x] T2: AuthProvider state/actions bootstrap/me/register/login/logout/create/update; giữ unavailable khi 5xx, bỏ stale request, dọn state/cache của đúng user | AC-03,04,10 | file: 4,10.
- [x] T3: Routes public/protected/create/settings theo contract; chuyển shell, header workspace/role/logout, menu theo effective_permissions | AC-07–11 | file: 1,2,4 | kiểm tra preview.
- [x] T4: Forms name/email/password/errors/loading, register không auto-login, create unique workspace, pending banner; không mời/chuyển workspace | AC-01,02,06,11,12 | file: 5,7 | kiểm tra preview.
- [x] T5: Settings read-only User, update Admin; handle FORBIDDEN refresh quyền, không retry write mù | AC-09,11 | file: 6,10 | kiểm tra preview.
- [x] T6: Adapt fixture test App cho auth bootstrap theo map, giữ coverage health/route; viết tests token/guards/forms/error cases | AC-03–12 | file: 8–10.
- [x] T7: README flow/cookie/session, feature chưa có dictionary/BR/membership editor | AC-12,14 | file: 7.

## Kiểm chứng (khâu test)

```sh
docker build --target test -t blueskypulse-dashboard:test dashboard
```

Mong đợi lint/typecheck/Vitest/build pass. Browser qua project test: 2 user riêng, register/login/create/settings/logout, reload và backend restart vẫn giữ session; hết hạn/5xx/CSRF/retry; 375px/1440px, keyboard và screenshot. Không mock session trong runtime để thay kiểm tra auth thật. Giữ health.test.ts không đổi nếu contract health không đổi. Dừng sau implement/simplify/test theo quyết định của anh.

Di chuyển health client/test vào features/health/api; HealthStatus vào features/health/components. Main cập nhật import App/style; Vite giữ test setup. Type DTO nằm features/*/types. Chỉ tổ chức lại source foundation cần thiết để thống nhất prompt.

Bổ sung map: `components/shared/FormFeedback.tsx` hiển thị typed field errors dùng chung; `features/auth/types/auth.types.ts`, `features/workspace/types/workspace.types.ts` tách DTO khỏi API/UI.

Bugfix được anh duyệt: nginx.conf proxy_read_timeout 8s, sau DB connection timeout5s và trước client10s. Chạy lại DB outage acceptance với assertion JSON503 không đổi.
