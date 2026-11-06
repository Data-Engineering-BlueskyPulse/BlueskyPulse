# Dashboard

React/TypeScript/Vite application shell, served by Nginx. The sidebar follows the prototype navigation; all business pages explicitly show “Chưa triển khai”. There are no analytical metrics or login forms yet.

From repository root:

```sh
docker compose --env-file .env -f infra/docker-compose.yml --profile app up -d --build backend dashboard
```

Open http://localhost:3000. Set `DASHBOARD_PORT` in the terminal to override the port; the frontend bundle contains no secret or environment file. Reloading `/topics` and other known UI paths is supported. Unknown UI paths show a not-found page. `/api/` is proxied to backend, never replaced by the SPA HTML.

The connection indicator calls `/api/v1/health` once on mount, with a five-second timeout and manual retry on error. It reports application connectivity, not database or pipeline readiness.

## Build and checks in Docker

```sh
docker build --target test -t blueskypulse-dashboard:test dashboard
docker build -t blueskypulse-dashboard:local dashboard
```

The `test` target runs lint, TypeScript checks, Vitest tests and production build. Runtime builds do not run the test target. `package-lock.json` must be generated with the approved versions and committed before a reproducible build is accepted; do not replace `npm ci` with an unlocked install.

For optional host development with Node 22.12 or newer: `npm ci`, then `npm run dev`. The Vite server alone does not proxy the API; use the Docker deployment for end-to-end connectivity. The CSS uses local system font fallbacks and does not require Google Fonts access.

See [feature requirements](../docs/features/01-app-foundation/1-requirements.md) and [infra instructions](../infra/README.md).
