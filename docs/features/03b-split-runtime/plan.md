# Split runtime — latest user decision

- Project bluesky: frontend (Nginx3000), backend (Spring8080 internal), db (PostgreSQL private). Separate logs and restart boundaries. Root compose.yml starts these three services.
- Project infra: retain Kafka, ClickHouse, pipeline PostgreSQL and separate collector/processing tools. Preserve original infra volumes/checkpoints. Kafka topic init is an ephemeral one-shot; observer/worker shells start on demand. No auto collection, replay/backfill or rollup rebuild.
- Keep UI/API business source intact; move SPA routing to Nginx, restore backend API security boundary. Keep H2 solely for local tests and migration export, production uses PostgreSQL.
- Freeze/snapshot current H2 file, export all eight app tables as transactional PostgreSQL inserts, including UUID/timestamps/blob session data. Preserve H2 volume and private backups. Target fresh PG app schema, never overwrite an existing target.
- Verify PG tests, frontend32 tests, real browser/recreate and existing account/session migration; deploy only after validation. No automatic commit or next feature.
