"""Safety and result contracts for the application verifier (no real Docker)."""

import json
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from infra.scripts.app_verification import (
    Refusal,
    validate_services,
    require_local_host,
    create_output,
    DaemonLock,
    browser_result,
    source_fingerprint,
    TOOLING_TESTS,
    BROWSER_SUITES,
    AppVerifier,
    VerificationOptions,
)


def configuration():
    return {
        "services": {
            "frontend": {"image": "bluesky-test-frontend:local"},
            "backend": {
                "image": "bluesky-test-backend:local",
                "environment": {
                    "APP_DB_URL": "jdbc:postgresql://db:5432/bluesky_test?currentSchema=app"
                },
            },
            "backend-tests": {
                "image": "bluesky-test-backend-tests:local",
                "environment": {
                    "APP_DB_URL": "jdbc:postgresql://db:5432/bluesky_test?currentSchema=app"
                },
            },
            "db": {"tmpfs": ["/var/lib/postgresql/data"]},
        }
    }


class AppVerificationTest(unittest.TestCase):
    def test_refuses_published_ports(self):
        value = configuration()
        value["services"]["frontend"]["ports"] = [{"published": "3000"}]
        with self.assertRaises(Refusal):
            validate_services(value)

    def test_refuses_persistent_mounts_or_non_tmpfs_db(self):
        for service, patch_value in [
            ("db", {"tmpfs": []}),
            ("backend", {"volumes": [{"type": "bind", "source": "/user/data"}]}),
        ]:
            value = configuration()
            value["services"][service].update(patch_value)
            with self.subTest(service=service), self.assertRaises(Refusal):
                validate_services(value)

    def test_refuses_main_tags_and_wrong_database(self):
        for service, patch_value in [
            ("frontend", {"image": "bluesky-frontend:local"}),
            (
                "backend",
                {"environment": {"APP_DB_URL": "jdbc:postgresql://db:5432/bluesky"}},
            ),
        ]:
            value = configuration()
            value["services"][service].update(patch_value)
            with self.subTest(service=service), self.assertRaises(Refusal):
                validate_services(value)

    def test_refuses_host_external_networks_and_unsafe_backend_test_service(self):
        unsafe = [
            {"network_mode": "host"},
            {"privileged": True},
            {"pid": "host"},
            {"volumes": [{"type": "bind", "source": "/var/run/docker.sock"}]},
        ]
        for patch_value in unsafe:
            value = configuration()
            value["services"]["backend-tests"] = {
                "image": "bluesky-test-backend-tests:local",
                "environment": {
                    "APP_DB_URL": "jdbc:postgresql://db:5432/bluesky_test?currentSchema=app"
                },
                **patch_value,
            }
            with self.subTest(patch_value=patch_value), self.assertRaises(Refusal):
                validate_services(value)
        value = configuration()
        value["networks"] = {"default": {"external": True, "name": "bluesky_default"}}
        with self.assertRaises(Refusal):
            validate_services(value)

    def test_missing_required_services_are_refused_explicitly(self):
        value = configuration()
        del value["services"]["backend-tests"]
        with self.assertRaises(Refusal):
            validate_services(value)

    def test_accepts_disposable_configuration(self):
        validate_services(configuration())

    def test_remote_daemon_context_is_refused(self):
        for host in ("ssh://example", "tcp://localhost:2375", ""):
            with self.subTest(host=host), self.assertRaises(Refusal):
                require_local_host(host, "Linux")
        require_local_host("unix:///var/run/docker.sock", "Linux")

    def test_native_windows_is_refused(self):
        with self.assertRaises(Refusal):
            require_local_host("unix:///docker.sock", "Windows")

    def test_second_run_cannot_acquire_lock(self):
        with tempfile.TemporaryDirectory() as directory:
            with DaemonLock("same-daemon", Path(directory)):
                with self.assertRaises(Refusal):
                    with DaemonLock("same-daemon", Path(directory)):
                        pass

    def test_explicit_output_must_be_new(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "test output"
            create_output(target)
            (target / "keep.txt").write_text("user file")
            with self.assertRaises(Refusal):
                create_output(target)
            self.assertEqual((target / "keep.txt").read_text(), "user file")

    def test_missing_or_failed_artifact_is_not_pass(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "result.json"
            with self.assertRaises(RuntimeError):
                browser_result(path)
            path.write_text(json.dumps({"result": "FAIL"}))
            with self.assertRaises(RuntimeError):
                browser_result(path)
            path.write_text(json.dumps({"result": "PASS", "pageErrors": ["failure"]}))
            with self.assertRaises(RuntimeError):
                browser_result(path)

    def test_suite_order_is_serial_and_complete(self):
        self.assertEqual(
            [suite.name for suite in BROWSER_SUITES],
            [
                "preferences",
                "preferences-failures",
                "top-posts",
                "watchlist",
                "languages",
                "authors",
                "activity-hours",
                "overview",
                "collaboration",
            ],
        )
        self.assertEqual(len(TOOLING_TESTS), 4)

    def test_source_fingerprint_excludes_secrets_and_artifacts(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "backend").mkdir()
            (root / "backend/pom.xml").write_text("source")
            (root / "infra").mkdir()
            (root / "infra/docker-compose.test.yml").write_text("safe")
            first = source_fingerprint(root)
            (root / ".env").write_text("secret")
            (root / "artifacts").mkdir()
            (root / "artifacts/report").write_text("test")
            self.assertEqual(source_fingerprint(root), first)
            (root / "infra/docker-compose.test.yml").write_text(
                "different execution config"
            )
            self.assertNotEqual(source_fingerprint(root), first)


class VerifierLifecycleTest(unittest.TestCase):
    def test_preflight_refusal_never_removes_resources(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(
                VerificationOptions(
                    root=Path(directory), output=Path(directory) / "output"
                )
            )
            with patch.object(
                verifier, "preflight", side_effect=Refusal("Foreign runtime")
            ), patch.object(verifier, "capture") as command:
                result = verifier.execute()
            self.assertEqual(result["exit_code"], 2)
            self.assertEqual(result["cleanup"]["status"], "not_needed")
            command.assert_not_called()

    def test_frontend_mode_runs_unit_tests_only(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(
                VerificationOptions(
                    suite="frontend",
                    frontend_test_paths=["src/features/pipeline"],
                    root=Path(directory),
                    output=Path(directory) / "output",
                )
            )

            def preflight():
                verifier.daemon_identity = "isolated-unit-test-daemon"

            def configure(_directory):
                verifier.compose = ["docker", "compose"]

            with patch.object(
                verifier, "preflight", side_effect=preflight
            ), patch.object(verifier, "refuse_existing_resources"), patch.object(
                verifier, "configure", side_effect=configure
            ), patch.object(
                verifier, "run_frontend_unit_tests"
            ), patch.object(
                verifier, "phase"
            ), patch.object(
                verifier, "capture", side_effect=subprocess.CalledProcessError(1, "git")
            ):
                result = verifier.execute()
            self.assertEqual(result["requested_suite"], "frontend")
            self.assertEqual(verifier.options.frontend_test_paths, ["src/features/pipeline"])
            self.assertTrue(
                any(
                    row["name"] == "runtime-build" and row["status"] == "skipped"
                    for row in result["phases"]
                )
            )
            self.assertTrue(
                any(
                    row["name"] == "browser-acceptance" and row["status"] == "skipped"
                    for row in result["phases"]
                )
            )

    def test_checks_mode_marks_browser_acceptance_skipped(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(
                VerificationOptions(
                    suite="checks",
                    root=Path(directory),
                    output=Path(directory) / "output",
                )
            )

            def preflight():
                verifier.daemon_identity = "isolated-unit-test-daemon"

            def configure(_directory):
                verifier.compose = ["docker", "compose"]

            with patch.object(
                verifier, "preflight", side_effect=preflight
            ), patch.object(verifier, "refuse_existing_resources"), patch.object(
                verifier, "configure", side_effect=configure
            ), patch.object(
                verifier, "run_checks"
            ), patch.object(
                verifier, "phase"
            ), patch.object(
                verifier, "capture", side_effect=subprocess.CalledProcessError(1, "git")
            ):
                result = verifier.execute()
            self.assertEqual(result["requested_suite"], "checks")
            self.assertTrue(
                any(
                    row["name"] == "browser-acceptance" and row["status"] == "skipped"
                    for row in result["phases"]
                )
            )

    def test_default_context_environment_is_honored(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.dict(
                "os.environ", {"DOCKER_CONTEXT": "selected-local"}, clear=True
            ):
                verifier = AppVerifier(VerificationOptions(root=Path(directory)))

                def capture(command, **unused):
                    if "show" in command:
                        return "file-default"
                    if "inspect" in command:
                        return json.dumps(
                            [
                                {
                                    "Endpoints": {
                                        "docker": {"Host": "unix:///selected.sock"}
                                    }
                                }
                            ]
                        )
                    return "daemon-identity"

                with patch.object(verifier, "capture", side_effect=capture) as calls:
                    verifier.preflight()
                inspected = next(
                    call.args[0]
                    for call in calls.call_args_list
                    if "inspect" in call.args[0]
                )
                self.assertEqual(inspected[-1], "selected-local")
                self.assertEqual(verifier.host, "unix:///selected.sock")

    def test_existing_resources_are_refused_without_down(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(VerificationOptions(root=Path(directory)))
            with patch.object(
                verifier, "resource_ids", return_value=["foreign"]
            ), patch.object(verifier, "capture", return_value="") as command:
                with self.assertRaises(Refusal):
                    verifier.refuse_existing_resources()
            self.assertNotIn("down", str(command.call_args_list))

    def test_cleanup_unpauses_collects_before_removing_owned_runtime(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(VerificationOptions(root=Path(directory)))
            verifier.output = Path(directory)
            verifier.owned = True
            verifier.compose = ["docker", "compose", "-p", "bluesky-test"]
            calls = []
            info = {
                "Id": "owned-db",
                "Name": "/bluesky-test-frontend-1",
                "State": {"Paused": True},
            }
            with patch.object(
                verifier, "owned_containers", return_value=[info]
            ), patch.object(verifier, "resource_ids", return_value=[]), patch.object(
                verifier,
                "capture",
                side_effect=lambda command, **unused: calls.append(command) or "",
            ), patch(
                "infra.scripts.app_verification.collect_diagnostics",
                side_effect=lambda *unused, **ignored: calls.append(["diagnostics"])
                or [],
            ):
                verifier.teardown()
            flattened = [str(call) for call in calls]
            positions = [
                next(index for index, value in enumerate(flattened) if name in value)
                for name in ("unpause", "diagnostics", "rm", "down")
            ]
            self.assertEqual(positions, sorted(positions))
            self.assertFalse(any("-v" in call for call in calls))

    def test_failed_phase_stays_failed_and_child_is_reaped(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(VerificationOptions(root=Path(directory)))
            verifier.output = Path(directory)
            process = Mock()
            process.wait.return_value = 7
            process.poll.return_value = 7
            with patch(
                "infra.scripts.app_verification.subprocess.Popen", return_value=process
            ):
                with self.assertRaises(RuntimeError):
                    verifier.phase("intentional-failure", ["false"])
            self.assertEqual(verifier.summary["phases"][0]["exit_code"], 7)
            self.assertEqual(verifier.summary["phases"][0]["status"], "failed")
            self.assertIsNone(verifier.process)

    def test_foreign_owner_is_never_removed(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(VerificationOptions(root=Path(directory)))
            foreign = {
                "Config": {"Labels": {"vn.blueskypulse.verification": "other-run"}}
            }
            with patch.object(
                verifier, "resource_ids", return_value=["foreign"]
            ), patch.object(
                verifier, "capture", return_value=json.dumps([foreign])
            ) as command:
                with self.assertRaises(Refusal):
                    verifier.owned_containers()
            self.assertNotIn("rm", str(command.call_args_list))

    def test_docker_auxiliary_phase_is_owned_before_launch(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(VerificationOptions(root=Path(directory)))
            verifier.output = Path(directory)
            process = Mock()
            process.wait.return_value = 0
            process.poll.return_value = 0
            with patch(
                "infra.scripts.app_verification.subprocess.Popen", return_value=process
            ) as launch:
                verifier.phase("tool", ["docker", "run", "--rm", "node:22", "true"])
            command = launch.call_args.args[0]
            self.assertIn(f"vn.blueskypulse.verification={verifier.run_id}", command)
            self.assertIn("com.docker.compose.project=bluesky-test", command)
            self.assertTrue(verifier.owned)

    def test_backend_failure_collects_reports_before_propagating_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(VerificationOptions(root=Path(directory)))
            verifier.output = Path(directory)
            verifier.compose = ["docker", "compose"]
            names = []

            def phase(name, *unused):
                names.append(name)
                if name == "backend-postgres":
                    raise RuntimeError("Failed real tests")

            with patch.object(verifier, "phase", side_effect=phase):
                with self.assertRaisesRegex(RuntimeError, "Failed real tests"):
                    verifier.run_backend_checks()
            self.assertEqual(
                names, ["postgres-start", "backend-postgres", "backend-reports"]
            )

    def test_fresh_backend_tooling_can_resolve_formatter_dependencies(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(VerificationOptions(root=Path(directory)))
            verifier.compose = ["docker", "compose"]
            verifier.output = Path(directory)
            commands = []

            def phase(name, command, *unused):
                commands.append((name, command))
                if name == "backend-postgres":
                    raise RuntimeError("Stop before report collection")

            with patch.object(verifier, "phase", side_effect=phase):
                with self.assertRaises(RuntimeError):
                    verifier.run_checks()
            command = next(
                command for name, command in commands if name == "backend-postgres"
            )
            self.assertNotIn(
                "-o",
                command,
                "Fresh images do not contain every Spotless formatter dependency",
            )

    def test_workflow_and_tooling_fail_before_runtime_creation(self):
        with tempfile.TemporaryDirectory() as directory:
            verifier = AppVerifier(VerificationOptions(root=Path(directory)))
            with patch.object(
                verifier, "phase", side_effect=RuntimeError("Tooling test failed")
            ) as phase:
                with self.assertRaises(RuntimeError):
                    verifier.run_checks()
            self.assertEqual(phase.call_args.args[0], "test_coordinator_options")
            self.assertFalse(verifier.owned)


if __name__ == "__main__":
    unittest.main()
