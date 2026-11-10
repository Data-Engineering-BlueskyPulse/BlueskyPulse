# Milestone 1 application status

Source reference: collaboration committed at `2070a24`; the current working tree also includes custom roles, viewport scrolling, local runtime and CI tooling. Working-tree behavior does not imply release acceptance or remote CI execution. Check the current diff and run verification for the revision being reviewed; historical counts below are not current test results.

| Area | Implemented surface | Evidence boundary / remaining work |
| --- | --- | --- |
| Accounts/session | Real registration, login/logout, CSRF and PostgreSQL-backed sessions | Workspace membership and effective permissions are checked by backend; verify current test results for a release. |
| Workspace | One workspace per user; creator is Admin; member administration and invitations | Multi-workspace membership remains future work. App analytics does not require a dedicated per-user collector. |
| Roles | Admin/User labels, policy/storage and effective action enforcement | Member list, invitations (email + one-time code), role change and workspace roles are implemented (Features 13-14). Roles: built-in Admin (fixed, all 16 actions) and User (editable, Reset to Default) plus custom roles; custom roles cannot hold `members.*` or `permissions.*`. Audit history, email delivery and multi-workspace membership are not. |
| Preferences | Onboarding, selected topics/languages/timezone and saved personal view | Viewing settings are not shared pipeline configuration. |
| Topic/watchlist analytics | Fixture trends, raw counts and permission-gated evidence | Live adapters are unavailable; mentions are new matching post activity, not stock or keyword-hit totals. |
| Top posts | Weighted received engagement ranking and detail | Self-engagement retained; evidence restrictions enforced. Live serving is future work. |
| Languages | Comparison, raw denominators and activity | Unknown/null/unsupported scope remain meaningful; no unsupported topic+hashtag filtering. |
| Authors | Recipient ranking and selected-author activity | Self-engagement excluded, distinct actors over the window; no invented actor profile fetch. |
| Activity hours | Coverage-aware heatmap, rankings and occurrences | Fixture coverage only. Real pending/observed coverage must come from milestone2. |
| Overview | Four independent source panels with shared applied filters | No cross-fixture total/growth; live refresh behavior is tested with synthetic transport, not a live pipeline certification. |
| Management/navigation | Guarded shell, member administration and roles editor | Do not interpret dictionary placeholders as completed shared-configuration management. |
| Docker/runtime | Independent native/Docker FE and BE; persistent PostgreSQL shared through infra | Application tables use schema app; disposable verification stays isolated. A healthy process does not prove live serving readiness. |
| Verification/CI | Feature11 adds reproducible orchestration and workflow definition | Local evidence must identify actual current checks. GitHub remote execution remains unverified until authorized and observed. |

## Remaining milestone 1 handoff gates

Each feature must pass the user's IMPLEMENT → SIMPLIFY → TEST → COMMIT approval gates; historical results do not approve later changes. Verification should cover a clean-checkout-equivalent setup, real PostgreSQL tests, frontend checks, relevant browser suites, failure/cancellation safeguards and artifact cleanup. Confirm real Linux bind ownership, inspect screenshots and record skipped/unverified work explicitly. Public docs must remain usable without local planning/skill files.

## Milestone 2 and later

Connect backend adapters to actual ClickHouse/query contracts, reconcile fixture-independent numbers against real data, provide real source freshness/coverage/pending/application signals, and adjust API/UI based on those observed contracts. Collector/processing/checkpoint changes require their own owners and scoped tests. Do not rebuild rollups, replay or backfill as part of application verification.

Additional configuration-management UI and extensions to collaboration require their own requirements and approval. This document does not mark every historical roadmap checkbox complete.

## Feature11 implementation evidence — 2026-11-09

The local full verifier passed with 91 tests on PostgreSQL 16.15, 184 frontend tests, workflow lint and all eight browser suites. A separate source snapshot also passed without a root env file, local planning docs, Git metadata or a preinstalled browser-tools directory; its source path contained spaces. These are IMPLEMENT-phase observations, not acceptance of the remaining SIMPLIFY/TEST/COMMIT gates.

An intentional coordinator failure retained backend/database diagnostics before teardown; an intentional tooling timeout left no test containers. A Linux-container UID1001 temporary-filesystem probe verified tool installation and removal without sudo. It does not certify the complete runner on a native Linux host or on GitHub. Hosted CI execution remains unverified until an authorized push/dispatch is observed.
