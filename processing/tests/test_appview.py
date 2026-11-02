"""HTTP hydration archives raw responses and respects request and retry limits."""

import json
import time

import pytest

from bluesky_processing.appview import AppViewClient
from bluesky_processing.config import Settings


def test_http_get_posts_uses_repeated_uris_and_archives_response(tmp_path, appview_server):
    target = "at://did:plc:author/app.bsky.feed.post/p"
    appview_server.posts[target] = {"uri": target, "record": {"text": "hello"}}
    settings = Settings(_env_file=None, data_dir=tmp_path, appview_url=appview_server.url)
    posts, retry = AppViewClient(settings).get_posts([target])
    assert posts == [appview_server.posts[target]]
    assert retry == 0
    archive = json.loads(next(settings.bronze_dir.rglob('*.json')).read_text())
    assert archive["request"]["uris"] == [target]
    assert json.loads(archive["response_body"])["posts"] == posts
    assert archive["fetched_at"] and archive["http_status"] == 200


@pytest.mark.parametrize("status,body", [(429, b'{"error":"RateLimitExceeded"}'), (503, b'upstream failed'),
                                         (200, b'not-json'), (200, b'{"posts":null}')])
def test_failed_or_invalid_response_is_archived_and_remains_pending(tmp_path, appview_server, status, body):
    appview_server.status = status
    appview_server.body = body
    appview_server.headers = {"Retry-After": "120"}
    client = AppViewClient(Settings(_env_file=None, data_dir=tmp_path, appview_url=appview_server.url))
    before = time.time()
    posts, retry = client.get_posts(["at://did:plc:a/app.bsky.feed.post/p"])
    assert posts == []
    if status == 429:
        assert retry >= before + 120
    archive = json.loads(next(tmp_path.rglob('*.json')).read_text())
    assert archive["response_body"] == body.decode()
    assert archive["http_status"] == status


def test_request_limit_is_validated_before_http():
    client = AppViewClient(Settings(_env_file=None))
    for uris in ([], ["uri"] * 26):
        with pytest.raises(ValueError):
            client.get_posts(uris)
