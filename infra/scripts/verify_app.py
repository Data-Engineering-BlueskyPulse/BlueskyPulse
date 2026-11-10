#!/usr/bin/env python3
"""Verify the application without host Java/Node or persistent test data."""
import argparse
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from infra.scripts.app_verification import (
    Refusal,
    VerificationOptions,
    run_verification,
)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--suite", choices=("full", "checks", "browser"), default="full"
    )
    parser.add_argument("--docker-config")
    parser.add_argument("--docker-host")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args(argv)
    try:
        return run_verification(VerificationOptions(**vars(args)))["exit_code"]
    except Refusal as error:
        print(str(error), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
