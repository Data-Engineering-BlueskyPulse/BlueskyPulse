# Dashboard

React/TypeScript/Vite application shell, served by Nginx. The sidebar follows the prototype navigation; BR1 at /topics supports fixture analytics, while other business pages show “Chưa triển khai”. Register/login, workspace onboarding, settings and logout use the real backend. BR1 fixture metrics are marked as illustrative; live analytics remains unavailable.

From repository root:

```sh
docker compose --env-file .env -f infra/docker-compose.yml --profile app up -d --build backend dashboard
```

Open http://localhost:3000 and register an account. Each account creates one workspace and is its Admin. Set `DASHBOARD_PORT` in the terminal to override the port; the frontend bundle contains no secret or environment file. Reloading `/topics` and other known UI paths is supported. Unknown UI paths show a not-found page. `/api/` is proxied to backend, never replaced by the SPA HTML.

The connection indicator calls `/api/v1/health` once on mount, with a five-second timeout and manual retry on error. It reports application connectivity, not database or pipeline readiness.

## Build and checks in Docker

```sh
docker build --target test -t blueskypulse-dashboard:test dashboard
docker build -t blueskypulse-dashboard:local dashboard
```

The `test` target runs lint, TypeScript checks, Vitest tests and production build. Runtime builds do not run the test target. `package-lock.json` must be generated with the approved versions and committed before a reproducible build is accepted; do not replace `npm ci` with an unlocked install.

For optional host development with Node 22.12 or newer: `npm ci`, then `npm run dev`. The Vite server alone does not proxy the API; use the Docker deployment for end-to-end connectivity. The CSS uses local system font fallbacks and does not require Google Fonts access.

See [feature requirements](../docs/features/01-app-foundation/1-requirements.md) and [infra instructions](../infra/README.md).

## Source layout and account state

`src/app` assembles providers, route guards and layouts. `src/features/{auth,workspace,health,br1}` owns its API, types, hooks, pages/components. `src/lib/http.ts` handles same-origin cookies, typed errors and memory-only CSRF. Shared form feedback is in `components/shared`, global CSS in `styles/globals.css`. No auth token is stored in localStorage.

The bootstrap distinguishes loading, anonymous, authenticated and unavailable. A failed database/network request offers retry instead of falsely signing out. A protected action returning 401 clears account/workspace state. Register does not sign in automatically. Settings honor server permissions; backend enforces them independently. Each workspace displays a pending source notice; no invitations, workspace switcher or permission editor yet.

## Feature03 BR1

`APP_ANALYTICS_MODE=live` is the default and reports SOURCE_NOT_CONNECTED. Set `APP_ANALYTICS_MODE=fixture` explicitly on the backend to serve the marked BR1 demo. Fixture bounds are 2026-10-26 to 2026-11-02 UTC; default window is the last24 hours of those bounds, independent of the machine date. Synthetic posts never enter PG/ClickHouse, and pipeline binding stays pending. No live adapter is implemented yet.

The application uses a shared navy-black theme for account flows, workspace settings, shell and analytical views. Colors live in semantic CSS variables in src/styles/globals.css; use those variables for new surfaces and chart grid colors.


## Bổ sung: runtime bluesky / infra — 07/11/2026

Các mục phía trên được giữ nguyên. Phần bổ sung này mô tả cấu hình và lệnh chạy hiện hành sau khi tách FE, BE, DB.

React/TypeScript/Vite built into a separate Nginx frontend image. Project bluesky contains frontend/backend/db, each independently logged/restarted. Open http://localhost:3000. Nginx supports SPA deep links and proxies /api without SPA fallback, resolving backend IP changes via Docker DNS.

```sh
# From repository root
docker compose up -d --build --wait
docker compose logs -f frontend
docker buildx build --load --target test -t bluesky-frontend:test dashboard
```

Source follows app/providers/router/layouts, feature modules, shared components and lib/http.ts. Navy-black tokens apply to auth, workspace and analytical views. BR1 fixture metrics/evidence are marked synthetic; other BR routes remain placeholders. Same-origin session cookies, memory-only CSRF and server authorization remain in place.

