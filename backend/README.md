# Backend

Spring Boot application foundation (Java 21, Maven). The implemented API is process health only; authentication, workspace permissions, database repositories and BR APIs belong to later features. Existing `db/` migrations remain unchanged and are not run by this application yet.

Run from repository root; Docker is sufficient, no host JDK/Maven required:

```sh
docker build --target test -t blueskypulse-backend:test backend
docker build -t blueskypulse-backend:local backend
docker compose --env-file .env -f infra/docker-compose.yml --profile app up -d --build backend dashboard
```

GET `/api/v1/health` through the dashboard origin returns:

```json
{"status":"UP","service":"blueskypulse-backend"}
```

This endpoint reports the application process, not database, pipeline or collection coverage. Container probes use `/actuator/health/liveness`; `/actuator/health/readiness` is also available internally. Other Actuator endpoints and health details are not exposed. Backend has no published host port. The container runs as a non-root user and shuts down gracefully.

Build the `test` Docker target explicitly to run tests. The normal runtime build packages without running tests; passing a runtime build alone does not mean tests passed. See [feature contract](../docs/features/01-app-foundation/2-contract.md) and [infra instructions](../infra/README.md).
