#!/usr/bin/env bash
# Spark checkpoints reference Kafka offsets. After Kafka data is wiped or topics recreated,
# delete checkpoints and restart both streams (processing-source + processing-sink).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
COMPOSE=(docker compose --env-file .env -f infra/docker-compose.yml)

echo "Stopping processing-stream and processing-sink..."
"${COMPOSE[@]}" --profile pipeline stop processing-stream processing-sink 2>/dev/null || true

echo "Removing Spark checkpoints..."
rm -rf processing/data/checkpoints/processing-live processing/data/checkpoints/interaction-sink
mkdir -p processing/data/checkpoints/processing-live processing/data/checkpoints/interaction-sink

echo "Starting streams with fresh checkpoints (--checkpoint creates a new run when empty)..."
"${COMPOSE[@]}" --profile pipeline up -d processing-stream processing-sink

echo "Done. If the counter consumer also ran before the Kafka reset, reset its group:"
echo "  docker compose --env-file .env -f infra/docker-compose.yml exec kafka \\"
echo "    /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server kafka:9092 \\"
echo "    --group bluesky-counter --reset-offsets --to-latest --all-topics --execute"