Optional dev: Node22.12+, npm ci then npm run dev. The dev server alone does not include API/pipeline. Runtime/browser verification is infra/tests/test_split_runtime.py with dashboard/e2e/split-runtime.mjs.

## Bổ sung: format và kiểm tra code — 07/11/2026

Cài dependencies bằng `npm ci` trong `dashboard` trước khi mở TypeScript/React trong IDE. Nếu thiếu `node_modules`, editor có thể báo `JSX.IntrinsicElements` hoặc không tìm thấy `react/jsx-runtime`; không khai báo JSX thành `any` để bỏ qua lỗi. Nếu editor vẫn giữ lỗi sau khi cài, chạy **TypeScript: Restart TS Server**.

- `npm run format`: định dạng TS/TSX, E2E, CSS và cấu hình bằng Prettier.
- `npm run format:check`: kiểm tra định dạng mà không sửa file.
- `npm run lint`: kiểm tra ESLint, gồm một statement mỗi dòng và dùng template literal khi ghép chuỗi.
- `npm run typecheck`: kiểm tra TypeScript và React typings.
- `npm test` và `npm run build`: kiểm tra hành vi và production build.

Prettier dùng thụt dòng 2 spaces, single quotes, semicolon và độ rộng mục tiêu 80 cột. README/AGENTS được loại khỏi formatter để giữ nguyên tài liệu cũ.

## Application language convention — 2026-11-07

English is the default language for all dashboard UI, descriptions, accessibility labels, loading/empty states, and application error messages. Use English for new features and test selectors. The document language is `en`; formatted chart timestamps use `en-US` with the selected IANA timezone. User-entered content and real source posts retain their original languages. Documentation may remain Vietnamese.

## Current source architecture — product modules, 2026-11-08

This section supersedes earlier source-directory examples that mention `features/br1`. Application code is named after product screens and behavior, rather than business requirement numbers.

```text
src/
  app/                          # providers, routes, layouts and navigation
  components/
    charts/TimeSeriesChart.tsx   # aligned time-series rendering, gaps and legend
    data-display/MetricCard.tsx  # presentation of one metric
    shared/FormFeedback.tsx
  features/
    auth/
    workspace/
    health/
    preferences/                # personal viewing choices and onboarding
    topics/
      pages/TopicActivityPage.tsx
      hooks/useTopicActivity.ts
      api/topic-activity.api.ts
      types/topic-activity.types.ts
      components/
        PostVolumeChart.tsx
        PostVolumeFilters.tsx
        PostVolumeTable.tsx
        TopicMetrics.tsx
        TopicRankingList.tsx
        PostEvidenceDrawer.tsx
      lib/viewing-preferences.ts
```

Shared components accept presentation data and callbacks; they do not import feature APIs or know topic/evidence rules. `PostVolumeChart` adapts topic buckets and evidence permissions to `TimeSeriesChart`. The chart uses an ordered, aligned, evenly spaced grid of nonnegative values; nulls are gaps, not zeroes. `TopicMetrics` supplies units and coverage labels to `MetricCard`.

Backend `/analytics/br1/...` URLs and the wire capability `br1` remain compatible at the HTTP adapter. The application-facing capability is `post_volume`. BR1–BR6 remain documentation/query-contract references; they are absent from user-facing navigation and component names. Do not create empty modules or generic chart frameworks for unimplemented screens. Future feature directories should use product concepts such as watchlists, posts, languages, activity and authors.

The topic activity browser script is `dashboard/e2e/topic-activity.mjs`; historical reports and artifact paths remain preserved.

## Watchlist analytics source — Feature05 (implementation)

`features/watchlists` owns `WatchlistActivityPage`, source/query state, mention chart/table and matching-post evidence. `components/charts/TimeBucketBarChart` is independent of watchlist rules and APIs. `MetricCard` is reused for New mentions.

The route remains `/watchlist?watchlist=<id>`. Invalid or unknown selections do not silently switch datasets. Filter edits require Apply; changing watchlist retains the applied window and preserves pending edits. Display timezone affects chart/table/evidence formatting while exact UTC boundaries remain visible. No rule/configuration writes or preference schema changes are introduced.

