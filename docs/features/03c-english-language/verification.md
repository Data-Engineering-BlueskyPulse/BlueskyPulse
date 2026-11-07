# Verification — 2026-11-07

- Frontend: Prettier check, ESLint, TypeScript check, 32 tests, and production build passed on macOS.
- Backend: Spotless apply/check and 26 tests passed with isolated H2 test storage. Assertions cover English login, validation summary, and email field errors.
- Frontend fallback error assertions cover English network and proxy errors.
- Playwright E2E scripts updated to English selectors and checked with `node --check`. The full coordinated restart/database-outage suites were not rerun for this language change.
- Rebuilt and updated `frontend` and `backend` in the `bluesky` Compose project. All three app services passed health checks. Existing DB volumes and pipeline services were preserved.
- Browser smoke check against the updated app passed: registration/login headings and labels in English, HTML `lang=en`, real invalid-login API error in English, and no browser page errors. No account or workspace was created.
- Source scan found no remaining Vietnamese text or `vi-VN`/`lang="vi"` in application source, E2E scripts, or demo resources (SQL migrations excluded).
- Existing shared README content remains intact; language conventions were appended.

## Clean-code follow-up

After the clean-code refactor, frontend format/lint/typecheck, 32 tests, and production build passed again; backend Spotless and 26 H2 tests passed again. The updated split-runtime coordinator completed the full Playwright suite on isolated PostgreSQL-backed FE/BE containers: register/login/workspace, BR1 evidence, backend restart, database outage/recovery, mobile viewport, logout, missing asset 404 and unauthenticated API 401. Evidence is saved under `../03b-split-runtime/evidence/`.

The final backend suite also passed all 26 tests against isolated PostgreSQL 16. The app project was updated to the verified FE/BE images; all three services passed health checks. A final browser smoke check passed against the app, including English form labels and the real invalid-login API error.
