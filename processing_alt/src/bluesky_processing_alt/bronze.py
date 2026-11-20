"""Archive raw Kafka records in the same Parquet layout as the primary flow."""

import base64
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pyarrow as pa
import pyarrow.parquet as pq

EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
SCHEMA = pa.schema([
    ("kafka_key", pa.binary()),
    ("raw_value", pa.binary()),
    ("raw_json", pa.string()),
    ("kafka_topic", pa.string()),
    ("kafka_partition", pa.int32()),
    ("kafka_offset", pa.int64()),
    ("kafka_timestamp", pa.timestamp("us", tz="UTC")),
    ("kafka_timestamp_type", pa.int32()),
    ("kafka_headers", pa.list_(pa.struct([("key", pa.string()), ("value", pa.binary())]))),
    ("ingested_at", pa.timestamp("us", tz="UTC")),
])


def binary(value):
    return base64.b64decode(value) if value is not None else None


def bronze_row(record: dict) -> dict:
    value = binary(record["value"])
    return {
        "kafka_key": binary(record["key"]),
        "raw_value": value,
        "raw_json": value.decode("utf-8", errors="replace") if value is not None else None,
        "kafka_topic": record["topic"],
        "kafka_partition": record["partition"],
        "kafka_offset": record["offset"],
        "kafka_timestamp": EPOCH + timedelta(milliseconds=record["timestamp"]) if record["timestamp"] >= 0 else None,
        "kafka_timestamp_type": record["timestamp_type"],
        "kafka_headers": [
            {"key": header["key"], "value": binary(header["value"])} for header in record["headers"]
        ],
        "ingested_at": datetime.now(timezone.utc),
    }


def archive_rows(rows: list[dict], path: Path) -> None:
    if (path / "_SUCCESS").is_file():
        return
    by_date = {}
    for row in rows:
        by_date.setdefault(row["ingested_at"].date(), []).append(row)
    path.mkdir(parents=True, exist_ok=True)
    for date, partition in by_date.items():
        target = path / f"ingest_date={date}"
        target.mkdir(exist_ok=True)
        temporary = target / f".{uuid4().hex}.tmp"
        try:
            pq.write_table(pa.Table.from_pylist(partition, schema=SCHEMA), temporary, compression="snappy")
            os.replace(temporary, target / "part-00000.parquet")
        finally:
            temporary.unlink(missing_ok=True)
    # A replay after midnight may regenerate an incomplete cohort under a different date.
    partitions = {f"ingest_date={date}" for date in by_date}
    for orphan in path.glob("ingest_date=*/part-00000.parquet"):
        if orphan.parent.name not in partitions:
            orphan.unlink()
    (path / "_SUCCESS").touch()


def inspect_bronze(root: Path) -> dict:
    result = {}
    for marker in sorted(root.glob("run_id=*/batch_id=*/_SUCCESS")):
        for path in marker.parent.glob("ingest_date=*/part-*.parquet"):
            fields = ["kafka_topic", "kafka_partition", "kafka_offset"]
            metadata = pq.ParquetFile(path).read(columns=fields)
            for row in metadata.to_pylist():
                key = (row["kafka_topic"], row["kafka_partition"])
                count, low, high = result.get(key, (0, row["kafka_offset"], row["kafka_offset"]))
                result[key] = (count + 1, min(low, row["kafka_offset"]), max(high, row["kafka_offset"]))
    return result
