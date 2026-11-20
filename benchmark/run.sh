#!/usr/bin/env bash
set -euo pipefail
umask 077

cd "$(dirname "$0")"
compose=(docker compose --project-name blueskypulse-benchmark --env-file /dev/null -f compose.yml)
export BENCH_UID
BENCH_UID=$(id -u)
export BENCH_GID
BENCH_GID=$(id -g)

usage() {
    cat <<'HELP'
Usage:
  benchmark/run.sh build
  benchmark/run.sh collect [posts=1001] [timeout_seconds=1800]
  benchmark/run.sh run [rates=20,50] [seconds_per_trial=20] [repetitions=3]
  benchmark/run.sh stop

Set BENCH_CAPTURE to a capture ID to reuse a particular dataset.
Set BENCH_JETSTREAM_HOST to select the Jetstream host for collection.
HELP
}

positive_integer() {
    if [[ ! "$1" =~ ^[1-9][0-9]{0,7}$ ]]; then
        echo "Expected a positive integer: $1" >&2
        exit 2
    fi
}

new_id() {
    date -u "+%Y%m%d_%H%M%S_${RANDOM}"
}

tool() {
    "${compose[@]}" run --rm --no-deps tools "$@"
}

run_cli() {
    "${compose[@]}" run --rm --no-deps "$@"
}

