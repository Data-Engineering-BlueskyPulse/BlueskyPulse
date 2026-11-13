#!/usr/bin/env bash
# Full BlueskyPulse data pipeline (collector + processing stream + sink).
# Run from repository root: ./infra/run-pipeline-flow.sh
# Optional: ./infra/run-pipeline-flow.sh --with-grafana
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
COMPOSE=(docker compose --env-file .env -f infra/docker-compose.yml)

echo "==> Build images (skip if already built)"
"${COMPOSE[@]}" build collector processing

echo "==> Start infrastructure"
"${COMPOSE[@]}" up -d --wait postgres kafka clickhouse hazelcast

echo "==> Kafka topics"
"${COMPOSE[@]}" --profile init run --rm --no-deps kafka-init

echo "==> Tool containers"
"${COMPOSE[@]}" --profile tools up -d collector processing

echo "==> Bootstrap DB / schema"
"${COMPOSE[@]}" exec -T collector bluesky-collector db migrate
"${COMPOSE[@]}" exec -T processing python -m bluesky_processing prepare-kafka
"${COMPOSE[@]}" exec -T processing python -m bluesky_processing init-postgres
"${COMPOSE[@]}" exec -T processing python -m bluesky_processing init-clickhouse

if ! "${COMPOSE[@]}" exec -T collector bluesky-collector job list 2>/dev/null | grep -q processing-realtime-create; then
  echo "==> Create realtime collector job"
  "${COMPOSE[@]}" exec -T collector bluesky-collector job create-realtime \
    --name processing-realtime-create \
    --collections app.bsky.feed.post,app.bsky.feed.like,app.bsky.feed.repost \
    --kinds commit --operations create \
    --topic bsky.raw.jetstream.live
fi

echo "==> Start pipeline (stream -> sink -> collector worker)"
"${COMPOSE[@]}" --profile pipeline up -d processing-stream processing-sink
sleep 5
"${COMPOSE[@]}" --profile pipeline up -d collector-worker

if [[ "${1:-}" == "--with-grafana" ]]; then
  "${COMPOSE[@]}" --profile observability up -d grafana
  echo "Grafana: http://127.0.0.1:${GRAFANA_PORT:-3001}"
fi

echo ""
echo "==> Pipeline running. Tail logs:"
echo "  ${COMPOSE[*]} --profile pipeline logs -f processing-stream"
echo "  ${COMPOSE[*]} --profile pipeline logs -f collector-worker"
echo ""
echo "Stop:"
echo "  ${COMPOSE[*]} --profile pipeline stop collector-worker processing-sink processing-stream"
