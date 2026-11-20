"""Record stream liveness in PostgreSQL so the app can tell when a stream stops.

Writing a heartbeat must never break the stream: every failure is logged and swallowed.
"""

import logging
import re
import threading

log = logging.getLogger(__name__)

COMPONENTS = {"stream": "processing-source", "stream-interactions": "processing-sink"}
BEAT_SECONDS = 30
MAX_ERROR_CHARS = 500

_URL = re.compile(r"\w+://\S+")
_SECRET = re.compile(r"(?i)(password|passwd|pwd|token|secret|key)\s*[=:]\s*\S+")


def describe_error(exc: BaseException) -> str:
    """Error type plus first line, without URLs or credentials, capped in length."""
    lines = str(exc).strip().splitlines()
    text = f"{type(exc).__name__}: {lines[0] if lines else ''}".rstrip(": ")
    text = _SECRET.sub(r"\1=<hidden>", _URL.sub("<url>", text))
    return text[:MAX_ERROR_CHARS]


def initialize_table(settings) -> None:
    """Create the heartbeat table from the shared backend/db schema file."""
    import psycopg
    from bluesky_processing.config import MODULE_ROOT

    migration = MODULE_ROOT.parent / "backend" / "db" / "004_pipeline_heartbeat.sql"
    if not migration.is_file():
        raise RuntimeError("Heartbeat migration is missing; use the Compose backend/db mount")
    try:
        with psycopg.connect(settings.postgres_dsn.get_secret_value(), connect_timeout=10) as conn:
            conn.execute(migration.read_text(encoding="utf-8"))
    except psycopg.Error:
        raise RuntimeError("Heartbeat table initialization failed; inspect PostgreSQL logs") from None


_START = """
INSERT INTO pipeline_heartbeat (component, run_id, state, started_at, heartbeat_at, dropped_since_start)
VALUES (%(component)s, %(run_id)s, 'running', now(), now(), 0)
ON CONFLICT (component) DO UPDATE SET run_id = EXCLUDED.run_id, state = 'running',
    started_at = now(), heartbeat_at = now(), dropped_since_start = 0,
    last_error = NULL, last_error_at = NULL, last_batch_id = NULL,
    last_batch_at = NULL, last_batch_rows = NULL
"""
_BEAT = """
UPDATE pipeline_heartbeat SET heartbeat_at = now(), dropped_since_start = %(dropped)s
WHERE component = %(component)s AND run_id = %(run_id)s AND state = 'running'
"""
_BATCH = """
UPDATE pipeline_heartbeat SET heartbeat_at = now(), last_batch_id = %(batch_id)s,
    last_batch_at = now(), last_batch_rows = %(rows)s, dropped_since_start = %(dropped)s
WHERE component = %(component)s AND run_id = %(run_id)s
"""
_FINISH = """
UPDATE pipeline_heartbeat SET state = %(state)s, heartbeat_at = now(),
    last_error = COALESCE(%(error)s, last_error),
    last_error_at = CASE WHEN %(error)s IS NULL THEN last_error_at ELSE now() END,
    dropped_since_start = %(dropped)s
WHERE component = %(component)s AND run_id = %(run_id)s
"""


class Heartbeat:
    def __init__(self, settings, component: str, run_id: str, *, interval: float = BEAT_SECONDS, connect=None):
        self.settings = settings
        self.component = component
        self.run_id = run_id
        self.interval = interval
        self._connect = connect or self._open
        self._dropped = 0
        self._enabled = True
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = None

    def _open(self):
        import psycopg

        return psycopg.connect(self.settings.postgres_dsn.get_secret_value(), connect_timeout=5)

    def _write(self, statement: str, **values) -> None:
        if not self._enabled:
            return
        parameters = {"component": self.component, "run_id": self.run_id, "dropped": self._dropped, **values}
        try:
            with self._connect() as conn:
                conn.execute(statement, parameters)
        except Exception as exc:
            if type(exc).__name__ == "UndefinedTable":
                log.warning("pipeline_heartbeat table is missing; run init-postgres. Heartbeat disabled.")
                self._enabled = False
            else:
                log.warning("Heartbeat write failed: %s", describe_error(exc))

    def start(self) -> None:
        self._write(_START)
        self._thread = threading.Thread(target=self._beat, name="heartbeat", daemon=True)
        self._thread.start()

    def _beat(self) -> None:
        while not self._stop.wait(self.interval):
            self._write(_BEAT)

    def batch_done(self, batch_id: int, rows: int) -> None:
        self._write(_BATCH, batch_id=batch_id, rows=rows)

    def dropped(self, count: int) -> None:
        with self._lock:
            self._dropped += count

    def failed(self, exc: BaseException) -> None:
        self._finish("failed", describe_error(exc))

    def stopped(self) -> None:
        self._finish("stopped", None)

    def _finish(self, state: str, error: str | None) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join()
        self._write(_FINISH, state=state, error=error)
