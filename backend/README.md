# Backend

Spring Boot 3.5 / Java 21 API: accounts, PostgreSQL-backed sessions, workspaces, roles and permissions, invitations, catalogue management, pipeline status and read-only analytics (topics, watchlists, top posts, authors, languages, activity hours).

Source follows `vn.blueskypulse.backend/modules/<feature>/{controller,service,repository,dto}`, with `security` for session/filter configuration and `common/exception` for shared API errors. HTTP integration tests live under `integration`.

## Data sources

- App metadata and Spring Session tables live in schema `app` of the shared infra PostgreSQL, managed by Flyway from `db/migration/postgresql`. Pipeline tables in `public` (`backend/db/*.sql`) belong to processing and are not migrated by the app.
- Analytics read ClickHouse when `APP_ANALYTICS_MODE=live` (default) and a ClickHouse URL is set; without one, analytics endpoints return 409 `SOURCE_NOT_CONNECTED`. `APP_ANALYTICS_MODE=fixture` serves the marked synthetic demo data in `src/main/resources/fixtures`, used by tests and browser suites.
- Numbers and charts read the ClickHouse rollups. Only the post lists behind them read normalized tables: the BR1 and watchlist "posts" drawers (totals still come from the rollups). Top posts ranks from the rollups and gets author and text from the public Bluesky AppView (`app.bsky.feed.getPosts`, no token) through a small cache; `APP_APPVIEW_URL` overrides it and a blank value turns it off, so those previews show as missing.

## Run

From the repository root, see the [application runbook](../docs/app/README.md) (`./app.sh be-local` for a native backend, Docker compose for the split runtime) and the [macOS setup guide](../docs/app/macos-development.md).

## Verify

Run from `backend/` with Java 21 (Spotless crashes on newer JDKs):

- `mvn spotless:apply` / `mvn spotless:check`: format Java sources.
- `mvn test`: runs against a throwaway PostgreSQL, by default `127.0.0.1:55432/bluesky_test` (the `docker run` command is in `src/test/resources/application.properties`); override with `APP_DB_URL`/`APP_DB_USERNAME`/`APP_DB_PASSWORD`. Never point tests at a database with data to keep.

The full app suite (backend tests on PostgreSQL tmpfs, dashboard checks, browser suites) is `python3 infra/scripts/verify_app.py`; see [verification](../docs/app/verification.md).

API error and validation messages are English; keep error codes and HTTP statuses stable.
