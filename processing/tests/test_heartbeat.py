from types import SimpleNamespace

from bluesky_processing.heartbeat import Heartbeat, describe_error


class Recorder:
    """Stand-in for a psycopg connection factory; records executed statements."""

    def __init__(self, fail=None):
        self.calls = []
        self.fail = fail

    def __call__(self):
        return self

    def __enter__(self):
        if self.fail:
            raise self.fail
        return self

    def __exit__(self, *exc):
        return False

    def execute(self, statement, parameters):
        self.calls.append((" ".join(statement.split()), parameters))


class UndefinedTable(Exception):
    pass


def make(connect, interval=3600):
    return Heartbeat(SimpleNamespace(), "processing-source", "run1", interval=interval, connect=connect)


def test_describe_error_hides_urls_and_secrets_and_is_bounded():
    exc = RuntimeError("ClickHouse failed at http://user:pw@clickhouse:8123/x password=hunter2\nsecond line")
    text = describe_error(exc)
    assert text.startswith("RuntimeError: ClickHouse failed at <url>")
    assert "hunter2" not in text and "pw@" not in text and "second line" not in text
    assert len(describe_error(RuntimeError("x" * 5000))) == 500


def test_start_clears_previous_error_and_batch_fields():
    connect = Recorder()
    beat = make(connect)
    beat.start()
    statement = connect.calls[0][0]
    assert "last_error = NULL" in statement
    assert "last_batch_id = NULL" in statement


def test_lifecycle_records_start_batch_drops_and_failure():
    connect = Recorder()
    beat = make(connect)
    beat.start()
    beat.dropped(2)
    beat.dropped(1)
    beat.batch_done(287, 10)
    beat.failed(RuntimeError("code 252"))
    statements = [call[0] for call in connect.calls]
    assert statements[0].startswith("INSERT INTO pipeline_heartbeat")
    assert "last_batch_id" in statements[1]
    batch = connect.calls[1][1]
    assert (batch["batch_id"], batch["rows"], batch["dropped"]) == (287, 10, 3)
    finish = connect.calls[-1][1]
    assert finish["state"] == "failed" and finish["error"] == "RuntimeError: code 252"
    assert finish["run_id"] == "run1" and finish["component"] == "processing-source"


def test_clean_stop_keeps_previous_error():
    connect = Recorder()
    beat = make(connect)
    beat.start()
    beat.stopped()
    assert connect.calls[-1][1]["state"] == "stopped"
    assert connect.calls[-1][1]["error"] is None


def test_periodic_beat_runs_without_batches():
    import time

    connect = Recorder()
    beat = make(connect, interval=0.01)
    beat.start()
    time.sleep(0.2)
    beat.stopped()
    assert any(call[0].startswith("UPDATE pipeline_heartbeat SET heartbeat_at = now(), dropped") for call in connect.calls)


def test_write_failures_never_raise():
    beat = make(Recorder(fail=OSError("down")))
    beat.start()
    beat.batch_done(1, 1)
    beat.failed(RuntimeError("x"))


def test_missing_table_disables_heartbeat_after_first_attempt():
    connect = Recorder(fail=UndefinedTable("no table"))
    beat = make(connect)
    beat.start()
    connect.fail = None
    beat.batch_done(1, 1)
    beat.stopped()
    assert connect.calls == []
