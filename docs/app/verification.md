# Application verification

Run from any directory using the entrypoint's absolute path, or from repository root as below. Supported hosts: macOS with local OrbStack/Docker Desktop and Linux with a local Docker daemon; Python 3.11+ is required. Native Windows and remote TCP/SSH daemons are refused. Docker/Compose must support the existing include/reset syntax and a local bind-mount probe must work.

```sh
python3 infra/scripts/verify_app.py --suite full
```

No host Java/Maven/Node, root `.env`, ignored planning documents or preinstalled Playwright directory is needed. The verifier creates its own empty env and test-only image override. It installs the committed [browser tooling lock](../../infra/tests/browser/package-lock.json) through a Docker Node container, with matching Playwright browser image. Network access is needed for images/dependency downloads.

## Select a scope

```sh
python3.11 infra/scripts/verify_app.py --suite checks
python3.11 infra/scripts/verify_app.py --suite browser
python3.11 infra/scripts/verify_app.py --suite frontend --output artifacts/app-verification/frontend-unit
```

`checks` runs Python tooling contracts, workflow lint, frontend format/lint/typecheck/tests/build, real-PostgreSQL backend formatting/tests and runtime image builds. `frontend` runs only dashboard **vitest** inside the Node Docker image (optional `--frontend-test-path` filters, repeatable). `browser` builds runtime images and runs browser acceptance; app/tooling checks are explicitly skipped. Only `full` covers both checks and browser. Current observed counts appear in reports; building a test target is not executing its tests.

Full browser order is Preferences, Preferences failures, Top posts, Watchlist, Languages, Authors, Activity hours, Overview and Collaboration. Suites run serially because the analytics coordinator (`infra/tests/analytics_runtime.py`, one parameterised runner for Top posts through Overview) changes test-only permissions/source modes and performs restart/DB-outage checks. Every script in `dashboard/e2e/` except the shared `support.mjs` helpers belongs to one of these suites; the suite table lives in `infra/tests/runtime_support.py`. Browser suites run with `APP_ANALYTICS_MODE=fixture` set explicitly in the test Compose file.

For an explicit local Docker socket/config and result path:

```sh
python3 infra/scripts/verify_app.py --suite full \
  --docker-host unix:///var/run/docker.sock \
  --docker-config "$HOME/.docker" \
  --output artifacts/app-verification/my-new-run
```

Use your actual local socket when it differs from this Linux example; the default follows the selected Docker context. Existing output paths are rejected rather than overwritten.

## Isolation and evidence

The fixed project is `bluesky-test`. The verifier refuses pre-existing test resources, concurrent runs on the same local daemon, host ports, persistent app mounts, unsafe database URLs and main app image tags. It never adopts another test run. Main `blueskyapp`, legacy `bluesky`, data `infra`, unrelated projects, volumes and checkpoints are outside its mutation scope.

Results go under `artifacts/app-verification/<run-id>/`: summary.json, phase logs, backend reports and per-suite screenshots/JSON. These local artifacts are ignored by Git. Summary identifies the requested suite, source revision/fingerprint, actual phase results and cleanup outcome. Without Git metadata, revision/dirty fields are null and a source fingerprint identifies the snapshot.

Exit0 means the selected scope and cleanup passed; exit1 means verification/cleanup failed; exit2 means invalid arguments or safety refusal. A subset PASS does not certify full verification. Empty/missing/stale browser markers do not count as success. Inspect the first failed phase log and its coordinator diagnostics before retrying.

Only test-service logs and allowlisted state are collected. No root env, Docker credentials/socket, auth bodies/tokens, cookies or app database dump is uploaded. Bind-writer tools use the invoking UID/GID and temporary caches; sudo cleanup/chown of the checkout is unnecessary.

## Interrupted runs

SIGINT/SIGTERM attempts bounded child termination, owned paused-DB recovery and test teardown without deleting volumes. Coordinators capture diagnostics before removing their own containers. Cleanup failure is a failed run. SIGKILL, machine loss or Docker being unavailable can prevent cleanup.

If the next run refuses leftover resources, inspect `docker ps -a` and the prior summary first. Confirm project/service/run ownership labels and mounts, then recover only that known disposable run. Do not use global prune or remove arbitrary named volumes. The verifier deliberately refuses to clean an unknown pre-existing run for you.

## GitHub Actions

[Application workflow](../../.github/workflows/app-ci.yml) is only for application merge readiness (backend, dashboard, browser checks on isolated `bluesky-test`). It does not build, deploy, or verify the ingestion/processing Compose stack in `infra/docker-compose.pipeline.yml`; run collector/processing and live ClickHouse checks on the host or ops tooling instead. The job uses one ephemeral Ubuntu24.04 runner for PRs, pushes to main/App_Implement and manual dispatch, always with `verify_app.py --suite full`, read-only repository permissions, immutable action pins and no registry credentials. Sanitized current-run artifacts are retained for7days; upload failure/missing artifacts cannot convert a failed verifier into green.

A local workflow file, actionlint PASS or local test run does not prove GitHub execution. Remote execution, branch protection and repository Actions policies must be checked only after an authorized push/dispatch. No remote CI result or timing guarantee is claimed here. Cancellation/runner loss may prevent artifact upload.

Live ClickHouse integration/coverage, ingestion/processing reconciliation, load benchmarks and Firefox/WebKit/device accessibility certification are outside these fixture checks.

## Dependency provenance

The application keeps its existing Java/Node/PostgreSQL stack. Browser tooling is locked to Playwright1.56.1 and the matching browser-image digest. The workflow uses [checkout6.0.2](https://github.com/actions/checkout/releases/tag/v6.0.2) and [upload-artifact6.0.0](https://github.com/actions/upload-artifact/releases/tag/v6.0.0) at their full release commit SHAs. Workflow validation uses the [official actionlint1.7.11 image](https://github.com/rhysd/actionlint/releases/tag/v1.7.11) pinned by digest in the verifier source. Review versions and immutable references together when upgrading; no automatic dependency upgrade is performed.
