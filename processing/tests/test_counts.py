"""Unit tests for processing pipeline count helpers."""
from __future__ import annotations

from unittest.mock import MagicMock

from bluesky_processing.counts import (
    PipelineCountEmitter,
    build_count_row,
    emit_counts,
    rows_for_interaction_candidates,
    rows_for_sink,
)


def test_rows_for_interaction_candidates():
    rows = rows_for_interaction_candidates({"like": 2, "repost": 1}, "abc", 3)
    assert len(rows) == 2
    totals = {row["interaction_type"]: row["count"] for row in rows}
    assert totals == {"like": 2, "repost": 1}
    assert all(row["source_key"] == "abc:3" for row in rows)


def test_emit_counts_swallows_clickhouse_errors():
    client = MagicMock()
    client.insert_pipeline_counts.side_effect = RuntimeError("down")
    emit_counts(client, [build_count_row(service="x", stage="s", source_key="k", count=1)])
    client.insert_pipeline_counts.assert_called_once()


def test_pipeline_count_emitter_sequence():
    emitter = PipelineCountEmitter(service="processing-stream", run_id="run1", client=None)
    emitter.record("enrichment.published", interaction_type="like")
    emitter.emit()
    assert emitter._seq == 1
