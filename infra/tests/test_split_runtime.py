"""Coordinate destructive checks only in the disposable bluesky-test project."""

import argparse
import json
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[2]
PROJECT = "bluesky-test"
DATABASE = "bluesky_test"
BROWSER_IMAGE = (
    "mcr.microsoft.com/playwright:v1.56.1-noble@"
    "sha256:f1e7e01021efd65dd1a2c56064be399f3e4de00fd021ac561325f2bfbb2b837a"
)
EXPECTED_PHASES = {"restart", "db-offline", "db-online"}


class SplitRuntimeCoordinator:
    def __init__(self, docker_command, evidence_directory):
        self.docker_command = docker_command
        self.evidence_directory = evidence_directory

    def run_docker(self, *arguments):
        return subprocess.check_output(
            self.docker_command + list(arguments), text=True
        ).strip()

    def inspect_service(self, service):
        return json.loads(self.run_docker("inspect", f"{PROJECT}-{service}-1"))[0]

    def validate_isolation(self):
        for service in ["db", "backend", "frontend"]:
            container = self.inspect_service(service)
            assert container["Config"]["Labels"]["com.docker.compose.project"] == PROJECT
            assert not container["HostConfig"]["PortBindings"]

    def execute_sql(self, statement):
        return self.run_docker(
            "exec", f"{PROJECT}-db-1", "psql", "-X", "-v", "ON_ERROR_STOP=1",
            "-U", "bluesky", "-d", "postgres", "-At", "-c", statement,
        )

    def clear_phase_files(self):
        paths = [self.evidence_directory / "phase"]
        paths.extend(self.evidence_directory.glob("*.done"))
        for path in paths:
            path.unlink(missing_ok=True)

    def restart_backend(self):
        self.run_docker("restart", f"{PROJECT}-backend-1")
        for _ in range(60):
            container = self.inspect_service("backend")
            if container["State"]["Health"]["Status"] == "healthy":
                # Let nginx's resolver TTL expire before the browser reloads.
                time.sleep(5)
                return
            time.sleep(0.5)
        raise AssertionError("Backend did not recover")

    def perform_phase(self, phase):
        if phase == "restart":
            self.restart_backend()
        elif phase == "db-offline":
            self.execute_sql(f"ALTER DATABASE {DATABASE} ALLOW_CONNECTIONS false")
            self.execute_sql(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                f"WHERE datname='{DATABASE}'"
            )
        elif phase == "db-online":
            self.execute_sql(f"ALTER DATABASE {DATABASE} ALLOW_CONNECTIONS true")
        else:
            raise AssertionError(f"Unknown phase: {phase}")

    def coordinate_browser(self, browser_process):
        completed_phases = set()
        deadline = time.monotonic() + 180
        phase_path = self.evidence_directory / "phase"
        while browser_process.poll() is None:
            if time.monotonic() > deadline:
                raise TimeoutError("Split runtime test timeout")
            phase = phase_path.read_text() if phase_path.exists() else ""
            if phase and phase not in completed_phases:
                self.perform_phase(phase)
                completed_phases.add(phase)
                (self.evidence_directory / f"{phase}.done").write_text("ok")
            time.sleep(0.1)
        assert browser_process.returncode == 0
        assert completed_phases == EXPECTED_PHASES

    def run_browser(self, browser_tools):
        browser_name = f"{PROJECT}-browser"
        browser_process = subprocess.Popen(self.docker_command + [
            "run", "--rm", "--name", browser_name,
            "--network", f"{PROJECT}_default",
            "-v", f"{browser_tools.resolve()}:/tools:ro",
            "-v", f"{ROOT / 'dashboard/e2e'}:/tests:ro",
            "-v", f"{self.evidence_directory}:/evidence",
            BROWSER_IMAGE, "node", "/tests/split-runtime.mjs",
        ])
        try:
            self.coordinate_browser(browser_process)
        finally:
            # Restore DB access even when browser assertions or coordinator phases fail.
            try:
                self.execute_sql(f"ALTER DATABASE {DATABASE} ALLOW_CONNECTIONS true")
            finally:
                if browser_process.poll() is None:
                    self.run_docker("rm", "-f", browser_name)
                    browser_process.wait(timeout=15)
                self.clear_phase_files()


def parse_arguments():
    parser = argparse.ArgumentParser()
    parser.add_argument("--docker-config")
    parser.add_argument("--docker-host")
    parser.add_argument("--browser-tools", type=Path, required=True)
    parser.add_argument("--evidence-directory", type=Path)
    return parser.parse_args()


def main():
    arguments = parse_arguments()
    docker_command = ["docker"]
    if arguments.docker_config:
        docker_command += ["--config", arguments.docker_config]
    if arguments.docker_host:
        docker_command += ["--host", arguments.docker_host]
    evidence_directory = (
        arguments.evidence_directory
        or ROOT / "docs/features/03b-split-runtime/evidence"
    )
    coordinator = SplitRuntimeCoordinator(docker_command, evidence_directory)
    coordinator.validate_isolation()
    evidence_directory.mkdir(parents=True, exist_ok=True)
    coordinator.clear_phase_files()
    coordinator.run_browser(arguments.browser_tools)


if __name__ == "__main__":
    main()
