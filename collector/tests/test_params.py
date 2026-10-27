from __future__ import annotations

import pytest

from bluesky_collector.jobs.params import validate_params


def test_valid_operations():
    validate_params({"kinds": ["commit", "sync"], "operations": ["create", "delete"]})


def test_operations_with_empty_kinds_is_valid():
    validate_params({"operations": ["update"]})


def test_unknown_operation_rejected():
    with pytest.raises(ValueError, match="Unknown operations"):
        validate_params({"kinds": ["commit"], "operations": ["remove"]})


def test_operations_without_commit_kind_rejected():
    with pytest.raises(ValueError, match="add 'commit' to kinds"):
        validate_params({"kinds": ["sync"], "operations": ["delete"]})


def test_unknown_kind_rejected():
    with pytest.raises(ValueError, match="Unknown kinds"):
        validate_params({"kinds": ["commits"]})


def test_seq_window_order():
    with pytest.raises(ValueError, match="after_seq"):
        validate_params({"after_seq": 10, "before_seq": 10})


def test_collection_limit():
    with pytest.raises(ValueError, match="100 collections"):
        validate_params({"collections": [f"app.x{i}" for i in range(101)]})
