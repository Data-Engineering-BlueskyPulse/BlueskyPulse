# Clean-code review — 2026-11-07

Reference: `docs/prompts/clean-code.md`.

## Improvements

- Split the application shell into navigation, route content, and page metadata. Replaced nested route rendering conditions with guard clauses. Kept session/logout controls in `AppShell`.
- Named permission checks and signing-out state explicitly.
- Split BR1 request parsing into parameter-name, choice, window, timestamp, timezone, label, integer, and point-budget checks. Named limits and removed nullable numeric fallback arguments.
- Split fixture series construction into series summary, bucket generation, individual bucket construction, and tracked-duration calculation. Preserved tracking intervals, exclusive end boundaries, clipped buckets, `null`, zero, and partial coverage semantics.
- Extracted browser timezone validation from request orchestration; clarified analytics request and CSRF generation names.
- Refactored the split-runtime test coordinator into named operations, removed an unused import, and made browser cleanup run even if restoring database access fails.
- Retained required explanatory E2E comments and formatted frontend/backend source consistently.

## Review constraints

API schemas and source-data semantics are unchanged. Nullable analytics counts and optional query fields remain where the existing contracts require them; replacing them with zero or empty text would change meaning. Tests retain related assertions that verify a complete scenario.

Independent source review found no blocking behavior regressions in navigation permissions, CSRF invalidation, cancellation, parser validation, bucket clipping/tracking, or isolated test cleanup.
