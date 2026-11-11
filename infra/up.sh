#!/usr/bin/env bash
# Usage: infra/up.sh [--with-pipeline]
# --with-pipeline also starts the collector worker and both processing streams in the background.
set -euo pipefail
cd "$(dirname "$0")/.."
DATA=(docker compose --env-file .env -f infra/docker-compose.yml)
"${DATA[@]}" up -d --wait postgres kafka clickhouse
"${DATA[@]}" --profile init run --rm --no-deps kafka-init
"${DATA[@]}" --profile tools up -d --wait collector processing kafka-ui
if [[ "${1:-}" == "--with-pipeline" ]]; then
  # Source stream first (it reads from latest), then the sink, then the collector.
  "${DATA[@]}" --profile pipeline up -d processing-stream processing-sink
  "${DATA[@]}" --profile pipeline up -d collector-worker
fi
./app.sh docker-up
