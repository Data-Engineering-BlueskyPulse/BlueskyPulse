"""Public AppView hydration; demo failures are logged and dropped, without archival."""

import http.client
import json
import logging
import urllib.error
import urllib.parse
import urllib.request

GET_POSTS_MAX_URIS = 25
log = logging.getLogger(__name__)


class AppViewClient:
    def __init__(self, settings):
        self.settings = settings

    def get_posts(self, uris: list[str]) -> list:
        if not 0 < len(uris) <= GET_POSTS_MAX_URIS:
            raise ValueError("getPosts requires between 1 and 25 URIs")
        request = urllib.request.Request(
            str(self.settings.appview_url).rstrip("/") + "/xrpc/app.bsky.feed.getPosts?" +
            urllib.parse.urlencode({"uris": uris}, doseq=True),
            headers={"Accept": "application/json", "User-Agent": "BlueSkyPulse-processing"},
        )
        try:
            with urllib.request.urlopen(request, timeout=self.settings.appview_timeout_seconds) as response:
                posts = json.load(response)["posts"]
            if not isinstance(posts, list):
                raise ValueError("Invalid posts response")
            return posts
        except (urllib.error.URLError, TimeoutError, OSError, http.client.HTTPException,
                ValueError, KeyError, TypeError):
            log.warning("AppView request failed or returned invalid metadata; dropping target group")
            return []
