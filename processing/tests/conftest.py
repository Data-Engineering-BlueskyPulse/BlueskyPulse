"""A local HTTP AppView fixture; no requests to the public Bluesky service."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import pytest


@pytest.fixture
def appview_server():
    state = SimpleNamespace(posts={}, requests=[], status=200, headers={}, body=None)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            request = urlparse(self.path)
            assert request.path == "/xrpc/app.bsky.feed.getPosts"
            uris = parse_qs(request.query)["uris"]
            state.requests.append(uris)
            assert len(uris) <= 25
            self.send_response(state.status)
            self.send_header("Content-Type", "application/json")
            for key, value in state.headers.items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(state.body if state.body is not None else json.dumps({
                "posts": [state.posts[u] for u in reversed(uris) if u in state.posts]
            }).encode())

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    state.url = f"http://127.0.0.1:{server.server_port}"
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield state
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


class MemoryCache:
    def __init__(self):
        self.values = {}

    def lookup(self, uris):
        return {uri: self.values[uri] for uri in set(uris) if uri in self.values}

    def remember(self, values):
        return {value["record_uri"]: self.values.setdefault(value["record_uri"], value) for value in values}

    def close(self):
        pass


class RecordingPublisher:
    def __init__(self):
        self.rows = []

    def publish(self, row):
        self.rows.append(row)
        return True

    def flush(self):
        pass

    def close(self):
        pass


@pytest.fixture
def memory_cache():
    return MemoryCache()


@pytest.fixture
def publisher():
    return RecordingPublisher()


@pytest.fixture
def runtime(tmp_path, memory_cache, publisher):
    from bluesky_processing.config import Settings
    from bluesky_processing.enrichment import EnrichmentBuffer

    buffer = EnrichmentBuffer(Settings(_env_file=None), memory_cache, publisher)
    return SimpleNamespace(cache=memory_cache, publisher=publisher, buffer=buffer, close=buffer.close)
