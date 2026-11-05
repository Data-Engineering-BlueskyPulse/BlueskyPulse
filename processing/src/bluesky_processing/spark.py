"""Construct Spark sessions with an optional verified local Kafka classpath."""

import importlib.util
import importlib.metadata
import os
import sys
from typing import TYPE_CHECKING

from bluesky_processing.config import Settings

if TYPE_CHECKING:
    from pyspark.sql import SparkSession


def create_session(settings: Settings, *, with_kafka: bool = False) -> "SparkSession":
    if importlib.util.find_spec("pyspark") is None:
        raise RuntimeError(
            "PySpark is not installed. Install the locked processing dependencies "
            "in processing/.venv as described in processing/README.md."
        )

    if settings.spark_master.startswith("local"):
        os.environ["PYSPARK_PYTHON"] = sys.executable
        os.environ["PYSPARK_DRIVER_PYTHON"] = sys.executable

    from pyspark.sql import SparkSession

    kafka_jars = []
    if with_kafka:
        from bluesky_processing.kafka_dependencies import verified_kafka_jars

        kafka_jars = verified_kafka_jars(settings)
    settings.cache_dir.mkdir(parents=True, exist_ok=True)
    builder = (
        SparkSession.builder.master(settings.spark_master)
        .appName(settings.spark_app_name)
        .config("spark.sql.session.timeZone", "UTC")
        .config("spark.sql.shuffle.partitions", settings.spark_shuffle_partitions)
        .config("spark.sql.warehouse.dir", (settings.cache_dir / "warehouse").as_uri())
        .config("spark.jars.ivy", str(settings.cache_dir / "ivy"))
        .config("spark.local.dir", str(settings.cache_dir / "spark-local"))
        .config("spark.pyspark.python", sys.executable)
        .config("spark.pyspark.driver.python", sys.executable)
        .config("spark.ui.enabled", "false")
    )
    if settings.spark_master.startswith("local"):
        builder = builder.config("spark.driver.bindAddress", "127.0.0.1").config(
            "spark.driver.host", "127.0.0.1"
        )
    if kafka_jars:
        classpath = os.pathsep.join(str(path) for path in kafka_jars)
        builder = builder.config("spark.driver.extraClassPath", classpath).config(
            "spark.executor.extraClassPath", classpath
        )
    session = builder.getOrCreate()
    if with_kafka and session.version != importlib.metadata.version("pyspark"):
        session.stop()
        raise RuntimeError("Running Spark does not match the locked PySpark/Kafka connector version")
    return session
