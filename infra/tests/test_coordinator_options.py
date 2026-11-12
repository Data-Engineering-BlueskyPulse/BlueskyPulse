"""Portable coordinator contracts; these tests never mutate Docker."""

import argparse
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "infra/tests"))
from runtime_support import (
    BROWSER_IMAGE,
    BROWSER_SUITES,
    add_portable_arguments,
    compose_command,
    browser_user_arguments,
    collect_diagnostics,
    browser_labels,
)

COORDINATOR = ROOT / "infra/tests/analytics_runtime.py"


class CoordinatorOptionsTest(unittest.TestCase):
    def options(self, arguments=()):
        parser = argparse.ArgumentParser()
        add_portable_arguments(parser, ROOT)
        return parser.parse_args(arguments)

    def test_coordinator_accepts_every_analytics_suite_and_portable_paths(self):
        result = subprocess.run(
            [sys.executable, str(COORDINATOR), "--help"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(result.returncode, 0)
        for flag in (
            "--suite",
            "--env-file",
            "--compose-override",
            "--evidence-directory",
            "--container-user",
        ):
            self.assertIn(flag, result.stdout)
        for suite in BROWSER_SUITES:
            if suite.coordinated:
                self.assertIn(suite.name, result.stdout)

    def test_browser_image_is_immutable(self):
        self.assertIn("@sha256:", BROWSER_IMAGE)
        self.assertIn("v1.56.1-noble", BROWSER_IMAGE)

    def test_only_phase_driven_scripts_are_coordinated(self):
        scripts = {path.name for path in (ROOT / "dashboard/e2e").glob("*.mjs")}
        self.assertEqual(scripts - {"support.mjs"}, {s.script for s in BROWSER_SUITES})
        for suite in BROWSER_SUITES:
            source = (ROOT / "dashboard/e2e" / suite.script).read_text()
            with self.subTest(suite=suite.name):
                self.assertEqual("phase(" in source, suite.coordinated)
                for action in suite.denials or ():
                    self.assertIn(f"phase('{action}'", source)

    def test_source_switch_retains_runner_override(self):
        args = self.options(
            ["--env-file", "/tmp/test env", "--compose-override", "/tmp/test override"]
        )
        command = compose_command(["docker"], ROOT, args)
        self.assertEqual(command[command.index("--env-file") + 1], "/tmp/test env")
        self.assertEqual(command[-4:], ["-p", "bluesky-test", "--profile", "runtime"])
        self.assertIn("/tmp/test override", command)

    def test_default_cli_remains_compatible(self):
        args = self.options()
        self.assertEqual(args.env_file, ROOT / ".env")
        self.assertIsNone(args.evidence_directory)
        self.assertEqual(browser_user_arguments(args), [])

    def test_numeric_container_user_and_writable_home_forwarded(self):
        args = self.options(["--container-user", "1001:1001"])
        self.assertEqual(
            browser_user_arguments(args),
            ["--user", "1001:1001", "-e", "HOME=/tmp/browser-home"],
        )
        with self.assertRaises(SystemExit):
            self.options(["--container-user", "root;false"])

    def test_browser_has_project_and_run_ownership_for_interrupted_cleanup(self):
        run_id = "4cc690ca-980e-4e99-810a-9f585079ac12"
        args = self.options(["--run-id", run_id])
        labels = browser_labels(args)
        self.assertIn("com.docker.compose.project=bluesky-test", labels)
        self.assertIn(f"vn.blueskypulse.verification={run_id}", labels)

    def test_diagnostics_collect_only_bounded_logs_and_allowlisted_state(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch(
                "runtime_support.subprocess.run",
                return_value=Mock(stdout="test log", returncode=0),
            ) as run:
                collect_diagnostics(["docker"], Path(directory))
            commands = [call.args[0] for call in run.call_args_list]
            self.assertEqual(len(commands), 6)
            self.assertTrue(
                all(call.kwargs["timeout"] <= 10 for call in run.call_args_list)
            )
            self.assertNotIn("Config.Env", str(commands))
            self.assertTrue((Path(directory) / "diagnostics/backend.log").exists())

    def test_diagnostic_failure_is_reported_without_preventing_caller_cleanup(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch(
                "runtime_support.subprocess.run", side_effect=OSError("unavailable")
            ):
                errors = collect_diagnostics(["docker"], Path(directory))
            self.assertTrue(errors)
            self.assertTrue((Path(directory) / "diagnostics/errors.json").exists())


if __name__ == "__main__":
    unittest.main()
