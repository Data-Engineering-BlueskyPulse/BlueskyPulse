"""Ensure pipeline_counts is part of the init-clickhouse migration set."""
from pathlib import Path


def test_pipeline_counts_migration_present():
    migrations = Path(__file__).resolve().parents[2] / "clickhouse" / "migrations"
    assert (migrations / "008_pipeline_counts.sql").is_file()
    text = (migrations / "008_pipeline_counts.sql").read_text(encoding="utf-8")
    assert "pipeline_counts" in text
    assert "ReplacingMergeTree" in text
