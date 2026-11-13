#!/usr/bin/env python3
"""Verify the application without host Java/Node or persistent test data."""
import argparse
from pathlib import Path
import sys

if sys.version_info < (3, 11):
    print(
        "Python 3.11 or newer is required (for example: python3.11 infra/scripts/verify_app.py).",
        file=sys.stderr,
    )
    raise SystemExit(2)

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from infra.scripts.app_verification import (
    Refusal,
    VerificationOptions,
    run_verification,
)

SUITE_HELP = (
    "full: checks plus browser acceptance; "
    "checks: tooling, workflow lint, frontend quality gate, backend tests; "
    "frontend: dashboard vitest only in Docker (no format/lint/build/backend/browser); "
    "browser: runtime images and Playwright suites only."
)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description=__doc__,
        epilog=(
            "Examples:\n"
            "  python3.11 infra/scripts/verify_app.py --suite frontend \\\n"
            "    --output artifacts/app-verification/frontend-unit\n"
            "  python3.11 infra/scripts/verify_app.py --suite frontend \\\n"
            "    --frontend-test-path src/features/pipeline --output artifacts/app-verification/pipeline-unit"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--suite",
        choices=("full", "checks", "browser", "frontend"),
        default="full",
        help=SUITE_HELP,
    )
    parser.add_argument(
        "--frontend-test-path",
        action="append",
        dest="frontend_test_paths",
        metavar="VITEST_PATH",
        help="With --suite frontend, pass paths to vitest (repeatable).",
    )
    parser.add_argument("--docker-config")
    parser.add_argument("--docker-host")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args(argv)
    if args.suite != "frontend" and args.frontend_test_paths:
        parser.error("--frontend-test-path is only valid with --suite frontend")
    try:
        return run_verification(VerificationOptions(**vars(args)))["exit_code"]
    except Refusal as error:
        print(str(error), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
