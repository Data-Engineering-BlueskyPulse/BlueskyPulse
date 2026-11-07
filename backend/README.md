# Backend

Spring Boot 3.5 / Java 21. Feature 02 adds registration, password login, PostgreSQL-backed sessions, one workspace per user and membership-scoped permissions. Fixture BR1 analytics is implemented; live analytics and collector provisioning remain future features.

Source follows `vn.blueskypulse.backend/modules/<feature>/{controller,service,repository,dto}` with `security` for session/filter configuration and `common/exception` for shared API errors and input validation. Only needed layers are created. Tests mirror modules; HTTP integration tests live under `integration`.

## Run with Docker

From repository root (no host JDK/Maven required):

```sh
docker compose --env-file .env -f infra/docker-compose.yml --profile app up -d --build backend dashboard
```

Open http://localhost:3000. Register, log in, then create a workspace. Metadata and Spring Session tables are managed by Flyway exclusively in schema `app`. Existing `backend/db/` CLI migrations and pipeline tables in `public` are not run or modified by this app. Creating a workspace creates a pending pipeline binding only.

Auth uses PBKDF2, HttpOnly `BSPSESSION`, SameSite=Lax, 30-minute idle timeout and CSRF on mutations, including register/login/logout. Set `APP_SESSION_COOKIE_SECURE=true` when serving over HTTPS. App accounts have workspace roles, not platform-wide admin authority. No invite, role-edit or override-edit API is exposed in this feature.

GET `/api/v1/health` returns `{"status":"UP","service":"blueskypulse-backend"}` for the process. `/actuator/health/liveness` is process-only; readiness includes PostgreSQL. Other Actuator endpoints remain unexposed and protected. Backend has no published host port and runs non-root.

## Development verification

```sh
docker compose --env-file .env -f infra/docker-compose.test.yml -p blueskypulse-app-test run --build --rm backend-tests
```

The backend Docker `test` target **compiles** tests and packages Maven dependencies; building it does not execute tests. The command above executes `mvn verify` against the standalone PostgreSQL tmpfs fixture. Test data must never use the demo database. Normal runtime builds package without running tests.

See [feature 02 contract](../docs/features/02-account-workspace/2-contract.md) and [infra lifecycle](../infra/README.md). Full browser/restart verification is recorded in the feature's test phase, separately from development checks.

## Feature03 BR1

`APP_ANALYTICS_MODE=live` is the default and reports SOURCE_NOT_CONNECTED. Set `APP_ANALYTICS_MODE=fixture` explicitly on the backend to serve the marked BR1 demo. Fixture bounds are 2026-10-26 to 2026-11-02 UTC; default window is the last24 hours of those bounds, independent of the machine date. Synthetic posts never enter PG/ClickHouse, and pipeline binding stays pending. No live adapter is implemented yet.