container=""
log_file=""
probe_pid=""
cleanup() {
    if [[ -n "$container" ]] && docker inspect "$container" >/dev/null 2>&1; then
        docker stop -t 45 "$container" >/dev/null
        docker logs "$container" >"$log_file" 2>&1
        docker rm "$container" >/dev/null
    fi
    container=""
    if [[ -n "$probe_pid" ]]; then
        wait "$probe_pid" || true
        probe_pid=""
    fi
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

wait_for_offsets() {
    local path=$1 pattern=$2
    for ((retry=0; retry<120; retry++)); do
        if [[ "$(docker inspect -f '{{.State.Running}}' "$container")" != "true" ]]; then
            docker logs --tail 24 "$container" >&2
            return 1
        fi
        if docker exec "$container" find "$path" -path "$pattern" -type f -print -quit 2>/dev/null | grep -q .; then
            return
        fi
        sleep 1
    done
    echo "Engine did not capture startup offsets. See $log_file" >&2
    return 1
}

wait_for_spark_commit() {
    # Spark can finish writing ClickHouse before it commits the micro-batch.
    docker exec "$container" python -c '
from pathlib import Path
from time import monotonic, sleep

root = Path("/app/processing/data/checkpoints/processing-live")
deadline = monotonic() + 45
while monotonic() < deadline:
    offsets = list(root.glob("*/offsets/[0-9]*"))
    if offsets:
        latest = max(offsets, key=lambda file: int(file.name))
        if (latest.parent.parent / "commits" / latest.name).is_file():
            break
    sleep(0.5)
else:
    raise SystemExit("Spark did not commit the final micro-batch")
'
}

start_resource_probe() {
    local samples=$1 errors=$2
    docker exec -i "$container" python -u - <resources.py >"$samples" 2>"$errors" &
    probe_pid=$!
    for ((retry=0; retry<40; retry++)); do
        if ! kill -0 "$probe_pid" 2>/dev/null; then
            cat "$errors" >&2
            return 1
        fi
        if [[ -s "$samples" ]]; then return; fi
        sleep 0.25
    done
    echo "Resource probe did not start. See $errors" >&2
    return 1
}

collect() {
    local count=$1 timeout=$2 id location
    positive_integer "$count"
    positive_integer "$timeout"
    "${compose[@]}" up -d --wait postgres kafka

    id=$(new_id)
    location="captures/$id"
    mkdir -p "data/$location"
    export BENCH_CONFIG_DB="capture_$id"
    export BENCH_RAW_TOPIC="benchmark.capture.$id"
    "${compose[@]}" exec -T postgres createdb -U bluesky "$BENCH_CONFIG_DB"
    tool topics "$BENCH_RAW_TOPIC" "$BENCH_RAW_TOPIC.dlq"
    run_cli collector db migrate
    run_cli collector job create-realtime --name "$id" --topic "$BENCH_RAW_TOPIC" \
        --collections app.bsky.feed.post --kinds commit --operations create
    container="bpb_capture_$id"
    log_file="data/$location/collector.log"
    "${compose[@]}" run -d --no-deps --name "$container" collector worker run --types realtime --concurrency 1
    tool capture "$BENCH_RAW_TOPIC" "$location" "$count" "$timeout"
    cleanup
    printf '%s\n' "$id" >data/latest-capture
    echo "Dataset: benchmark/data/$location"
}

seed_rules() {
    local rules_file=$1
    local lines=() topic_flags=()
    mapfile -t lines <"$rules_file"
    run_cli spark init-postgres
    for label in "${lines[@]:1}"; do
        run_cli spark track-hashtag --hashtag="$label"
        topic_flags+=(--topic-hashtag="$label")
    done
    run_cli spark set-topic --topic-id benchmark-tagged --name "Benchmark hashtag topic" "${topic_flags[@]}"
    run_cli spark set-watchlist --watchlist-id benchmark-keyword --name "Benchmark keyword" --keyword "${lines[0]}"
}

run_benchmark() {
    local rates_csv=$1 seconds=$2 repeats=$3 id capture_id suite dataset minimum maximum attempts
    local rate repetition engine output
    local rates=()
    local -A seen_rates=()
    if [[ ! "$rates_csv" =~ ^[1-9][0-9]{0,7}(,[1-9][0-9]{0,7})*$ ]]; then
        echo "Expected comma-separated positive event rates" >&2
        exit 2
    fi
    positive_integer "$seconds"
    positive_integer "$repeats"
    IFS=, read -r -a rates <<<"$rates_csv"
    minimum=${rates[0]}
    maximum=${rates[0]}
    for rate in "${rates[@]}"; do
        if [[ -n "${seen_rates[$rate]:-}" ]]; then
            echo "Repeated replay rate: $rate" >&2
            exit 2
        fi
        seen_rates[$rate]=1
        if ((rate < minimum)); then minimum=$rate; fi
        if ((rate > maximum)); then maximum=$rate; fi
    done

    capture_id=${BENCH_CAPTURE:-}
    if [[ -z "$capture_id" && -f data/latest-capture ]]; then
        capture_id=$(<data/latest-capture)
    fi
    if [[ ! "$capture_id" =~ ^[0-9]{8}_[0-9]{6}_[0-9]+$ ]]; then
        echo "No complete capture selected. Run collect first" >&2
        exit 2
    fi
    dataset="captures/$capture_id"
    id=$(new_id)
    suite="results/$id"
    mkdir -p "data/$suite"
    echo "Results: benchmark/data/$suite"
    "${compose[@]}" up -d --wait postgres kafka clickhouse hazelcast
    tool plan "$dataset" "$suite/rules.json" "$((minimum * seconds))" "$((maximum * seconds))" >"data/$suite/rules.txt"
    export BENCH_CONFIG_DB="config_$id"
    "${compose[@]}" exec -T postgres createdb -U bluesky "$BENCH_CONFIG_DB"
    seed_rules "data/$suite/rules.txt" >"data/$suite/config.log"
    if ! "${compose[@]}" run --rm --no-deps --entrypoint python spark -c 'from bluesky_processing.config import Settings; from bluesky_processing.kafka_dependencies import verified_kafka_jars; verified_kafka_jars(Settings())' >"data/$suite/spark-kafka.log" 2>&1; then
        run_cli spark prepare-kafka >>"data/$suite/spark-kafka.log" 2>&1 || {
            echo "Spark Kafka connector preparation failed. See benchmark/data/$suite/spark-kafka.log" >&2
            return 1
        }
    fi

    attempts=0
    for rate in "${rates[@]}"; do
        for ((repetition=1; repetition<=repeats; repetition++)); do
            for engine in spark flink; do
                ((attempts+=1))
                export BENCH_RAW_TOPIC="benchmark.replay.$id.$attempts"
                export BENCH_RESULT_DB="benchmark_${id}_${attempts}"
                output="trial-$rate-$repetition-$engine"
                echo "$engine · $rate events/s · repetition $repetition"
                tool topics "$BENCH_RAW_TOPIC" "$BENCH_RAW_TOPIC.enriched"
                tool database "$BENCH_RESULT_DB"
                run_cli "$engine" init-clickhouse >"data/$suite/$output.setup.log"
                container="bpb_${id}_${attempts}"
                log_file="data/$suite/$output.log"
                "${compose[@]}" run -d --no-deps --name "$container" "$engine" stream >/dev/null
                if [[ "$engine" == spark ]]; then
                    wait_for_offsets /app/processing/data/checkpoints '*/sources/0/0'
                else
                    wait_for_offsets /app/processing_alt/data/checkpoints '*/flink-offsets.json'
                fi
                start_resource_probe "data/$suite/$output.resources.jsonl" "data/$suite/$output.resources.log"
                tool measure "$engine" "$dataset" "$suite/rules.json" "$suite/$output.json" \
                    "$BENCH_RAW_TOPIC" "$rate" "$seconds" 120
                if [[ "$engine" == spark ]]; then
                    wait_for_spark_commit
                fi
                cleanup
            done
        done
    done
    tool summary "$suite"
    echo "Comparison: benchmark/data/$suite/trials.csv, latency-p95.png and resources.png"
}

case "${1:-}" in
    build|collect|run|stop)
        mkdir -p data
        exec 9>data/.lock
        flock -n 9 || { echo "A benchmark command is already running" >&2; exit 1; }
        ;;
esac

case "${1:-}" in
    build) "${compose[@]}" build collector spark flink tools ;;
    collect) collect "${2:-1001}" "${3:-1800}" ;;
    run) run_benchmark "${2:-20,50}" "${3:-20}" "${4:-3}" ;;
    stop) "${compose[@]}" stop postgres kafka clickhouse hazelcast ;;
    -h|--help) usage ;;
    *) usage >&2; exit 2 ;;
esac
