"""Static workflow contract; actionlint validates YAML and expressions separately."""

from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[2]


class AppCiContractTest(unittest.TestCase):
    def setUp(self):
        self.workflow = (ROOT / ".github/workflows/app-ci.yml").read_text()

    def test_ci_has_read_only_token_and_hosted_runner(self):
        self.assertIn("contents: read", self.workflow)
        self.assertIn("runs-on: ubuntu-24.04", self.workflow)
        self.assertIn("persist-credentials: false", self.workflow)
        self.assertNotIn("self-hosted", self.workflow)

    def test_ci_uses_full_verifier_and_bounded_timeout(self):
        self.assertIn("verify_app.py --suite full", self.workflow)
        self.assertIn("timeout-minutes: 90", self.workflow)
        for trigger in ("pull_request:", "push:", "workflow_dispatch:"):
            self.assertIn(trigger, self.workflow)

    def test_ci_pins_actions_and_uploads_current_artifacts(self):
        actions = re.findall(r"uses:\s*(\S+)", self.workflow)
        self.assertEqual(len(actions), 2)
        self.assertTrue(
            all(
                re.fullmatch(r"actions/[a-z-]+@[a-f0-9]{40}", action)
                for action in actions
            )
        )
        self.assertIn("if: always()", self.workflow)
        self.assertIn("retention-days: 7", self.workflow)
        self.assertIn("path: ${{ env.APP_VERIFY_OUTPUT }}", self.workflow)

    def test_ci_has_no_privileged_trigger_publish_or_path_filter(self):
        for forbidden in (
            "pull_request_target",
            "workflow_run:",
            "secrets.",
            "docker push",
            "paths:",
            "continue-on-error",
            "permissions: write-all",
        ):
            self.assertNotIn(forbidden, self.workflow)

    def test_ci_does_not_embed_pipeline_compose_verification(self):
        for forbidden in (
            "blueskyapp",
            "docker compose",
            "docker-compose ",
            "-f infra/docker-compose",
        ):
            self.assertNotIn(forbidden, self.workflow)


if __name__ == "__main__":
    unittest.main()
