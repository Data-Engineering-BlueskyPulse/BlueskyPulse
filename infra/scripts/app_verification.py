"""Docker-only application verification, isolated from application/data projects."""

from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
import os
import shlex
from pathlib import Path
import platform
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid
import xml.etree.ElementTree as ET

from infra.tests.runtime_support import (
    BROWSER_IMAGE,
    BROWSER_SUITES,
    collect_diagnostics,
)

try:
    import fcntl
except ImportError:
    fcntl = None

ROOT = Path(__file__).resolve().parents[2]
PROJECT = "bluesky-test"
OWNER_LABEL = "vn.blueskypulse.verification"
NODE_IMAGE = "node:22-alpine@sha256:0e1754758c2df4cfa3e68d59e2e1b7374bb7fd9ea6328eaaacf15cc934af8202"
ACTIONLINT_IMAGE = "rhysd/actionlint:1.7.11@sha256:6f03470d0152251d7f07f7c4dc019dbe7024c72cd952f839544c7798843efa8f"
TOOLING_TESTS = (
    "test_coordinator_options.py",
    "test_app_verification.py",
    "test_app_ci_contract.py",
    "test_app_docs.py",
)


class Refusal(RuntimeError):
    """A safety precondition failed; do not adopt or clean existing resources."""


@dataclass
class VerificationOptions:
    suite: str = "full"
    frontend_test_paths: list[str] | None = None
    docker_config: str | None = None
    docker_host: str | None = None
    output: Path | None = None
    root: Path = ROOT


def require_local_host(host, system=None):
    if (system or platform.system()) not in ("Darwin", "Linux"):
        raise Refusal("Use macOS or Linux with a local Docker daemon.")
    if not host.startswith("unix:///"):
        raise Refusal("Only local Unix-socket Docker contexts are supported.")


def create_output(path):
    try:
        path.mkdir(parents=True, exist_ok=False)
    except FileExistsError as error:
        raise Refusal(
            "The output directory already exists; choose a new path."
        ) from error


