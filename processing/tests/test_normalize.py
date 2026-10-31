"""Content normalization must preserve source text and Vietnamese characters."""

import json
import unicodedata

import pytest

from bluesky_processing.normalize import normalize_post_content


def test_post_content_combines_facets_and_tags_without_duplicates():
    text = unicodedata.normalize("NFD", "HỌC Spark #DữLiệu")
    record = {
        "text": text,
        "langs": ["vi-VN", "en"],
        "tags": ["SPARK", unicodedata.normalize("NFD", "DữLiệu")],
        "facets": [{"features": [
            {"$type": "app.bsky.richtext.facet#tag", "tag": "Spark"},
            {"$type": "app.bsky.richtext.facet#tag", "tag": "DỮLIỆU"},
            {"$type": "app.bsky.richtext.facet#link", "uri": "https://example.com"},
        ]}],
    }
    raw, match, lang, hashtags = normalize_post_content(json.dumps(record))
    assert raw == text
    assert match == "học spark #dữliệu"
    assert lang == "vi"
    assert hashtags == ["dữliệu", "spark"]


@pytest.mark.parametrize("langs, expected", [
    (None, "unknown"), ([], "unknown"), (["bad language"], "unknown"),
    ([""], "unknown"), (["en-US"], "en"), (["zh-Hant-TW"], "zh"),
])
def test_empty_text_and_unknown_language_are_valid(langs, expected):
    assert normalize_post_content(json.dumps({"text": "", "langs": langs})) == ("", "", expected, [])


def test_hashtags_come_from_tags_and_facets_instead_of_scanning_plain_text():
    assert normalize_post_content(json.dumps({"text": "#plain-text"}))[3] == []
