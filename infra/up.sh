#!/usr/bin/env bash
# Usage: infra/up.sh [--with-pipeline | --full]
#   default        infra + app (postgres, kafka, clickhouse, hazelcast, tool shells, dashboard)
#   --with-pipeline  + collector-worker, processing-stream, processing-sink
#   --full           pipeline + counter-worker + grafana (+ counter ClickHouse migration once)
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${1:-}"
DATA=(docker compose --env-file .env -f infra/docker-compose.yml)
"${DATA[@]}" up -d --wait postgres kafka clickhouse hazelcast
"${DATA[@]}" --profile init run --rm --no-deps kafka-init
"${DATA[@]}" --profile tools up -d --wait collector processing counter kafka-ui
if [[ "$MODE" == "--with-pipeline" || "$MODE" == "--full" ]]; then
  echo "Applying ClickHouse upgrades (ingest_time, check_counter tables/MVs) ..."
  "${DATA[@]}" --profile tools run --rm --no-deps processing python -m bluesky_processing migrate-clickhouse
  if grep -qE '^[[:space:]]*PROCESSING_CLICKHOUSE_CHECK_COUNTERS_ENABLED=true' .env; then
    echo "Attaching check_counter materialized views ..."
    "${DATA[@]}" --profile tools run --rm --no-deps processing python -m bluesky_processing check-counters --enable
  fi
  # Processing stream (latest offsets), interaction sink, then Jetstream collector.
  "${DATA[@]}" --profile pipeline up -d processing-stream processing-sink collector-worker
fi
if [[ "$MODE" == "--full" ]]; then
  "${DATA[@]}" --profile tools run --rm --no-deps counter bluesky-counter init-clickhouse
  "${DATA[@]}" --profile pipeline up -d counter-worker
  "${DATA[@]}" --profile observability up -d grafana
fi
./app.sh docker-up
