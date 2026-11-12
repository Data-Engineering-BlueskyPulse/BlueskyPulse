"""Shared portable options and bounded diagnostics for disposable coordinators."""

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import re
import subprocess
import uuid

PROJECT = "bluesky-test"
BROWSER_IMAGE = "mcr.microsoft.com/playwright:v1.56.1-noble@sha256:f1e7e01021efd65dd1a2c56064be399f3e4de00fd021ac561325f2bfbb2b837a"
DEFAULT_DENIALS = {
    "deny-evidence": ("evidence.read",),
    "deny-analytics": ("analytics.read",),
}


@dataclass(frozen=True)
class BrowserSuite:
    """One dashboard/e2e script; `denials` set means analytics_runtime.py drives its phases.

    `denials` maps each permission phase the script requests to the permissions it removes.
    """

    name: str
    script: str
    result: str
    denials: dict | None = None
    timeout: int = 480

    @property
    def coordinated(self):
        return self.denials is not None


# Serial order: coordinated suites change permissions/source mode and restart services.
BROWSER_SUITES = (
    BrowserSuite("preferences", "viewing-preferences.mjs", "preferences-browser.json"),
    BrowserSuite(
        "preferences-failures",
        "viewing-preferences-failures.mjs",
        "preferences-failures.json",
    ),
    BrowserSuite(
        "top-posts", "top-posts.mjs", "top-posts-browser.json", DEFAULT_DENIALS
    ),
    BrowserSuite(
        "watchlist",
        "watchlist-analytics.mjs",
        "watchlist-browser.json",
        {"deny-evidence": ("evidence.read",), "deny-watchlists": ("watchlists.read",)},
        timeout=420,
    ),
    BrowserSuite(
        "languages",
        "language-analytics.mjs",
        "language-browser.json",
        DEFAULT_DENIALS,
    ),
    BrowserSuite(
        "authors", "author-analytics.mjs", "author-browser.json", DEFAULT_DENIALS
    ),
    BrowserSuite(
        "activity-hours",
        "activity-hours.mjs",
        "activity-hours-browser.json",
        DEFAULT_DENIALS,
    ),
    BrowserSuite(
        "overview",
        "overview.mjs",
        "overview-browser.json",
        {
            **DEFAULT_DENIALS,
            "deny-workspace-watchlist": ("workspace.read", "watchlists.read"),
        },
    ),
    BrowserSuite("collaboration", "collaboration.mjs", "collaboration-browser.json"),
)


def container_user(value):
    if not re.fullmatch(r"\d+:\d+", value):
        raise argparse.ArgumentTypeError("Use a numeric UID:GID.")
    return value


def add_portable_arguments(parser, root):
    parser.add_argument("--env-file", type=Path, default=root / ".env")
    parser.add_argument("--compose-override", type=Path)
    parser.add_argument("--evidence-directory", type=Path)
    parser.add_argument("--container-user", type=container_user)
    parser.add_argument("--run-id", type=lambda value: str(uuid.UUID(value)))


def compose_command(docker, root, args):
    command = docker + [
        "compose",
        "--env-file",
        str(args.env_file),
        "-f",
        str(root / "infra/docker-compose.test.yml"),
    ]
    if args.compose_override:
        command += ["-f", str(args.compose_override)]
    return command + ["-p", PROJECT, "--profile", "runtime"]


def browser_user_arguments(args):
    if not args.container_user:
        return []
    return ["--user", args.container_user, "-e", "HOME=/tmp/browser-home"]


def collect_diagnostics(docker, evidence, services=("frontend", "backend", "db")):
    """Never dump container environment, credentials, request headers or DB state."""
    directory = evidence / "diagnostics"
    directory.mkdir(parents=True, exist_ok=True)
    errors = []
    for service in services:
        name = f"{PROJECT}-{service}-1"
        commands = {
            f"{service}.log": ["logs", "--tail", "150", name],
            f"{service}-state.json": ["inspect", "--format", "{{json .State}}", name],
        }
        for filename, command in commands.items():
            try:
                result = subprocess.run(
                    docker + command, capture_output=True, text=True, timeout=10
                )
                # Only these test services are inspected; never publish full inspect output.
                (directory / filename).write_text(result.stdout[-262144:])
                if result.returncode:
                    errors.append(f"{service}: {command[0]} exited {result.returncode}")
            except (OSError, subprocess.SubprocessError) as error:
                errors.append(f"{service}: {type(error).__name__}")
    (directory / "errors.json").write_text(json.dumps(errors, indent=2))
    return errors


def browser_labels(args):
    labels = ["--label", "com.docker.compose.project=bluesky-test"]
    if args.run_id:
        labels += ["--label", f"vn.blueskypulse.verification={args.run_id}"]
    return labels


USER_DEFAULT_PERMISSIONS = (
    "analytics.read",
    "evidence.read",
    "workspace.read",
    "topics.read",
    "hashtags.read",
    "watchlists.read",
)
_BROWSER_TEST_ROLE = "Browser test role"


def _builtin_role_sql(user_id, builtin_code):
    return (
        "UPDATE app.workspace_membership m SET role_id=(SELECT r.id FROM app.workspace_role r "
        "WHERE r.workspace_id=m.workspace_id "
        f"AND r.builtin_code='{builtin_code}') WHERE m.user_id='{user_id}';"
    )


def restore_admin_sql(user_id):
    """SQL that puts the member back into the built-in Admin role of their workspace."""
    return _builtin_role_sql(user_id, "ADMIN")


def make_user_sql(user_id):
    """SQL that puts the member into the built-in User role of their workspace."""
    return _builtin_role_sql(user_id, "USER")


def member_role_sql(user_id, denied=(), granted=()):
    """SQL giving the member a private custom role: the User defaults minus denied plus granted.

    Repeated calls reuse and rewrite the same role, so the latest call wins.
    """
    permissions = [p for p in USER_DEFAULT_PERMISSIONS if p not in denied]
    permissions += [p for p in granted if p not in permissions]
    rows = " UNION ALL ".join(
        f"SELECT '{p}'" + (" AS code" if i == 0 else "")
        for i, p in enumerate(permissions)
    ) or "SELECT NULL::text AS code WHERE FALSE"
    role = _BROWSER_TEST_ROLE
    return (
        "INSERT INTO app.workspace_role(id,workspace_id,name) "
        f"SELECT gen_random_uuid(), m.workspace_id, '{role}' FROM app.workspace_membership m "
        f"WHERE m.user_id='{user_id}' AND NOT EXISTS (SELECT 1 FROM app.workspace_role r "
        f"WHERE r.workspace_id=m.workspace_id AND r.name='{role}');"
        "DELETE FROM app.workspace_role_permission WHERE role_id IN ("
        "SELECT r.id FROM app.workspace_role r JOIN app.workspace_membership m "
        f"ON m.workspace_id=r.workspace_id WHERE m.user_id='{user_id}' AND r.name='{role}');"
        "INSERT INTO app.workspace_role_permission(role_id,permission_code) "
        "SELECT r.id, p.code FROM app.workspace_role r JOIN app.workspace_membership m "
        f"ON m.workspace_id=r.workspace_id CROSS JOIN ({rows}) p "
        f"WHERE m.user_id='{user_id}' AND r.name='{role}';"
        "UPDATE app.workspace_membership m SET role_id=(SELECT r.id FROM app.workspace_role r "
        f"WHERE r.workspace_id=m.workspace_id AND r.name='{role}') WHERE m.user_id='{user_id}';"
    )
