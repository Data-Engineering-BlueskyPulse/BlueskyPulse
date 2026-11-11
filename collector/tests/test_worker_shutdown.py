"""The CLI must unwind worker cleanup on Docker's SIGTERM."""
import os
import signal
import subprocess
import sys
import time

import pytest


@pytest.mark.skipif(os.name == "nt", reason="Docker/Linux and macOS signal handling")
def test_worker_sigterm_runs_cleanup(tmp_path):
    ready, cleaned = tmp_path / "ready", tmp_path / "cleaned"
    program = '''
import asyncio
from pathlib import Path
from unittest.mock import patch
from bluesky_collector.cli import worker_run
class Worker:
    def __init__(self, **kwargs): pass
    async def run(self):
        Path(%r).touch()
        try:
            await asyncio.Future()
        finally:
            Path(%r).touch()
with patch('bluesky_collector.jobs.scheduler.Scheduler', Worker):
    worker_run(types='realtime', concurrency=1, dsn='unused')
''' % (str(ready), str(cleaned))
    process = subprocess.Popen([sys.executable, "-c", program], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        deadline = time.monotonic() + 5
        while not ready.exists() and process.poll() is None and time.monotonic() < deadline:
            time.sleep(0.02)
        assert ready.exists(), "Worker did not start"
        process.send_signal(signal.SIGTERM)
        stdout, stderr = process.communicate(timeout=5)
        assert cleaned.exists(), stderr.decode()
        assert process.returncode == 0, stderr.decode()
    finally:
        if process.poll() is None:
            process.kill()
        process.communicate()
