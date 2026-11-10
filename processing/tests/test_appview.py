"""AppView performs one bounded request, without retry state or raw archival."""

import pytest
from bluesky_processing.appview import AppViewClient
from bluesky_processing.config import Settings


def test_get_posts_uses_repeated_uris_without_writing_bronze(tmp_path, appview_server):
    target = "at://did:plc:author/app.bsky.feed.post/p"
    appview_server.posts[target] = {"uri": target, "record": {"text": "hello"}}
    settings = Settings(_env_file=None, data_dir=tmp_path, appview_url=appview_server.url)
    assert AppViewClient(settings).get_posts([target]) == [appview_server.posts[target]]
    assert appview_server.requests == [[target]]
    assert not list(tmp_path.rglob('*.json'))


@pytest.mark.parametrize("status,body", [(429, b'{}'), (503, b'failed'), (200, b'not-json'),
                                        (200, b'{"posts":null}')])
def test_failed_response_is_dropped_without_retry_or_archival(tmp_path, appview_server, status, body):
    appview_server.status, appview_server.body = status, body
    appview_server.headers = {"Retry-After": "120"}
    client = AppViewClient(Settings(_env_file=None, data_dir=tmp_path, appview_url=appview_server.url))
    assert client.get_posts(["at://did:plc:a/app.bsky.feed.post/p"]) == []
    assert len(appview_server.requests) == 1 and not list(tmp_path.rglob('*.json'))


def test_request_limit_is_validated_before_http():
    client = AppViewClient(Settings(_env_file=None))
    for uris in ([], ["uri"] * 26):
        with pytest.raises(ValueError):
            client.get_posts(uris)
