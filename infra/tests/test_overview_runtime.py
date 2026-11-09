"""Coordinate overview acceptance against the disposable bluesky-test project."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
PROJECT = "bluesky-test"
BROWSER_IMAGE = "mcr.microsoft.com/playwright:v1.56.1-noble"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--docker-config", required=True)
    parser.add_argument("--docker-host", required=True)
    parser.add_argument("--browser-tools", type=Path, required=True)
    args = parser.parse_args()
    docker = ["docker", "--config", args.docker_config, "--host", args.docker_host]
    compose = docker + [
        "compose", "--env-file", str(ROOT / ".env"),
        "-f", str(ROOT / "infra/docker-compose.test.yml"), "-p", PROJECT,
        "--profile", "runtime",
    ]
    evidence = ROOT / "docs/features/10-overview/evidence"
    evidence.mkdir(parents=True, exist_ok=True)

    def run(arguments):
        return subprocess.run(docker + arguments, check=True, capture_output=True, text=True)

    def require_disposable_runtime():
        for service in ("frontend", "backend", "db"):
            info = json.loads(run(["inspect", f"{PROJECT}-{service}-1"]).stdout)[0]
            labels = info["Config"]["Labels"]
            if labels.get("com.docker.compose.project") != PROJECT:
                raise RuntimeError("Refusing to mutate a different Compose project")
            if labels.get("com.docker.compose.service") != service:
                raise RuntimeError("Unexpected service label")
            if info["HostConfig"].get("PortBindings"):
                raise RuntimeError("Test services must not publish host ports")
            if any(mount["Type"] in ("volume", "bind") for mount in info["Mounts"]):
                raise RuntimeError("Test services must not mount persistent application data")
            if service == "db" and not info["HostConfig"].get("Tmpfs"):
                raise RuntimeError("Test database must use tmpfs")

    def wait_for_backend():
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            result = subprocess.run(
                docker + ["exec", f"{PROJECT}-frontend-1", "wget", "-q", "-O", "-",
                          "http://127.0.0.1/api/v1/health"],
                capture_output=True, timeout=8,
            )
            if result.returncode == 0:
                return
            time.sleep(1)
        raise TimeoutError("Test backend did not recover")

    def switch_source(mode):
        with tempfile.NamedTemporaryFile(mode="w", suffix=".yml") as override:
            override.write(f"services:\n  backend:\n    environment:\n      APP_ANALYTICS_MODE: {mode}\n")
            override.flush()
            subprocess.run(
                compose + ["-f", override.name, "up", "-d", "--no-build", "--force-recreate",
                           "--wait", "backend"], check=True, capture_output=True,
            )
        run(["exec", f"{PROJECT}-frontend-1", "nginx", "-s", "reload"])
        wait_for_backend()

    def change_permissions(action, user):
        user_id = str(uuid.UUID(user))
        membership = f"SELECT id FROM app.workspace_membership WHERE user_id='{user_id}'"
        sql = f"DELETE FROM app.permission_override WHERE membership_id IN ({membership});"
        if action == "restore-permissions":
            sql += f"UPDATE app.workspace_membership SET role='ADMIN' WHERE user_id='{user_id}';"
        else:
            permissions = {
                "deny-evidence": ("evidence.read",),
                "deny-analytics": ("analytics.read",),
                "deny-workspace-watchlist": ("workspace.read", "watchlists.read"),
            }[action]
            sql += f"UPDATE app.workspace_membership SET role='USER' WHERE user_id='{user_id}';"
            for permission in permissions:
                sql += ("INSERT INTO app.permission_override(membership_id,permission_code,effect) "
                        f"SELECT id,'{permission}','DENY' FROM app.workspace_membership "
                        f"WHERE user_id='{user_id}';")
        run(["exec", f"{PROJECT}-db-1", "psql", "-X", "-v", "ON_ERROR_STOP=1",
             "-U", "bluesky", "-d", "bluesky_test", "-c", sql])

    require_disposable_runtime()
    for marker in [evidence / "phase.json", *evidence.glob("*.done")]:
        marker.unlink(missing_ok=True)
    for filename in ("overview-browser.json", "implementation-result.json"):
        (evidence / filename).unlink(missing_ok=True)
    container = f"{PROJECT}-overview-browser"
    process = subprocess.Popen(docker + [
        "run", "--rm", "--name", container, "--network", f"{PROJECT}_default",
        "-v", f"{args.browser_tools.resolve()}:/tools:ro",
        "-v", f"{ROOT / 'dashboard/e2e'}:/tests:ro", "-v", f"{evidence}:/evidence",
        BROWSER_IMAGE, "node", "/tests/overview.mjs", "--acceptance",
    ])
    completed = set()
    completed_actions = set()
    database_paused = False
    try:
        deadline = time.monotonic() + 480
        while process.poll() is None:
            if time.monotonic() > deadline:
                raise TimeoutError("Overview acceptance timed out")
            phase = evidence / "phase.json"
            if phase.exists():
                request = json.loads(phase.read_text())
                action = request["action"]
                request_id = str(uuid.UUID(request["id"]))
                if request_id not in completed:
                    require_disposable_runtime()
                    if action in ("live", "fixture"):
                        switch_source(action)
                    elif action in ("deny-evidence", "deny-analytics", "deny-workspace-watchlist", "restore-permissions"):
                        change_permissions(action, request["user"])
                    elif action == "restart-backend":
                        run(["restart", f"{PROJECT}-backend-1"])
                        wait_for_backend()
                    elif action == "pause-db":
                        run(["pause", f"{PROJECT}-db-1"])
                        database_paused = True
                    elif action == "resume-db":
                        run(["unpause", f"{PROJECT}-db-1"])
                        database_paused = False
                        wait_for_backend()
                    else:
                        raise ValueError(f"Unknown test action: {action}")
                    completed.add(request_id)
                    completed_actions.add(action)
                    (evidence / f"{request_id}.done").write_text("ok")
            time.sleep(0.2)
        if process.returncode:
            raise RuntimeError("Overview browser acceptance failed")
        expected_actions = {
            "deny-workspace-watchlist", "deny-evidence", "deny-analytics",
            "restore-permissions", "live", "fixture", "restart-backend",
            "pause-db", "resume-db",
        }
        if completed_actions != expected_actions:
            raise RuntimeError("Acceptance did not execute all runtime phases")
        result = json.loads((evidence / "overview-browser.json").read_text())
        if result.get("result") != "PASS":
            raise RuntimeError("Missing successful browser acceptance result")
    finally:
        if process.poll() is None:
            run(["rm", "-f", container])
            process.wait(timeout=15)
        if database_paused:
            run(["unpause", f"{PROJECT}-db-1"])
        subprocess.run(compose + ["down"], check=True, capture_output=True)
        for marker in [evidence / "phase.json", *evidence.glob("*.done")]:
            marker.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
