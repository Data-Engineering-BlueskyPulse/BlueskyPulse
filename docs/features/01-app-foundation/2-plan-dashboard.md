# 01 — Plan code dashboard

Mục tiêu: shell responsive và trạng thái kết nối API thật.
Kiến trúc: React Router + fetch/AbortController; CSS thuần dựa bố cục prototype, không chép generator số liệu.
Làm sau backend; xem [requirements](1-requirements.md) và [contract](2-contract.md).

## Bản đồ file (nhóm build được liệt kê đầy đủ)

1. `dashboard/package.json`, `dashboard/package-lock.json` — dependency/script.
2. `dashboard/index.html`, `dashboard/src/main.tsx` — bootstrap.
3. `dashboard/tsconfig.json`, `dashboard/vite.config.ts`, `dashboard/eslint.config.js` — build/lint/test.
4. `dashboard/src/App.tsx` — router, nav, placeholder/404, HealthStatus.
5. `dashboard/src/api/health.ts` — fetch, timeout, response validation.
6. `dashboard/src/styles.css` — responsive shell, focus, status.
7. `dashboard/src/App.test.tsx`, `dashboard/src/api/health.test.ts`, `dashboard/src/test/setup.ts` — behavior tests.
8. `dashboard/Dockerfile`, `dashboard/.dockerignore` — build/test/static runtime.
9. `dashboard/nginx.conf` — API proxy, SPA fallback, /healthz.
10. `dashboard/README.md` (sửa) — run/build/test, URL và giới hạn.

Tham chiếu: `dashboard/AGENTS.md`, `docs/sample/index.html` (chỉ đọc), contract. Không DB/migration.

## Task implement

- [x] T1: Bootstrap manifests/config và script `lint`, `typecheck`, `test` (vitest run), `build` | AC-01, AC-08 | file: 1–3.
- [x] T2: Health client `getHealth(signal?: AbortSignal): Promise<HealthResponse>` theo contract; HealthStatus loading/success/error/retry, cleanup request | AC-05 | file: 4, 5.
- [x] T3: Sidebar/menu responsive, active route, placeholder và 404; không dùng generator/metadata số liệu giả | AC-03, AC-04 | file: 4, 6 | kiểm tra preview.
- [x] T4: Test navigation/loading/success/retry/failure; client non-2xx, malformed JSON, timeout/abort; không mock implementation của component | AC-03, AC-05 | file: 7.
- [x] T5: Docker target build/test, static runtime và Nginx proxy giữ URI; `/api/*` không thành SPA | AC-01, AC-03, AC-07 | file: 8, 9.
- [x] T6: README Docker commands và trạng thái các route | AC-08 | file: 10.

Code T1–T6 đã viết; preview trình duyệt trong T3 và toàn bộ test nghiệm thu chưa chạy, chờ khâu test.

## Kiểm chứng tại khâu test

```sh
docker build --target test -t blueskypulse-dashboard:test dashboard
docker build -t blueskypulse-dashboard:local dashboard
```

Target test chạy `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`; mong đợi exit 0. Preview 375px/1440px: navigation, retry, route reload; ghi riêng nếu chưa có công cụ browser. Nginx runtime kiểm tra qua Compose trong plan infra. Rủi ro: React StrictMode gây request cleanup, health lỗi không được giữ trạng thái success cũ. Không tự commit.
