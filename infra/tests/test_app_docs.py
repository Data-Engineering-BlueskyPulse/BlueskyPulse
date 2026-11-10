"""Current public handoff documentation is usable without ignored planning docs."""

from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[2]
DOCS = ("README.md", "local-runtime.md", "macos-development.md", "verification.md", "milestone-1-status.md")


class AppDocsTest(unittest.TestCase):
    def test_public_guide_exists_without_local_features(self):
        for name in DOCS:
            text = (ROOT / "docs/app" / name).read_text()
            self.assertGreater(len(text), 100)
            for excluded in (
                "docs/features/",
                "docs/prompts/",
                "/Users/",
                "/private/tmp/",
            ):
                self.assertNotIn(excluded, text)

    def test_relative_links_resolve(self):
        for name in DOCS:
            path = ROOT / "docs/app" / name
            for target in re.findall(r"\]\(([^)]+)\)", path.read_text()):
                if not target.startswith(("https://", "http://", "#")):
                    self.assertTrue(
                        (path.parent / target.split("#")[0]).exists(),
                        f"{name}: {target}",
                    )

    def test_runbook_references_current_compose_and_verifier(self):
        runtime = (ROOT / "docs/app/local-runtime.md").read_text()
        verification = (ROOT / "docs/app/verification.md").read_text()
        self.assertIn("-f infra/docker-compose.app.yml", runtime)
        self.assertIn("localhost:3000", runtime)
        self.assertIn("python3 infra/scripts/verify_app.py --suite full", verification)
        self.assertIn(
            "not", (ROOT / "docs/app/milestone-1-status.md").read_text().lower()
        )


if __name__ == "__main__":
    unittest.main()
