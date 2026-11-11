"""The backend normalises catalogue input in Java; both sides must agree on these cases."""

import json
from pathlib import Path

import pytest

from bluesky_processing.hashtags import normalize_hashtag
from bluesky_processing.topics import normalize_keyword, validate_topic_id
from bluesky_processing.watchlists import validate_watchlist_id

CASES = json.loads(
    (Path(__file__).resolve().parents[2] / "contracts" / "catalogue-normalisation.json").read_text(encoding="utf-8")
)


def outcome(normalise, value):
    try:
        return normalise(value)
    except ValueError:
        return None


@pytest.mark.parametrize("case", CASES["hashtags"], ids=lambda case: repr(case["input"]))
def test_hashtags(case):
    assert outcome(normalize_hashtag, case["input"]) == case["expected"]


@pytest.mark.parametrize("case", CASES["keywords"], ids=lambda case: repr(case["input"]))
def test_keywords(case):
    assert outcome(normalize_keyword, case["input"]) == case["expected"]


@pytest.mark.parametrize("case", CASES["ids"], ids=lambda case: repr(case["input"]))
def test_ids(case):
    assert outcome(validate_topic_id, case["input"]) == case["expected"]
    assert outcome(validate_watchlist_id, case["input"]) == case["expected"]


def test_rule_lists_are_deduplicated_and_sorted_by_code_point():
    case = CASES["sorted_keywords"]
    assert sorted({normalize_keyword(word) for word in case["input"]}) == case["expected"]
