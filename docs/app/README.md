# BlueskyPulse application guide

This is the current team entrypoint for the Spring Boot backend and React dashboard. Historical sections in other READMEs remain for context; use the commands here for the split application runtime.

- [Develop frontend and backend on macOS](macos-development.md)
- [Run Docker application services and inspect logs](local-runtime.md)
- [Run verification and find evidence](verification.md)
- [Milestone 1 status and remaining work](milestone-1-status.md)

Frontend and backend can run independently on macOS or in Docker: both native, native FE with Docker BE, Docker FE with native BE, or both Docker. App containers belong to Compose project `blueskyapp` (`./app.sh docker-up` or `docker compose up -d --build --wait` from the root starts both); persistent development PostgreSQL belongs to the existing `infra` project and stores app tables in schema `app`. All four combinations use that same development database. The dashboard calls the backend through the frontend's same-origin `/api` proxy; it does not query ClickHouse directly.

The implemented demo includes real registration/login, persisted sessions, one workspace per user, viewing preferences and analytics pages for topics, watchlists, posts, languages, authors, activity hours and Overview. In the default `live` mode the backend reads ClickHouse once `APP_CLICKHOUSE_URL` (native) or `APP_CLICKHOUSE_DOCKER_URL` (Docker) is set; otherwise analytics pages report the source as not connected. `fixture` mode serves labelled synthetic data for tests and demos. A running container or successful health check does not prove pipeline data availability.

Local runtime needs Docker with Compose for PostgreSQL. Native frontend development additionally needs Node 22.12+ and npm; native backend development needs Java 21 and Maven. The macOS guide covers installation, IDE debugging, logs and builds. Application verification separately needs Python 3.11 or newer on macOS or Linux, a local Docker daemon, and network access to pull pinned images and locked development dependencies. Its disposable PostgreSQL remains isolated from the persistent development database. Host Java, Maven and Node are unnecessary for the documented Docker verification command. Native Windows and remote TCP/SSH Docker daemons are unsupported by this verifier; no WSL certification is claimed.

Keep secrets in an untracked root `.env`. Keep existing volumes and processing checkpoints. Do not use volume deletion, replay/backfill or rollup rebuild as routine app troubleshooting.
