# Run the app on macOS

Run every command from the repository root. PostgreSQL always runs in the existing `infra` Docker project (database `bluesky`, schema `app`, port `5432`); both setups below share it, so data is the same whichever way you start FE/BE. Need: Docker Desktop or OrbStack, `python3`, and an untracked root `.env` (copy `.env.example` if missing, never commit it).

| Variable | Default | Used for |
| --- | --- | --- |
| `APP_BACKEND_PORT` | `8081` | Backend host port (native and Docker) |
| `APP_FRONTEND_PORT` | `5173` | Native Vite port |
| `DASHBOARD_PORT` | `3000` | Docker Nginx port |
| `APP_DB_URL`, `APP_DB_DOCKER_URL`, `APP_DB_USERNAME`, `APP_DB_PASSWORD` | infra PostgreSQL | Native backend uses `APP_DB_URL` (127.0.0.1); Docker backend uses `APP_DB_DOCKER_URL` (`postgres` hostname) |
| `APP_ANALYTICS_MODE` | `live` | Reads ClickHouse via `APP_CLICKHOUSE_URL` (native) / `APP_CLICKHOUSE_DOCKER_URL` (Docker); empty URL reports the source as not connected. `fixture` serves labelled synthetic data |

Start PostgreSQL once, in either setup:

```sh
./app.sh db-up          # start infra PostgreSQL and wait until healthy
```

## 1. Local (native) backend and frontend

Extra tools: Java 21 + Maven for the backend, Node 22.12+ + npm for the frontend. The launcher finds Homebrew `openjdk@21` or `.local-tools/jdk-21` by itself; otherwise export `JAVA_HOME` first. Install only what is missing:

```sh
brew install openjdk@21 maven   # backend tools
brew install node@22            # frontend tools
```

Run each service in its own terminal; both stay in the foreground, log there and stop with Ctrl+C.

```sh
./app.sh be-local               # mvn spring-boot:run on 127.0.0.1:8081, Flyway migrates schema app
./app.sh be-local --debug       # same, plus JDWP debugger on 127.0.0.1:5005 (suspend=n)
./app.sh fe-local               # Vite on http://localhost:5173, proxies /api to the backend port
```

`fe-local` runs `npm ci` only when `dashboard/node_modules` is missing. Restart `be-local` after Java changes; Vite hot-reloads frontend changes.

Mix with Docker when useful: `./app.sh be-docker` then `./app.sh fe-local` (native FE, Docker BE), or `./app.sh be-local` then `./app.sh fe-docker --backend local` (Docker FE reaching the native BE through `host.docker.internal:8081`).

Health checks and packaging:

```sh
curl --fail http://127.0.0.1:8081/api/v1/health              # backend process is up
curl --fail http://127.0.0.1:8081/actuator/health/readiness  # backend reaches PostgreSQL
cd backend && mvn -DskipTests package                       # target/blueskypulse-backend.jar
cd dashboard && npm run build                                # production bundle in dashboard/dist
```

Backend tests run on PostgreSQL; run them through the isolated verifier (`python3 infra/scripts/verify_app.py --suite checks`, see [verification.md](verification.md)) rather than against your development database. IDE run configuration for `vn.blueskypulse.backend.BlueskyPulseApplication`: `APP_DB_URL=jdbc:postgresql://127.0.0.1:5432/bluesky?currentSchema=app`, the infra DB credentials, `APP_ANALYTICS_MODE=live` with the `APP_CLICKHOUSE_*` values (or `fixture` for synthetic data), `SERVER_PORT=8081`, `SERVER_ADDRESS=127.0.0.1`, `APP_SESSION_COOKIE_SECURE=false`.

## 2. Docker backend and frontend (Compose project `blueskyapp`)

[infra/docker-compose.app.yml](../../infra/docker-compose.app.yml) defines two containers, `blueskyapp-backend-1` and `blueskyapp-frontend-1`, under project name `blueskyapp` (Compose only accepts lowercase, so "BlueSkyApp" is written this way). No host Java, Maven or Node is needed. The root [compose.yml](../../compose.yml) includes the same file, so the plain `docker compose` form below works too.

```sh
./app.sh docker-up                     # start PostgreSQL, then build and start both containers in one compose run
docker compose up -d --build --wait    # same two containers without the launcher (reads root .env automatically)
```

Open <http://localhost:3000>. Nginx serves the dashboard and proxies `/api` to the backend; the backend is also published on `127.0.0.1:8081`.

```sh
docker compose ps                      # container state and health
./app.sh be-logs                       # follow backend logs (./app.sh fe-logs for frontend)
./app.sh be-stop                       # stop one container (./app.sh fe-stop); PostgreSQL keeps running
docker compose up -d --no-deps --build --wait backend   # rebuild only the backend after a config/code change
docker compose down                    # remove both app containers; app data stays in the infra PostgreSQL volume
```

`./app.sh be-docker` and `./app.sh fe-docker` start one container each with the same compose file. Rebuild is required for Docker to pick up source changes; the frontend image is a production build.

Do not delete infra volumes or run a volume prune to fix a connection error; existing volume credentials win over `.env` changes. Verification (isolated PostgreSQL, browser suites) is in [verification.md](verification.md); Docker operations detail is in [local-runtime.md](local-runtime.md).
