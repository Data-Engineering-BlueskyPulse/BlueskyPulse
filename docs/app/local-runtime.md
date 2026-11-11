# Local application runtime

Run commands from the repository root. These commands operate on the main local app; verification uses a separate disposable project.

## 1. Prepare configuration

Install Docker/Compose (Docker Desktop or OrbStack on macOS; a local Docker daemon on Linux). If `.env` does not exist, copy `.env.example` to `.env`, then configure the app password and any required operator settings. Do not replace an existing `.env` or commit it. Review service mappings in [app Compose](../../infra/docker-compose.app.yml).

## 2. Start the shared DB, then build FE and BE

```sh
./app.sh docker-up
docker compose --env-file .env -f infra/docker-compose.app.yml ps
```

Open <http://localhost:3000>. Register, sign in, create a workspace, then save or skip onboarding preferences. The creator has the workspace Admin role. New accounts get their own workspace; invitations (email + one-time code, shown once to the inviting Admin) and member administration are in Workspace settings; no email is sent.

The helper starts shared infra PostgreSQL before the two app containers. The root `compose.yml` only includes this app configuration under project `blueskyapp`; direct `docker compose up -d --build --wait` requires PostgreSQL and its network to be running first.

| Service | Access | Purpose |
| --- | --- | --- |
| frontend | localhost:3000 by default; configurable with DASHBOARD_PORT | Nginx static UI and `/api` proxy |
| backend | localhost:8081 by default; configurable with APP_BACKEND_PORT | Spring Boot API/session/permission enforcement |
| infra postgres | Host port 5432 by default; Docker service postgres:5432 | Shared PostgreSQL; application tables in schema app |

Application and pipeline tables share infra PostgreSQL in separate schemas. Disposable verification uses its own database. Existing optional infra ports include 5432, 8080, 8123, 9000, 9092 and 9094. Inspect actual `docker ps` mappings before diagnosing a conflict.

## 3. Trace one service

```sh
docker compose --env-file .env -f infra/docker-compose.app.yml logs --tail 100 -f frontend
docker compose --env-file .env -f infra/docker-compose.app.yml logs --tail 100 -f backend
docker compose --env-file .env -f infra/docker-compose.yml logs --tail 100 -f postgres
```

Frontend failures usually involve static delivery/proxying; backend logs show API/DB errors; DB logs show persistence/startup errors. Avoid posting credentials, cookies or full environment configuration when sharing diagnostics.

`GET http://localhost:3000/api/v1/health` reports process connectivity, not data freshness. Backend `/actuator/health/readiness` checks PostgreSQL; `/actuator/health/liveness` is process-only. Compose health status and unavailable analytics are different conditions.

## 4. Understand fixture and live mode

`APP_ANALYTICS_MODE=live` is the default. The Docker backend reads ClickHouse through `APP_CLICKHOUSE_DOCKER_URL` (native backend: `APP_CLICKHOUSE_URL`) with the read-only `APP_CLICKHOUSE_*` account; with no URL, analytics pages report the source as not connected. Live numbers only exist for what the pipeline has written; the app never starts collection or processing.

`APP_ANALYTICS_MODE=fixture` serves labelled synthetic datasets, used by tests and browser suites. Fixed fixture windows do not follow the current date. Different pages/panels can have different fixture IDs and counts; do not sum them into a global total.

After changing app configuration, recreate only the backend so it receives the new environment:

```sh
docker compose --env-file .env -f infra/docker-compose.app.yml up -d --no-deps --build --wait backend
```

Saving viewing preferences does not change shared ingestion rules. Saving configuration, where supported by future features, must not be described as applied by processing without actual application evidence.

## 5. Update or restart safely

After obtaining an approved revision, rebuild with the startup command above. Flyway manages the app schema at backend startup. PostgreSQL app data stays in its named volume. For a process restart without rebuilding:

```sh
docker compose --env-file .env -f infra/docker-compose.app.yml restart backend
docker compose --env-file .env -f infra/docker-compose.app.yml ps
```

A restart is not proof of readiness; check Compose health/logs afterward. To stop the app containers, use `stop` with the explicit app Compose file. Do not remove volumes to fix an app error. No automatic deployment or destructive reset is part of the verification workflow.

## 6. Inspect data infra separately

Use the existing [infra guide](../../infra/README.md) and actual [infra Compose](../../infra/docker-compose.yml). Read-only inspection commands:

```sh
docker compose --env-file .env -f infra/docker-compose.yml ps
docker compose --env-file .env -f infra/docker-compose.yml logs --tail 100 processing collector clickhouse
```

These commands do not launch jobs. Container Up does not mean a collector, Spark stream or enrichment worker is executing; live dashboard pages only reflect data those jobs have written to ClickHouse. Replay/backfill and coverage reconciliation remain separate work.

## 7. Independent native/Docker modes

The persistent PostgreSQL service is `infra`'s `postgres`, database `bluesky`, application schema `app`. The app Compose contains only frontend/backend; it does not create a database or app volume. Disposable verification databases remain isolated.

See [macOS development](macos-development.md) for installing Node/JDK21/Maven, running native FE/BE, IDE/JDWP debugging, logs and all four runtime combinations. The default host API port is8081 (Kafka UI can use8080); Vite5173 proxies directly to that backend, and Docker frontend3000 supports either backend target.

From the repository root:

```sh
./app.sh db-up
./app.sh be-docker
./app.sh fe-docker
# Or start both application containers after the shared DB:
./app.sh docker-up
```

These helper commands start only the requested app services and the shared PostgreSQL prerequisite. `fe-docker` does not start a backend implicitly. Direct Compose usage remains available after PostgreSQL/network startup:

```sh
docker compose --env-file .env -f infra/docker-compose.app.yml up -d --no-deps --build --wait backend
docker compose --env-file .env -f infra/docker-compose.app.yml up -d --no-deps --build --wait frontend
```

The backend joins its app network and the external infra network (`APP_INFRA_NETWORK`, default`infra_default`). Native JDBC uses the host PostgreSQL address; Docker JDBC uses `APP_DB_DOCKER_URL` with service hostname`postgres`. `APP_DB_USERNAME/PASSWORD` must match an existing PostgreSQL role. The removed`APP_POSTGRES_PASSWORD` app-container setting no longer creates or controls a database. Existing database credentials are not rotated by changing environment files.

For Docker FE with native BE, use `./app.sh be-local` and `./app.sh fe-docker --backend local`. This route was verified on macOS/OrbStack with BE bound to loopback; an all-interface bind is not required in that setup. Nginx receives its upstream from`API_UPSTREAM` at container startup; changing it requires recreating the frontend, not editing compiled assets.

### Existing app data and rollback

Changing Compose does not copy old app data by itself. For an existing legacy app DB, stop app writers, inspect the target schema, make a protected`pg_dump --format=custom --schema=app` backup from the old database, and restore into infra only when it has no`app` schema. Restore with`pg_restore --single-transaction --no-owner --no-privileges`; check all app table counts and Flyway history before starting the new backend. Preserve pipeline tables and do not use`--clean` against infra. If infra already contains app data, stop and reconcile intentionally rather than overwriting it.

Keep the old stopped app container/volume and protected backup until the new runtime is accepted. To roll back before new app writes, stop the new backend and restore its old Compose connection to the preserved old database. After writes to the shared DB, reverting to the old snapshot loses those newer writes; first back up and reconcile that delta. No helper runs a destructive reset, removes volumes or launches collector/processing jobs.

Containers left under the old project name `bluesky` are not removed automatically. Preserve their database volume and backup during migration; inspect ownership and rollback needs before retiring old containers.
