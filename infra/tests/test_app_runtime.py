"""Regression checks against the disposable blueskypulse-app-test Compose project."""
import argparse
import json
import subprocess
import sys
import time
import unittest
import urllib.error
import urllib.request

DOCKER = ["docker"]
PROJECT = "blueskypulse-app-test"
BASE_URL = "http://127.0.0.1:13000"


def docker(*args):
    return subprocess.check_output([*DOCKER, *args], text=True).strip()


def inspect(name):
    return json.loads(docker("inspect", name))[0]


def get(path):
    try:
        response = urllib.request.urlopen(BASE_URL + path, timeout=8)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, response.read().decode()


def wait_until(check, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if check():
            return True
        time.sleep(0.5)
    return False


class AppRuntimeTest(unittest.TestCase):
    def test_ac05_proxy_recovers_when_backend_changes_ip(self):
        backend = PROJECT + "-backend-1"
        dashboard = PROJECT + "-dashboard-1"
        network = PROJECT + "_default"
        # Refuse to mutate anything outside the explicitly disposable project.
        for name in (backend, dashboard):
            self.assertEqual(
                inspect(name)["Config"]["Labels"]["com.docker.compose.project"],
                PROJECT,
            )
        self.assertEqual(get("/api/v1/health")[0], 200)
        old_ip = inspect(backend)["NetworkSettings"]["Networks"][network]["IPAddress"]
        image = inspect(dashboard)["Image"]
        reservation = None
        try:
            docker("stop", "-t", "30", backend)
            self.assertEqual(get("/")[0], 200)
            status, body = get("/api/v1/health")
            self.assertIn(status, (502, 504))
            self.assertNotIn('<div id="root">', body)
            # Occupy the released address so restart must use a different one.
            reservation = docker(
                "run", "-d", "--network", network, "--ip", old_ip,
                "--entrypoint", "/bin/sleep", image, "120",
            )
            docker("start", backend)
            self.assertTrue(wait_until(
                lambda: inspect(backend)["State"]["Health"]["Status"] == "healthy"
            ), "Backend did not recover")
            new_ip = inspect(backend)["NetworkSettings"]["Networks"][network]["IPAddress"]
            self.assertNotEqual(old_ip, new_ip)
            self.assertTrue(wait_until(
                lambda: get("/api/v1/health")[0] == 200, timeout=15
            ), "Proxy kept the old backend IP after restart")
            self.assertEqual(json.loads(get("/api/v1/health")[1]), {
                "status": "UP", "service": "blueskypulse-backend",
            })
        finally:
            try:
                if reservation:
                    docker("rm", "-f", reservation)
            finally:
                if not inspect(backend)["State"]["Running"]:
                    docker("start", backend)


class LauncherTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import importlib.util
        from pathlib import Path

        source = Path(__file__).resolve().parents[1] / "scripts/app_runtime.py"
        spec = importlib.util.spec_from_file_location("app_runtime", source)
        cls.runtime = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.runtime)

    def test_dotenv_values_are_literal_and_process_environment_wins(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            marker = root / "executed"
            (root / ".env").write_text(
                f"SECRET=$(touch {marker})\n"
                "QUOTED='space # literal $HOME'\n"
                'DOUBLE="a\\b$HOME" # comment\n'
                "OVERRIDE=file\nPLAIN=value # comment\n"
            )
            env = self.runtime.load_environment(root, {"OVERRIDE": "process"})
            self.assertEqual(env["OVERRIDE"], "process")
            self.assertEqual(env["SECRET"], f"$(touch {marker})")
            self.assertEqual(env["QUOTED"], "space # literal $HOME")
            self.assertEqual(env["PLAIN"], "value")
            self.assertFalse(marker.exists())

    def test_local_defaults(self):
        env = self.runtime.local_backend_environment({})
        self.assertEqual(env["SERVER_PORT"], "8081")
        self.assertEqual(env["SERVER_ADDRESS"], "127.0.0.1")
        # The backend's own default (live) applies unless a mode is set.
        self.assertNotIn("APP_ANALYTICS_MODE", env)
        self.assertEqual(env["APP_DB_URL"], "jdbc:postgresql://localhost:5432/bluesky?currentSchema=app")

    def test_legacy_docker_db_url_maps_to_localhost(self):
        env = self.runtime.local_backend_environment({"APP_DB_URL": "jdbc:postgresql://db:5432/bluesky?currentSchema=app"})
        self.assertEqual(env["APP_DB_URL"], "jdbc:postgresql://localhost:5432/bluesky?currentSchema=app")

    def test_explicit_fixture_mode_is_preserved(self):
        env = self.runtime.local_backend_environment({"APP_ANALYTICS_MODE": "fixture"})
        self.assertEqual(env["APP_ANALYTICS_MODE"], "fixture")

    def test_custom_database_url_and_port_are_preserved(self):
        env = self.runtime.local_backend_environment({"APP_DB_URL": "jdbc:postgresql://custom/db", "APP_BACKEND_PORT": "9000"})
        self.assertEqual(env["APP_DB_URL"], "jdbc:postgresql://custom/db")
        self.assertEqual(env["SERVER_PORT"], "9000")

    def test_cli_modes_and_debug_arguments(self):
        self.assertTrue(self.runtime.parse_args(["be-local", "--debug"]).debug)
        self.assertEqual(self.runtime.parse_args(["fe-docker"]).backend, "docker")
        self.assertEqual(self.runtime.parse_args(["fe-docker", "--backend", "local"]).backend, "local")
        self.assertIn("address=127.0.0.1:5005", self.runtime.backend_command(True)[-1])

    def test_compose_start_commands_are_isolated(self):
        from pathlib import Path
        from unittest.mock import patch

        for command, service in (("be-docker", "backend"), ("fe-docker", "frontend")):
            with self.subTest(command=command), patch.object(self.runtime, "run") as run:
                self.runtime.run_docker(self.runtime.parse_args([command]), Path("/repo"), {})
                calls = [call.args[0] for call in run.call_args_list]
                self.assertIn(["docker", "compose", "--env-file", "/repo/.env", "-f", "/repo/infra/docker-compose.app.yml", "up", "-d", "--no-deps", "--build", "--wait", service], calls)
                db_calls = [c for c in calls if "postgres" in c]
                self.assertEqual(len(db_calls), int(command == "be-docker"))

    def test_docker_up_starts_both_app_services_with_one_compose_command(self):
        from pathlib import Path
        from unittest.mock import patch

        with patch.object(self.runtime, "run") as run:
            self.runtime.run_docker(self.runtime.parse_args(["docker-up"]), Path("/repo"), {})
        calls = [call.args[0] for call in run.call_args_list]
        self.assertEqual(calls[0][-1], "postgres")
        self.assertEqual(calls[1], ["docker", "compose", "--env-file", "/repo/.env", "-f", "/repo/infra/docker-compose.app.yml", "up", "-d", "--build", "--wait"])
        self.assertEqual(run.call_args.args[2]["API_UPSTREAM"], "backend:8080")
        self.assertEqual(len(calls), 2)

    def test_native_frontend_installs_locked_dependencies_without_docker(self):
        from pathlib import Path
        from unittest.mock import patch

        with patch.object(self.runtime, "require_command"), patch.object(self.runtime, "capture", return_value="v22.12.0"), patch.object(self.runtime, "ensure_port_free"), patch.object(self.runtime, "run") as run:
            self.runtime.run_frontend(Path("/repo"), {})
        self.assertEqual([call.args[0] for call in run.call_args_list], [
            ["npm", "ci"],
            ["npm", "run", "dev", "--", "--host", "127.0.0.1", "--port", "5173", "--strictPort"],
        ])
        self.assertEqual(run.call_args.args[2]["APP_API_PROXY_TARGET"], "http://127.0.0.1:8081")

    def test_native_frontend_reuses_installed_dependencies(self):
        import tempfile
        from pathlib import Path
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "dashboard/node_modules").mkdir(parents=True)
            with patch.object(self.runtime, "require_command"), patch.object(self.runtime, "capture", return_value="v22.12.0"), patch.object(self.runtime, "ensure_port_free"), patch.object(self.runtime, "run") as run:
                self.runtime.run_frontend(root, {})
            self.assertEqual(run.call_count, 1)
            self.assertEqual(run.call_args.args[0][:3], ["npm", "run", "dev"])

    def create_portable_tools(self, root):
        java_home = root / ".local-tools/jdk-21/Contents/Home"
        maven_bin = root / ".local-tools/apache-maven-3.9.9/bin"
        for executable, output in (
            (java_home / "bin/java", 'openjdk version "21.0.11"'),
            (java_home / "bin/javac", "javac 21.0.11"),
            (maven_bin / "mvn", "Apache Maven 3.9.9"),
        ):
            executable.parent.mkdir(parents=True, exist_ok=True)
            executable.write_text("#!/bin/sh\nprintf '%s\\n' '" + output + "'\n")
            executable.chmod(0o755)
        return java_home, maven_bin

    def test_project_local_java_and_maven_work_without_global_installs(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            java_home, maven_bin = self.create_portable_tools(root)
            env = self.runtime.java_environment({"PATH": str(root / "empty")}, root)
            self.assertEqual(env["JAVA_HOME"], str(java_home))
            self.assertIn(str(maven_bin), env["PATH"].split(":"))

    def test_explicit_java_home_and_existing_maven_keep_priority(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            java_home, maven_bin = self.create_portable_tools(root)
            explicit = root / "explicit-jdk"
            (explicit / "bin").mkdir(parents=True)
            for tool in ("java", "javac"):
                (explicit / "bin" / tool).symlink_to(java_home / "bin" / tool)
            env = self.runtime.java_environment({"JAVA_HOME": str(explicit), "PATH": str(maven_bin)}, root)
            self.assertEqual(env["JAVA_HOME"], str(explicit))
            self.assertEqual(env["PATH"].split(":").count(str(maven_bin)), 1)

    def test_old_node_is_rejected_before_installing_dependencies(self):
        from pathlib import Path
        from unittest.mock import patch

        with patch.object(self.runtime, "require_command"), patch.object(self.runtime, "capture", return_value="v22.11.0"), patch.object(self.runtime, "run") as run:
            with self.assertRaisesRegex(self.runtime.RuntimeErrorMessage, "Node.js"):
                self.runtime.run_frontend(Path("/repo"), {})
            run.assert_not_called()

    def test_database_start_never_starts_pipeline_services(self):
        from pathlib import Path
        from unittest.mock import patch

        with patch.object(self.runtime, "run") as run:
            self.runtime.run_docker(self.runtime.parse_args(["db-up"]), Path("/repo"), {})
        self.assertEqual(run.call_args.args[0], ["docker", "compose", "--env-file", "/repo/.env", "-f", "/repo/infra/docker-compose.yml", "up", "-d", "--wait", "postgres"])

    def test_docker_frontend_routes_to_selected_native_backend(self):
        from pathlib import Path
        from unittest.mock import patch

        with patch.object(self.runtime, "run") as run:
            self.runtime.run_docker(self.runtime.parse_args(["fe-docker", "--backend", "local"]), Path("/repo"), {"APP_BACKEND_PORT": "9000"})
        self.assertEqual(run.call_args.args[2]["API_UPSTREAM"], "host.docker.internal:9000")
        self.assertEqual(run.call_count, 1)

    def test_local_backend_debug_starts_only_shared_database_first(self):
        from pathlib import Path
        from unittest.mock import patch

        with patch.object(self.runtime, "java_environment", side_effect=lambda env: env), patch.object(self.runtime, "require_command"), patch.object(self.runtime, "ensure_port_free") as ports, patch.object(self.runtime, "run") as run:
            self.runtime.run_backend(self.runtime.parse_args(["be-local", "--debug"]), Path("/repo"), {})
        self.assertEqual(ports.call_args_list[-1].args, (5005,))
        self.assertEqual(run.call_args_list[0].args[0][-1], "postgres")
        self.assertEqual(run.call_args.args[0], self.runtime.backend_command(True))
        self.assertEqual(run.call_args.args[1], Path("/repo/backend"))

    def test_port_conflict_is_reported_without_killing_owner(self):
        import socket

        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            with self.assertRaisesRegex(self.runtime.RuntimeErrorMessage, "already in use"):
                self.runtime.ensure_port_free(listener.getsockname()[1])


    def test_copied_example_proxy_follows_custom_backend_port(self):
        import tempfile
        from pathlib import Path
        from unittest.mock import patch

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".env").write_text((self.runtime.ROOT / ".env.example").read_text())
            (root / "dashboard/node_modules").mkdir(parents=True)
            env = self.runtime.load_environment(root, {"APP_BACKEND_PORT": "9001"})
            with patch.object(self.runtime, "require_command"), patch.object(self.runtime, "capture", return_value="v24.0.0"), patch.object(self.runtime, "ensure_port_free"), patch.object(self.runtime, "run") as run:
                self.runtime.run_frontend(root, env)
            self.assertEqual(run.call_args.args[2]["APP_API_PROXY_TARGET"], "http://127.0.0.1:9001")

    def test_recently_closed_listener_does_not_block_native_restart(self):
        import socket

        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            port = listener.getsockname()[1]
            with socket.create_connection(("127.0.0.1", port)) as client:
                connection, _ = listener.accept()
                connection.close()
                self.assertEqual(client.recv(1), b"")
        self.runtime.ensure_port_free(port)


    def test_prefilled_project_cache_is_passed_as_one_maven_argument(self):
        import tempfile
        from pathlib import Path
        from unittest.mock import patch

        with tempfile.TemporaryDirectory(prefix="native cache ") as directory:
            root = Path(directory)
            repository = root / ".local-tools/m2/repository"
            repository.mkdir(parents=True)
            with patch.object(self.runtime, "java_environment", side_effect=lambda env: env), patch.object(self.runtime, "require_command"), patch.object(self.runtime, "ensure_port_free"), patch.object(self.runtime, "run") as run:
                self.runtime.run_backend(self.runtime.parse_args(["be-local"]), root, {})
            self.assertIn(f"-Dmaven.repo.local={repository}", run.call_args.args[0])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--docker-config")
    parser.add_argument("--docker-host")
    options, remaining = parser.parse_known_args()
    if options.docker_config:
        DOCKER += ["--config", options.docker_config]
    if options.docker_host:
        DOCKER += ["--host", options.docker_host]
    unittest.main(argv=[sys.argv[0], *remaining])
