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