class DaemonLock(AbstractContextManager):
    def __init__(self, identity, directory=None):
        digest = hashlib.sha256(identity.encode()).hexdigest()
        self.path = (
            directory or Path(tempfile.gettempdir())
        ) / f"blueskypulse-verify-{digest}.lock"
        self.file = None

    def __enter__(self):
        self.file = self.path.open("a")
        try:
            fcntl.flock(self.file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            self.file.close()
            raise Refusal(
                "Another application verifier owns this Docker daemon."
            ) from error
        return self

    def __exit__(self, *unused):
        fcntl.flock(self.file, fcntl.LOCK_UN)
        self.file.close()


def validate_services(config):
    if config.get("name", PROJECT) != PROJECT:
        raise Refusal("The resolved Compose project must be bluesky-test.")
    if set(config.get("services", {})) != {
        "frontend",
        "backend",
        "db",
        "backend-tests",
    }:
        raise Refusal(
            "The resolved test configuration must contain exactly the four app test services."
        )
    networks = config.get("networks", {})
    for name, network in networks.items():
        if (
            name != "default"
            or network.get("external")
            or network.get("name", f"{PROJECT}_default") != f"{PROJECT}_default"
        ):
            raise Refusal("Test services must use their own non-external network.")
    for service in ("frontend", "backend", "db", "backend-tests"):
        value = config["services"][service]
        if any(
            value.get(key)
            for key in (
                "network_mode",
                "privileged",
                "devices",
                "cap_add",
                "pid",
                "ipc",
            )
        ):
            raise Refusal(
                "Test services must not share privileged host namespaces or devices."
            )
        if set(value.get("networks", {})) - {"default"}:
            raise Refusal("Test services cannot attach other project networks.")
        if value.get("ports") or value.get("volumes"):
            raise Refusal(
                "Test app services must have no host ports or persistent mounts."
            )
        if service == "db" and "/var/lib/postgresql/data" not in value.get("tmpfs", []):
            raise Refusal("The test database must use tmpfs.")
        if service != "db" and not value.get("image", "").startswith(
            f"{PROJECT}-{service}:"
        ):
            raise Refusal("Test app images must use separate test tags.")
    for service in ("backend", "backend-tests"):
        database = (
            config["services"][service].get("environment", {}).get("APP_DB_URL", "")
        )
        if database != "jdbc:postgresql://db:5432/bluesky_test?currentSchema=app":
            raise Refusal("Backend checks must use the disposable PostgreSQL database.")


def browser_result(path):
    try:
        result = json.loads(path.read_text())
    except (OSError, ValueError) as error:
        raise RuntimeError(
            f"Missing or invalid fresh browser result: {path.name}"
        ) from error
    if result.get("result") != "PASS" or result.get("pageErrors"):
        raise RuntimeError(f"Browser acceptance failed: {path.name}")
    return result


def source_fingerprint(root):
    digest = hashlib.sha256()
    excluded = {
        "node_modules",
        "target",
        "dist",
        "__pycache__",
        ".cache",
        "data",
        ".pytest_cache",
    }
    for filename in ("infra/docker-compose.test.yml", "infra/docker-compose.app.yml"):
        path = root / filename
        if path.is_file():
            digest.update(filename.encode())
            digest.update(path.read_bytes())
    for base in (
        "backend",
        "dashboard",
        "infra/scripts",
        "infra/tests",
        "docs/app",
        ".github",
    ):
        for path in sorted((root / base).rglob("*")):
            if (
                not path.is_file()
                or path.is_symlink()
                or excluded.intersection(path.parts)
                or path.name.startswith(".env")
            ):
                continue
            digest.update(str(path.relative_to(root)).encode())
            digest.update(path.read_bytes())
    return digest.hexdigest()


def clean_environment():
    return {
        key: value
        for key, value in os.environ.items()
        if not key.startswith(("COMPOSE_", "APP_", "POSTGRES_"))
        and key != "DOCKER_CONTEXT"
    }


class AppVerifier:
    def __init__(self, options):
        self.options = options
        self.root = options.root.resolve()
        self.run_id = str(uuid.uuid4())
        self.output = (
            options.output or self.root / "artifacts/app-verification" / self.run_id
        )
        self.output = self.output.resolve()
        self.environment = clean_environment()
        self.docker = ["docker"]
        if options.docker_config:
            self.docker += ["--config", options.docker_config]
        self.owned = False
        self.process = None
        self.budget_end = time.monotonic() + 85 * 60
        self.summary = {
            "schema_version": 1,
            "run_id": self.run_id,
            "requested_suite": options.suite,
            "commit": None,
            "source_dirty": None,
            "source_fingerprint": source_fingerprint(self.root),
            "started_at": datetime.now(timezone.utc).isoformat(),
            "phases": [],
            "overall_status": "failed",
            "exit_code": 1,
            "cleanup": {"status": "not_needed", "remaining_resources": []},
            "verification_limits": [
                "Remote GitHub execution not performed by this command.",
                "Live ClickHouse, pipeline reconciliation and other browser engines are not verified.",
            ],
        }

    def capture(self, command, timeout=30):
        return subprocess.check_output(
            command, cwd=self.root, env=self.environment, text=True, timeout=timeout
        ).strip()

    def prepare_owned_tool_command(self, command):
        run_prefix = self.docker + ["run"]
        if command[: len(run_prefix)] != run_prefix:
            return command
        ownership = [
            "--label",
            f"com.docker.compose.project={PROJECT}",
            "--label",
            f"{OWNER_LABEL}={self.run_id}",
        ]
        if "--name" not in command:
            ownership += [
                "--name",
                f'{PROJECT}-tool-{self.run_id[:8]}-{len(self.summary["phases"])}',
            ]
        self.owned = True
        return run_prefix + ownership + command[len(run_prefix) :]

    def phase(self, name, command, timeout=1200):
        if time.monotonic() >= self.budget_end:
            raise TimeoutError("The verification time budget is exhausted.")
        command = self.prepare_owned_tool_command(command)
        print(f"Running {name}…", flush=True)
        start = time.monotonic()
        log_path = self.output / f"{name}.log"
        record = {
            "name": name,
            "status": "failed",
            "exit_code": 1,
            "log_path": log_path.name,
        }
        self.summary["phases"].append(record)
        try:
            with log_path.open("w") as log:
                self.process = subprocess.Popen(
                    command,
                    cwd=self.root,
                    env=self.environment,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    start_new_session=True,
                )
                limit = min(timeout, max(1, self.budget_end - time.monotonic()))
                code = self.process.wait(timeout=limit)
                record["exit_code"] = code
                if code:
                    raise RuntimeError(
                        f"{name} failed (exit {code}); see {log_path.name}."
                    )
                record["status"] = "passed"
        finally:
            record["duration_seconds"] = round(time.monotonic() - start, 3)
            if self.process and self.process.poll() is None:
                self.stop_child()
            self.process = None

    def stop_child(self):
        if self.process and self.process.poll() is None:
            os.killpg(self.process.pid, signal.SIGTERM)
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(self.process.pid, signal.SIGKILL)
                self.process.wait(timeout=5)

    def resource_ids(self):
        return self.capture(
            self.docker
            + ["ps", "-aq", "--filter", f"label=com.docker.compose.project={PROJECT}"]
        ).split()

    def preflight(self):
        if sys.version_info < (3, 11):
            raise Refusal("Python 3.11 or newer is required.")
        host = self.options.docker_host
        context = os.environ.get("DOCKER_CONTEXT")
        if not host and not context:
            host = os.environ.get("DOCKER_HOST")
        if not host:
            context = context or self.capture(self.docker + ["context", "show"])
            info = json.loads(
                self.capture(self.docker + ["context", "inspect", context])
            )[0]
            host = info["Endpoints"]["docker"]["Host"]
        require_local_host(host)
        self.docker += ["--host", host]
        self.host = host
        self.daemon_identity = self.capture(
            self.docker + ["info", "--format", "{{.ID}}"]
        )
        if not self.daemon_identity:
            raise Refusal("Docker daemon identity is unavailable.")

    def refuse_existing_resources(self):
        networks = self.capture(
            self.docker
            + ["network", "ls", "-q", "--filter", f"name=^{PROJECT}_default$"]
        )
        if self.resource_ids() or networks:
            raise Refusal(
                "Existing bluesky-test resources found. Inspect them before starting a new run; nothing was removed."
            )

    def configure(self, directory):
        self.temporary = directory
        self.env_file = directory / "test.env"
        self.env_file.write_text("")
        self.override = directory / "test-compose.json"
        services = {
            name: {"labels": {OWNER_LABEL: self.run_id}}
            for name in ("frontend", "backend", "db", "backend-tests")
        }
        for service in ("frontend", "backend", "backend-tests"):
            services[service]["image"] = f"{PROJECT}-{service}:local"
        self.override.write_text(
            json.dumps(
                {
                    "services": services,
                    "networks": {"default": {"labels": {OWNER_LABEL: self.run_id}}},
                }
            )
        )
        self.compose = self.docker + [
            "compose",
            "--env-file",
            str(self.env_file),
            "-f",
            str(self.root / "infra/docker-compose.test.yml"),
            "-f",
            str(self.override),
            "-p",
            PROJECT,
            "--profile",
            "runtime",
        ]
        validate_services(
            json.loads(
                self.capture(
                    self.compose + ["--profile", "test", "config", "--format", "json"]
                )
            )
        )
        self.user = f"{os.getuid()}:{os.getgid()}"

    def frontend_test_shell_command(self, *, quality_gate):
        if quality_gate:
            return (
                "npm run format:check && npm run lint && npm run typecheck "
                "&& npm test && npm run build"
            )
        command = "npm test"
        paths = self.options.frontend_test_paths or []
        if paths:
            quoted = " ".join(shlex.quote(path) for path in paths)
            command = f"npm test -- {quoted}"
        return command

    def build_frontend_checks_image(self):
        self.phase(
            "frontend-checks-image",
            self.docker
            + [
                "build",
                "--target",
                "source",
                "-t",
                f"{PROJECT}-frontend-checks:local",
                "dashboard",
            ],
        )

    def run_frontend_docker_tests(self, *, phase_name, quality_gate):
        self.build_frontend_checks_image()
        self.phase(
            phase_name,
            self.docker
            + [
                "run",
                "--rm",
                "-e",
                "CI=1",
                f"{PROJECT}-frontend-checks:local",
                "sh",
                "-c",
                self.frontend_test_shell_command(quality_gate=quality_gate),
            ],
        )

    def run_frontend_unit_tests(self):
        self.run_frontend_docker_tests(
            phase_name="frontend-unit-tests", quality_gate=False
        )

    def run_checks(self):
        for filename in TOOLING_TESTS:
            self.phase(
                filename.removesuffix(".py"),
                [
                    sys.executable,
                    "-m",
                    "unittest",
                    "discover",
                    "-s",
                    "infra/tests",
                    "-p",
                    filename,
                    "-v",
                ],
                120,
            )
        self.phase(
            "workflow-lint",
            self.docker
            + [
                "run",
                "--rm",
                "-v",
                f"{self.root}:/repo:ro",
                "-w",
                "/repo",
                ACTIONLINT_IMAGE,
                "-color",
                ".github/workflows/app-ci.yml",
            ],
            180,
        )
        self.run_frontend_docker_tests(
            phase_name="frontend-checks", quality_gate=True
        )
        self.phase(
            "backend-checks-image",
            self.compose + ["--profile", "test", "build", "backend-tests"],
        )
        self.run_backend_checks()
        self.teardown()

    def run_backend_checks(self):
        self.owned = True
        self.phase("postgres-start", self.compose + ["up", "-d", "--wait", "db"], 120)
        test_failure = None
        try:
            self.phase(
                "backend-postgres",
                self.compose
                + [
                    "--profile",
                    "test",
                    "run",
                    "--name",
                    f"{PROJECT}-backend-checks",
                    "backend-tests",
                    "mvn",
                    "-B",
                    "-ntp",
                    "-Daether.connector.connectTimeout=30000",
                    "-Daether.connector.requestTimeout=60000",
                    "spotless:check",
                    "test",
                ],
            )
        except Exception as error:
            test_failure = error
        reports = self.collect_backend_reports(test_failure)
        self.validate_backend_results(reports)

    def collect_backend_reports(self, test_failure):
        reports = self.output / "backend-reports"
        reports.mkdir()
        try:
            self.phase(
                "backend-reports",
                self.docker
                + [
                    "cp",
                    f"{PROJECT}-backend-checks:/build/target/surefire-reports/.",
                    str(reports),
                ],
                60,
            )
        except Exception:
            if not test_failure:
                raise
        if test_failure:
            raise test_failure
        return reports

    def validate_backend_results(self, reports):
        totals = {"tests": 0, "failures": 0, "errors": 0, "skipped": 0}
        for path in reports.glob("TEST-*.xml"):
            suite = ET.parse(path).getroot()
            for key in totals:
                totals[key] += int(suite.get(key, "0"))
        self.summary["backend_counts"] = totals
        backend_log = (self.output / "backend-postgres.log").read_text()
        if (
            not totals["tests"]
            or any(totals[key] for key in ("failures", "errors", "skipped"))
            or "PostgreSQL" not in backend_log
            or "jdbc:postgresql://db:5432/bluesky_test" not in backend_log
        ):
            raise RuntimeError(
                "Backend must execute the full suite on real PostgreSQL without failures or skips."
            )

    def bootstrap_browser(self):
        tools = self.temporary / "browser-tools"
        tools.mkdir()
        for name in ("package.json", "package-lock.json"):
            shutil.copyfile(self.root / "infra/tests/browser" / name, tools / name)
        self.phase(
            "browser-tools",
            self.docker
            + [
                "run",
                "--rm",
                "--user",
                self.user,
                "-e",
                "HOME=/tmp/tool-home",
                "-e",
                "NPM_CONFIG_CACHE=/tmp/npm-cache",
                "-e",
                "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1",
                "-v",
                f"{tools}:/tools",
                "-w",
                "/tools",
                NODE_IMAGE,
                "npm",
                "ci",
                "--ignore-scripts",
            ],
            300,
        )
        return tools

    def runtime_up(self, name):
        self.owned = True
        self.phase(
            f"{name}-runtime",
            self.compose
            + ["up", "-d", "--no-build", "--wait", "db", "backend", "frontend"],
            180,
        )

    def run_browsers(self):
        tools = self.bootstrap_browser()
        for suite in BROWSER_SUITES:
            evidence = self.output / suite.name
            evidence.mkdir()
            self.runtime_up(suite.name)
            command = (
                self.coordinator_browser_command(suite.name, tools, evidence)
                if suite.coordinated
                else self.direct_browser_command(suite, tools, evidence)
            )
            self.phase(f"{suite.name}-browser", command, 600)
            browser_result(evidence / suite.result)
            self.teardown()

    def coordinator_browser_command(self, suite_name, tools, evidence):
        config = self.options.docker_config or os.environ.get(
            "DOCKER_CONFIG", str(Path.home() / ".docker")
        )
        return [
            sys.executable,
            str(self.root / "infra/tests/analytics_runtime.py"),
            "--suite",
            suite_name,
            "--docker-config",
            config,
            "--docker-host",
            self.host,
            "--browser-tools",
            str(tools),
            "--env-file",
            str(self.env_file),
            "--compose-override",
            str(self.override),
            "--evidence-directory",
            str(evidence),
            "--container-user",
            self.user,
            "--run-id",
            self.run_id,
        ]

    def direct_browser_command(self, suite, tools, evidence):
        return self.docker + [
            "run",
            "--rm",
            "--name",
            f"{PROJECT}-{suite.name}-browser",
            "--label",
            f"com.docker.compose.project={PROJECT}",
            "--label",
            f"{OWNER_LABEL}={self.run_id}",
            "--user",
            self.user,
            "-e",
            "HOME=/tmp/browser-home",
            "--network",
            f"{PROJECT}_default",
            "-v",
            f"{tools}:/tools:ro",
            "-v",
            f'{self.root / "dashboard/e2e"}:/tests:ro',
            "-v",
            f"{evidence}:/evidence",
            BROWSER_IMAGE,
            "node",
            f"/tests/{suite.script}",
        ]

    def owned_containers(self):
        containers = []
        for identifier in self.resource_ids():
            info = json.loads(self.capture(self.docker + ["inspect", identifier]))[0]
            if info["Config"]["Labels"].get(OWNER_LABEL) != self.run_id:
                raise Refusal(
                    "A foreign test container appeared; automatic teardown refused."
                )
            containers.append(info)
        return containers

    def teardown(self):
        if not self.owned:
            return
        network = self.capture(
            self.docker
            + ["network", "ls", "-q", "--filter", f"name=^{PROJECT}_default$"]
        )
        if network:
            metadata = json.loads(
                self.capture(self.docker + ["network", "inspect", network])
            )[0]
            if metadata.get("Labels", {}).get(OWNER_LABEL) != self.run_id:
                raise Refusal(
                    "A foreign test network appeared; automatic teardown refused."
                )
        containers = self.owned_containers()
        for info in containers:
            if info["State"].get("Paused"):
                self.capture(self.docker + ["unpause", info["Id"]])
        diagnostic_directory = (
            self.output / "runtime-diagnostics" / str(len(self.summary["phases"]))
        )
        services = [
            service
            for service in ("frontend", "backend", "db")
            if any(info["Name"] == f"/{PROJECT}-{service}-1" for info in containers)
        ]
        diagnostic_errors = (
            collect_diagnostics(self.docker, diagnostic_directory, services=services)
            if services
            else []
        )
        for info in containers:
            self.capture(self.docker + ["rm", "-f", info["Id"]])
        # Down also removes the owned project network. Never remove volumes.
        self.capture(self.compose + ["down"], timeout=60)
        remaining = self.resource_ids()
        self.summary["cleanup"] = {
            "status": "failed" if remaining else "passed",
            "remaining_resources": remaining,
        }
        if remaining:
            raise RuntimeError("Test resources remain after cleanup.")
        self.owned = False
        if diagnostic_errors:
            raise RuntimeError("Test diagnostics collection failed; cleanup completed.")

    def skip_phase(self, name):
        self.summary["phases"].append(
            {
                "name": name,
                "status": "skipped",
                "exit_code": None,
                "duration_seconds": 0,
                "log_path": None,
            }
        )

    def run_selected_suites(self):
        if self.options.suite == "frontend":
            self.run_frontend_unit_tests()
        elif self.options.suite in ("checks", "full"):
            self.run_checks()
        else:
            self.skip_phase("tooling-and-app-checks")
        if self.options.suite != "frontend":
            self.phase("runtime-build", self.compose + ["build", "backend", "frontend"])
        else:
            self.skip_phase("runtime-build")
        if self.options.suite in ("browser", "full"):
            self.run_browsers()
        else:
            self.skip_phase("browser-acceptance")

    def execute(self):
        create_output(self.output)
        start = time.monotonic()
        temporary = None
        lock = None
        previous_signals = {}
        try:
            self.preflight()
            lock = DaemonLock(self.daemon_identity).__enter__()
            self.refuse_existing_resources()
            temporary = tempfile.TemporaryDirectory(prefix="blueskypulse-verification-")
            self.configure(Path(temporary.name))
            for signum in (signal.SIGINT, signal.SIGTERM):
                previous_signals[signum] = signal.signal(signum, handle_interrupt)
            try:
                self.summary["commit"] = self.capture(["git", "rev-parse", "HEAD"])
                self.summary["source_dirty"] = bool(
                    self.capture(["git", "status", "--porcelain"])
                )
            except subprocess.SubprocessError:
                pass
            self.run_selected_suites()
            self.summary.update(overall_status="passed", exit_code=0)
        except Refusal as error:
            self.summary.update(error=str(error), exit_code=2)
        except (Exception, KeyboardInterrupt) as error:
            self.summary.update(error=f"{type(error).__name__}: {error}", exit_code=1)
        finally:
            for signum in previous_signals:
                signal.signal(signum, signal.SIG_IGN)
            try:
                self.stop_child()
                self.teardown()
            except Exception as error:
                self.summary.update(overall_status="failed", exit_code=1)
                self.summary["cleanup"] = {
                    "status": "failed",
                    "remaining_resources": [str(error)],
                }
            if temporary:
                try:
                    temporary.cleanup()
                except OSError as error:
                    self.summary.update(
                        overall_status="failed",
                        exit_code=1,
                        error=f"Temporary tooling cleanup failed: {error}",
                    )
            for signum, handler in previous_signals.items():
                signal.signal(signum, handler)
            if lock:
                lock.__exit__(None, None, None)
            self.summary["duration_seconds"] = round(time.monotonic() - start, 3)
            self.summary["finished_at"] = datetime.now(timezone.utc).isoformat()
            (self.output / "summary.json").write_text(
                json.dumps(self.summary, indent=2)
            )
        print(
            f'{self.options.suite}: {self.summary["overall_status"]}. Results: {self.output}',
            flush=True,
        )
        return self.summary


def handle_interrupt(signum, _frame):
    raise KeyboardInterrupt(f"Interrupted by signal {signum}")


def run_verification(options):
    return AppVerifier(options).execute()
