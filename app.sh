#!/bin/sh
# Resolve relative to this script, so the caller can be in any directory.
APP_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo 'app: Python 3 is required.' >&2
  exit 1
fi
exec python3 "$APP_ROOT/infra/scripts/app_runtime.py" "$@"
