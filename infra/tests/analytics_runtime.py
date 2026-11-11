"""Coordinate one analytics browser suite against the disposable bluesky-test project.

The browser script requests runtime phases (permission changes, source mode,
backend restart, database outage) by writing phase.json into the evidence
directory; this coordinator performs each phase and acknowledges it with
<request id>.done. Only this process mutates test containers or stored roles.
"""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import time
import uuid

from runtime_support import (
    BROWSER_IMAGE,
    BROWSER_SUITES,
    PROJECT,
    add_portable_arguments,
    browser_labels,
    browser_user_arguments,
    collect_diagnostics,
    compose_command,
    member_role_sql,
    restore_admin_sql,
)

ROOT = Path(__file__).resolve().parents[2]
SUITES = {suite.name: suite for suite in BROWSER_SUITES if suite.coordinated}
RUNTIME_ACTIONS = {
    "restore-permissions",
    "live",
    "fixture",
    "restart-backend",
    "pause-db",
    "resume-db",
}


def parse_arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite", required=True, choices=sorted(SUITES))
    parser.add_argument("--docker-config", required=True)
    parser.add_argument("--docker-host", required=True)
    parser.add_argument("--browser-tools", type=Path, required=True)
    add_portable_arguments(parser, ROOT)
    return parser.parse_args()


