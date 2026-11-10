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


## Bổ sung: runtime bluesky / infra — 07/11/2026

Các mục phía trên được giữ nguyên. Phần bổ sung này mô tả cấu hình và lệnh chạy hiện hành sau khi tách FE, BE, DB.

Spring Boot3.5/Java21 API in project bluesky, separate from frontend and PostgreSQL. Source modules cover auth/user/workspace/permissions/analytics/BR1. PostgreSQL is the runtime database; H2 remains test-only for optional host tests. Flyway vendor-specific migrations preserve the PostgreSQL V1 unchanged. App schema/session storage is separate from infra pipeline jobs/dictionaries.

From repository root:

```sh
docker compose up -d --build --wait
docker compose logs -f backend
docker buildx build --load --target test -t bluesky-backend:test backend
docker compose --env-file .env -f infra/docker-compose.test.yml run --rm backend-tests
```

Backend has no host port by default; frontend proxies same-origin /api to internal8080. No SPA/static fallback exists in the API container. Authentication remains PBKDF2, rotated JDBC session, HttpOnly/SameSite cookie, CSRF and fresh membership permissions. Readiness checks DB; liveness is process-only. DB errors return JSON503 before frontend proxy timeout.

Default app URL is jdbc:postgresql://db:5432/bluesky?currentSchema=app. APP_ANALYTICS_MODE=fixture serves fixed marked BR1 data; live mode remains unavailable until a scoped adapter exists. No app data is implicitly fetched from infra ClickHouse.

## Bổ sung: format Java — 07/11/2026

Java dùng Spotless Maven plugin và Google Java Format; ESLint áp dụng cho JavaScript/TypeScript ở dashboard.

Chạy từ `backend` với Java 21 và Maven:

- `mvn spotless:apply`: định dạng source Java và Java test.
- `mvn spotless:check`: kiểm tra định dạng mà không sửa file.
- `mvn test`: chạy kiểm thử backend; cấu hình test mặc định dùng H2 riêng.

Formatter không sửa SQL migration hoặc nội dung tài liệu cũ.

## Application language convention — 2026-11-07

All application error messages and field validation messages must be written in English, including authentication, authorization, session, availability, and analytics errors. Keep API error codes and HTTP statuses stable. Do not translate user-entered content or real source posts. English demo posts use matching `en` language metadata. Documentation may remain Vietnamese.

## Watchlist analytics source — Feature05 (implementation)

The working source adds read-only `/api/v1/analytics/watchlists/meta`, `/catalogue`, `/{id}/series` and `/{id}/evidence`. Counts represent new post-create mentions per watchlist, rather than keyword hits or current matching-post inventory. Frozen matched keywords supply evidence; no synchronous rematching or AppView request is used.

Read requires `analytics.read` and `watchlists.read`; evidence additionally requires `evidence.read`. Fixture `watchlist-demo-v1` has bounded, deterministic data. Live mode reports unavailable without fixture fallback. Existing topic endpoints remain compatible; window validation is shared through `AnalyticsWindow`. No schema/data/pipeline migrations or new dependencies.

Implementation checks and pending container verification are recorded in `docs/features/05-watchlist-analytics/`; this source note does not imply the main runtime has been redeployed.


## Cross-feature naming audit — 2026-11-08

Account lookup/conversion and topic fixture/service variables now use descriptive names; existing HTTP/wire/fixture contracts are retained. The backend BR1 compatibility facade remains a documented legacy naming exception; frontend modules use product terminology. See `docs/features/app-code-audit-2026-11-08.md` for the review, optional typed-operation refactor and checks. No migration, role-policy or pipeline change is included.


## Top posts source — Feature06 (implementation)

`modules/posts` adds read-only `/api/v1/analytics/posts/{meta,catalogue,ranking,detail}` and an additive global top_posts capability. Ranking uses received interaction events in the window, retaining self-engagement and older target posts; checked integer weights are applied to every candidate before Top N with URI tie order. Preview is redacted without evidence.read; detail checks that action separately. Fixture and live-unavailable modes preserve source truth. No migration, pipeline write or ClickHouse adapter is included. Current implementation checks are in docs/features/06-top-posts/4-implementation-checks.md; full acceptance and deployment remain separate gates.


## Current application team guide

See the [English application runbook and verification guide](../docs/app/README.md) for the current split Docker runtime, test commands and milestone limitations. Earlier sections remain historical context.

## Native macOS backend and shared PostgreSQL — 2026-11-10

See the [macOS Java/Maven setup and debugging guide](../docs/app/macos-development.md). Run `./app.sh be-local` from the root for foreground Spring Boot logs, or add `--debug` to attach an IDE at loopback5005. Host API defaults to8081 and the application schema lives in infra PostgreSQL. `./app.sh be-docker` remains available independently. No separate persistent app DB is started.
