"""Inspect configuration or check the Spark runtime; no ingestion jobs yet."""

import argparse
import json

from pydantic import ValidationError

from bluesky_processing.config import Settings


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["config", "check-spark"])
    args = parser.parse_args()
    try:
        settings = Settings()
    except ValidationError as exc:
        parser.exit(2, json.dumps(exc.errors(include_input=False, include_url=False), default=str) + "\n")

    if args.command == "config":
        print(json.dumps(settings.model_dump(mode="json", exclude={"clickhouse_password"}), indent=2))
        return

    from bluesky_processing.spark import create_session

    try:
        spark = create_session(settings)
    except RuntimeError as exc:
        parser.exit(2, f"{exc}\n")
    try:
        result = spark.range(1).count()
        if result != 1:
            raise RuntimeError(f"Unexpected Spark smoke-test result: {result}")
        print(json.dumps({
            "spark_version": spark.version,
            "rows": result,
            "timezone": spark.conf.get("spark.sql.session.timeZone"),
            "driver_host": spark.sparkContext.getConf().get("spark.driver.host"),
            "driver_bind_address": spark.sparkContext.getConf().get("spark.driver.bindAddress"),
            "ui_enabled": spark.sparkContext.getConf().get("spark.ui.enabled"),
        }))
    finally:
        spark.stop()


if __name__ == "__main__":
    main()