class Coordinator:
    def __init__(self, args):
        self.args = args
        self.suite = SUITES[args.suite]
        self.docker = [
            "docker",
            "--config",
            args.docker_config,
            "--host",
            args.docker_host,
        ]
        self.compose = compose_command(self.docker, ROOT, args)
        self.evidence = (
            args.evidence_directory
            or ROOT / "artifacts/app-verification/manual" / self.suite.name
        )
        self.database_paused = False

    def run(self, arguments):
        return subprocess.run(
            self.docker + arguments, check=True, capture_output=True, text=True
        )

    def require_disposable_runtime(self):
        for service in ("frontend", "backend", "db"):
            info = json.loads(self.run(["inspect", f"{PROJECT}-{service}-1"]).stdout)[0]
            labels = info["Config"]["Labels"]
            if labels.get("com.docker.compose.project") != PROJECT:
                raise RuntimeError("Refusing to mutate a different Compose project")
            if (
                self.args.run_id
                and labels.get("vn.blueskypulse.verification") != self.args.run_id
            ):
                raise RuntimeError("Refusing to mutate another verification run")
            if labels.get("com.docker.compose.service") != service:
                raise RuntimeError("Unexpected service label")
            if info["HostConfig"].get("PortBindings"):
                raise RuntimeError("Test services must not publish host ports")
            if any(mount["Type"] in ("volume", "bind") for mount in info["Mounts"]):
                raise RuntimeError(
                    "Test services must not mount persistent application data"
                )
            if service == "db" and not info["HostConfig"].get("Tmpfs"):
                raise RuntimeError("Test database must use tmpfs")

    def wait_for_backend(self):
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            result = subprocess.run(
                self.docker
                + [
                    "exec",
                    f"{PROJECT}-frontend-1",
                    "wget",
                    "-q",
                    "-O",
                    "-",
                    "http://127.0.0.1/api/v1/health",
                ],
                capture_output=True,
                timeout=8,
            )
            if result.returncode == 0:
                return
            time.sleep(1)
        raise TimeoutError("Test backend did not recover")

    def switch_source(self, mode):
        with tempfile.NamedTemporaryFile(mode="w", suffix=".yml") as override:
            override.write(
                f"services:\n  backend:\n    environment:\n      APP_ANALYTICS_MODE: {mode}\n"
            )
            override.flush()
            subprocess.run(
                self.compose
                + [
                    "-f",
                    override.name,
                    "up",
                    "-d",
                    "--no-build",
                    "--force-recreate",
                    "--wait",
                    "backend",
                ],
                check=True,
                capture_output=True,
            )
        self.run(["exec", f"{PROJECT}-frontend-1", "nginx", "-s", "reload"])
        self.wait_for_backend()

    def change_permissions(self, action, user):
        user_id = str(uuid.UUID(user))
        if action == "restore-permissions":
            sql = restore_admin_sql(user_id)
        else:
            sql = member_role_sql(user_id, denied=self.suite.denials[action])
        self.run(
            [
                "exec",
                f"{PROJECT}-db-1",
                "psql",
                "-X",
                "-v",
                "ON_ERROR_STOP=1",
                "-U",
                "bluesky",
                "-d",
                "bluesky_test",
                "-c",
                sql,
            ]
        )

    def perform(self, action, user):
        self.require_disposable_runtime()
        if action in ("live", "fixture"):
            self.switch_source(action)
        elif action == "restore-permissions" or action in self.suite.denials:
            self.change_permissions(action, user)
        elif action == "restart-backend":
            self.run(["restart", f"{PROJECT}-backend-1"])
            self.wait_for_backend()
        elif action == "pause-db":
            self.run(["pause", f"{PROJECT}-db-1"])
            self.database_paused = True
        elif action == "resume-db":
            self.run(["unpause", f"{PROJECT}-db-1"])
            self.database_paused = False
            self.wait_for_backend()
        else:
            raise ValueError(f"Unknown test action: {action}")

    def clear_markers(self):
        for marker in [self.evidence / "phase.json", *self.evidence.glob("*.done")]:
            marker.unlink(missing_ok=True)

    def browser_command(self, container):
        return self.docker + [
            "run",
            "--rm",
            *browser_user_arguments(self.args),
            *browser_labels(self.args),
            "--name",
            container,
            "--network",
            f"{PROJECT}_default",
            "-v",
            f"{self.args.browser_tools.resolve()}:/tools:ro",
            "-v",
            f"{ROOT / 'dashboard/e2e'}:/tests:ro",
            "-v",
            f"{self.evidence}:/evidence",
            BROWSER_IMAGE,
            "node",
            f"/tests/{self.suite.script}",
        ]

    def execute(self):
        self.evidence.mkdir(parents=True, exist_ok=True)
        self.require_disposable_runtime()
        self.clear_markers()
        (self.evidence / self.suite.result).unlink(missing_ok=True)
        container = f"{PROJECT}-{self.suite.name}-browser"
        process = subprocess.Popen(self.browser_command(container))
        completed = set()
        completed_actions = set()
        try:
            deadline = time.monotonic() + self.suite.timeout
            while process.poll() is None:
                if time.monotonic() > deadline:
                    raise TimeoutError(f"{self.suite.name} acceptance timed out")
                phase = self.evidence / "phase.json"
                if phase.exists():
                    request = json.loads(phase.read_text())
                    request_id = str(uuid.UUID(request["id"]))
                    if request_id not in completed:
                        self.perform(request["action"], request["user"])
                        completed.add(request_id)
                        completed_actions.add(request["action"])
                        (self.evidence / f"{request_id}.done").write_text("ok")
                time.sleep(0.2)
            if process.returncode:
                raise RuntimeError(f"{self.suite.name} browser acceptance failed")
            if completed_actions != RUNTIME_ACTIONS | set(self.suite.denials):
                raise RuntimeError("Acceptance did not execute all runtime phases")
            result = json.loads((self.evidence / self.suite.result).read_text())
            if result.get("result") != "PASS":
                raise RuntimeError("Missing successful browser acceptance result")
        finally:
            if process.poll() is None:
                self.run(["rm", "-f", container])
                process.wait(timeout=15)
            if self.database_paused:
                self.run(["unpause", f"{PROJECT}-db-1"])
            diagnostic_errors = collect_diagnostics(self.docker, self.evidence)
            subprocess.run(self.compose + ["down"], check=True, capture_output=True)
            self.clear_markers()
            if diagnostic_errors:
                raise RuntimeError(
                    "Test diagnostics could not be fully collected; see diagnostics/errors.json"
                )


if __name__ == "__main__":
    Coordinator(parse_arguments()).execute()
