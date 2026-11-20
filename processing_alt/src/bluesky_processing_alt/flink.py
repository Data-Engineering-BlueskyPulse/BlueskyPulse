"""Build and execute the two Flink DataStream jobs."""

import json
import sys
import time

from pyflink.common import Configuration, Types, WatermarkStrategy
from pyflink.datastream import RuntimeExecutionMode, StreamExecutionEnvironment
from pyflink.datastream.connectors.kafka import (
    KafkaOffsetResetStrategy, KafkaOffsetsInitializer, KafkaSource, KafkaTopicPartition,
)
from pyflink.java_gateway import get_gateway

from bluesky_processing.clickhouse import ClickHouseClient

from .operators import InteractionOutput, RawProcessing
from .runs import finish_available_now, latest_restore_point, prepare_offsets


def create_environment(checkpoint_directory=None, restore=None) -> StreamExecutionEnvironment:
    configuration = Configuration()
    configuration.set_string("restart-strategy.type", "none")
    configuration.set_integer("python.fn-execution.bundle.size", 1)
    configuration.set_string("python.executable", sys.executable)
    if checkpoint_directory is not None:
        configuration.set_string("execution.checkpointing.storage", "filesystem")
        configuration.set_string("execution.checkpointing.dir", checkpoint_directory.as_uri())
        configuration.set_string("execution.checkpointing.externalized-checkpoint-retention", "RETAIN_ON_CANCELLATION")
    if restore is not None:
        recovery = get_gateway().jvm.org.apache.flink.configuration.StateRecoveryOptions
        configuration.set_string(recovery.SAVEPOINT_PATH.key(), restore.as_uri())
    environment = StreamExecutionEnvironment.get_execution_environment(configuration)
    environment.set_runtime_mode(RuntimeExecutionMode.STREAMING)
    environment.set_parallelism(1)
    return environment


def kafka_source(environment, settings, run, offsets, *, interactions: bool):
    jars = [settings.flink_connector_dir / name for name in ("kafka.jar", "kafka-envelope.jar")]
    if not all(path.is_file() for path in jars):
        raise RuntimeError("Flink Kafka connector or envelope adapter is missing")
    environment.add_jars(*(path.resolve().as_uri() for path in jars))
    topic = settings.kafka_interaction_topic if interactions else settings.kafka_topic

    def initializer(positions):
        return KafkaOffsetsInitializer.offsets(
            {KafkaTopicPartition(topic, int(partition)): offset for partition, offset in positions.items()},
            KafkaOffsetResetStrategy.NONE,
        )

    builder = (KafkaSource.builder()
               .set_bootstrap_servers(settings.kafka_bootstrap)
               .set_topics(topic)
               .set_group_id(f"blueskypulse-flink-{'sink' if interactions else 'source'}-{run.run_id}")
               .set_starting_offsets(initializer(offsets["start"]))
               .set_property("commit.offsets.on.checkpoint", "false")
               .set_property("partition.discovery.interval.ms", "-1"))
    if "end" in offsets:
        builder.set_bounded(initializer(offsets["end"]))
    # The public PyFlink builder exposes only value deserialization.
    builder._j_builder.setDeserializer(get_gateway().jvm.vn.blueskypulse.processing.KafkaEnvelope())
    return builder.build()


def run_stream(settings, run, *, interactions: bool, available_now: bool):
    client = ClickHouseClient(settings)
    if interactions:
        client.check_interaction_target()
    else:
        client.check_target()

    offsets = prepare_offsets(run, settings, interactions=interactions, available_now=available_now)
    directory = run.checkpoint / "flink" / offsets["generation"]
    restore = latest_restore_point(directory)
    environment = create_environment(directory / "checkpoints", restore)
    environment.enable_checkpointing(settings.flink_checkpoint_interval_ms)
    source = kafka_source(environment, settings, run, offsets, interactions=interactions)
    output = InteractionOutput(settings, run) if interactions else RawProcessing(settings, run)
    name = "processing-alt-interaction-sink" if interactions else "processing-alt-live"
    (environment.from_source(source, WatermarkStrategy.no_watermarks(), "Kafka", type_info=Types.STRING())
     .uid("kafka-source").set_parallelism(settings.flink_source_parallelism)
     # The primary flow has one shared enrichment buffer and AppView rate limiter.
     .key_by(lambda _: "output", key_type=Types.STRING())
     .process(output, output_type=Types.STRING()).name(name).uid("buffered-output").set_parallelism(1))

    job = environment._j_stream_execution_environment.executeAsync(name)
    print(json.dumps({"query_id": job.getJobID().toString(), "run_id": run.run_id,
                      "restored_from": str(restore) if restore else None,
                      "checkpoint_path": str(run.checkpoint), "clickhouse_database": settings.clickhouse_database}),
          flush=True)
    try:
        result = job.getJobExecutionResult()
        while not result.isDone():
            time.sleep(0.2)
        result.get()
    except KeyboardInterrupt:
        directory.joinpath("savepoints").mkdir(parents=True, exist_ok=True)
        format_type = get_gateway().jvm.org.apache.flink.core.execution.SavepointFormatType.CANONICAL
        job.stopWithSavepoint(False, (directory / "savepoints").as_uri(), format_type).get()
        return
    if available_now:
        finish_available_now(run, offsets)


def smoke_test() -> None:
    environment = create_environment()
    values = environment.from_collection(["flink"], type_info=Types.STRING()).map(
        str.upper, output_type=Types.STRING()
    )
    with values.execute_and_collect() as result:
        if list(result) != ["FLINK"]:
            raise RuntimeError("Unexpected Flink smoke-test result")
    print(json.dumps({"engine": "Apache Flink", "status": "ok"}))
