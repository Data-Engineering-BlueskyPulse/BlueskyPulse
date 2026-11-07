#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
DATA=(docker compose --env-file .env -f infra/docker-compose.yml)
"${DATA[@]}" up -d --wait postgres kafka clickhouse
"${DATA[@]}" --profile init run --rm --no-deps kafka-init
"${DATA[@]}" --profile tools up -d --wait collector processing kafka-ui
docker compose up -d --build --wait