Full acceptance and main runtime deployment follow the project's separate simplify/test/commit gates.


## Cross-feature naming and time display audit — 2026-11-08

Topic activity now uses intent-revealing loading/action/callback names (`isLoading`, `apply`, `reloadSource`, `changeLabelKind`, `reportError`; component callbacks `onChange`/`onApply`/`onSelect`). Shared `src/lib/display-time.ts` formats applied display timezones for topic and watchlist charts, tables and evidence; raw UTC boundaries remain available. A regression test covers the previous-day timezone conversion across all three topic surfaces. See `docs/features/app-code-audit-2026-11-08.md` for full scope, verification and deferred minor concerns. These working-tree changes are separate from Feature 05 commit `6cbbe4a`.


## Top posts — Feature06 (implementation)

`features/posts` now owns /posts, typed source/query/ranking state, score chart/table and post engagement detail. Draft filters require Apply; scope changes clear old results. Missing/invalid URL selection is explicit and recoverable. Raw interactions and weighted contributions have separate units; only allowed previews/details are displayed. HorizontalBarChart is presentation-only with a scroll viewport on narrow screens, and display time uses shared lib/display-time.ts. IMPLEMENT preview and87 unit checks passed; simplify/full acceptance and main runtime deployment still require their respective approvals.


## Current application team guide

See the [English application runbook and verification guide](../docs/app/README.md) for the current split Docker runtime, test commands and milestone limitations. Earlier sections remain historical context.

## Local development and Tailwind — 2026-11-09

This section supersedes earlier statements that the Vite dev server has no API proxy or that the dashboard uses system fonts only.

Use Node.js 22.12 or newer. From this repository:

```sh
cd dashboard
npm ci
npm run dev
```

Open http://127.0.0.1:5173 (use the URL printed by Vite if the port is busy). React/TypeScript runs locally with hot reload; a production build is not required before development. `npm install` also installs dependencies, but `npm ci` reproduces `package-lock.json`. The commands are `npm run build` and `npm run dev`, not `npm build` or `npm dev`.

The dev server binds to loopback and proxies `/api` to `http://127.0.0.1:3000` by default. Keep the existing Docker app running on port 3000: its Nginx forwards API requests to Spring Boot. A frontend dev process alone does not start the backend, PostgreSQL, or pipeline. It accesses the data/session environment of the configured target; use a test backend when you want test data.

For a separately running Spring Boot backend or another Docker app port, set the proxy target before starting Vite:

```sh
APP_API_PROXY_TARGET=http://127.0.0.1:8080 npm run dev
```

`APP_API_PROXY_TARGET` is a dev-server setting, not a browser `VITE_` variable. No credentials belong in this URL. Keep API calls relative to `/api/v1`: Vite proxies cookies and CSRF requests without cross-origin browser calls. The current Docker backend has no host port; its existing frontend proxy at port 3000 is the default reachable target.

To produce the static deployment bundle:

```sh
npm run build
```

Output is `dist/`; production hosting still needs SPA route fallback and an `/api` reverse proxy, as provided by `nginx.conf`.

Styling uses Tailwind CSS 4 with `@tailwindcss/vite`. Edit isolated layout utilities in JSX and shared form/table/state recipes (`@apply`) in `src/styles/globals.css`. Semantic color/font tokens stay centralized there. Tailwind Preflight is intentionally omitted to preserve the existing native element baseline. Font faces are in `src/styles/fonts.css`; WOFF2 subsets and original licenses live in `public/fonts/`. No Google Fonts request is needed at runtime. All analytics and collaboration overlays use the shared native `ModalDialog`, with feature-specific dimensions and content.

## Independent native frontend — 2026-11-10

See the [macOS development guide](../docs/app/macos-development.md). `./app.sh fe-local` starts Vite with foreground logs and a direct API proxy to backend host port8081; the frontend Docker container is not required. This supersedes the earlier proxy default3000. `./app.sh fe-docker` remains available, including `--backend local` when Spring Boot runs on macOS. PostgreSQL is shared through infra; all same-origin session/CSRF behavior remains in place.
