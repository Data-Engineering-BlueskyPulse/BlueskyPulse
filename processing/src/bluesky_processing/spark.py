"""Construct a local Spark session without starting a Kafka consumer."""

import importlib.util
import os
import sys
from typing import TYPE_CHECKING

from bluesky_processing.config import Settings

if TYPE_CHECKING:
    from pyspark.sql import SparkSession


def create_session(settings: Settings) -> "SparkSession":
    if importlib.util.find_spec("pyspark") is None:
        raise RuntimeError(
            "PySpark is not installed. Install the locked processing dependencies "
            "in processing/.venv as described in processing/README.md."
        )

    if settings.spark_master.startswith("local"):
        os.environ["PYSPARK_PYTHON"] = sys.executable
        os.environ["PYSPARK_DRIVER_PYTHON"] = sys.executable

    from pyspark.sql import SparkSession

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
    return builder.getOrCreate()
