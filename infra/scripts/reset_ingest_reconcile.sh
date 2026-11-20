#!/usr/bin/env bash
# Reset Spark checkpoints, optional counter_counts, and re-attach MV check_counter for a clean ingest-time reconcile.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
COMPOSE=(docker compose --env-file .env -f infra/docker-compose.yml)

echo "Stopping pipeline workers..."
"${COMPOSE[@]}" --profile pipeline stop processing-stream processing-sink collector-worker counter-worker 2>/dev/null || true

echo "Clearing Spark checkpoints..."
rm -rf processing/data/checkpoints/processing-live processing/data/checkpoints/interaction-sink
mkdir -p processing/data/checkpoints/processing-live processing/data/checkpoints/interaction-sink

echo "ClickHouse: truncate audit tables (normalized giữ nguyên nếu bạn không reset Kafka)..."
# shellcheck disable=SC2016
"${COMPOSE[@]}" exec -T clickhouse clickhouse-client \
  --user bluesky --password bluesky --database bluesky --multiquery <<'SQL'
TRUNCATE TABLE IF EXISTS counter_counts;
TRUNCATE TABLE IF EXISTS post_changes_check_counter;
TRUNCATE TABLE IF EXISTS interaction_changes_check_counter;
TRUNCATE TABLE IF EXISTS post_watchlist_checks_check_counter;
SQL

echo "Ensure check_counter MVs are attached..."
"${COMPOSE[@]}" --profile tools run --rm --no-deps processing python -m bluesky_processing check-counters --enable

echo "Restarting pipeline..."
"${COMPOSE[@]}" --profile pipeline up -d processing-stream processing-sink collector-worker counter-worker

echo "Done. Grafana: dashboard 'Ingest-time counter reconciliation', filter ingest_time / bucket."