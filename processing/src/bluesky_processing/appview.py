"""Public AppView getPosts client with per-request raw L4 archival."""

import http.client
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from uuid import uuid4

GET_POSTS_MAX_URIS = 25


class AppViewClient:
    def __init__(self, settings):
        self.settings = settings

    def get_posts(self, uris: list[str]) -> tuple[list, float]:
        if not 0 < len(uris) <= GET_POSTS_MAX_URIS:
            raise ValueError("getPosts requires between 1 and 25 URIs")
        request = urllib.request.Request(
            str(self.settings.appview_url).rstrip("/") + "/xrpc/app.bsky.feed.getPosts?" +
            urllib.parse.urlencode({"uris": uris}, doseq=True),
            headers={"Accept": "application/json", "User-Agent": "BlueSkyPulse-processing"},
        )
        status = None
        raw = b""
        error = None
        retry_at = 0
        try:
            with urllib.request.urlopen(request, timeout=self.settings.appview_timeout_seconds) as response:
                status = response.status
                raw = response.read()
        except urllib.error.HTTPError as exc:
            status, raw = exc.code, exc.read()
            if status == 429:
                value = exc.headers.get("Retry-After", "60")
                try:
                    retry_at = time.time() + max(0, float(value))
                except ValueError:
                    try:
                        retry_at = parsedate_to_datetime(value).timestamp()
                    except (ValueError, TypeError, OverflowError):
                        retry_at = time.time() + 60
        except (urllib.error.URLError, TimeoutError, OSError, http.client.HTTPException):
            error = "network_or_timeout"
        fetched_at = datetime.now(timezone.utc)
        directory = self.settings.bronze_dir / "appview" / fetched_at.strftime("%Y-%m-%d")
        directory.mkdir(parents=True, exist_ok=True)
        path = directory / f"{uuid4().hex}.json"
        payload = {"endpoint": "app.bsky.feed.getPosts", "request": {"uris": uris},
                   "fetched_at": fetched_at.isoformat(), "http_status": status, "error": error,
                   "response_body": raw.decode("utf-8", errors="replace")}
        with path.open("x", encoding="utf-8") as stream:
            json.dump(payload, stream, ensure_ascii=False)
            stream.flush()
            os.fsync(stream.fileno())
        if status != 200:
            return [], retry_at
        try:
            posts = json.loads(raw)["posts"]
            if not isinstance(posts, list):
                return [], retry_at
            return posts, retry_at
        except (ValueError, KeyError, TypeError):
            return [], retry_at
