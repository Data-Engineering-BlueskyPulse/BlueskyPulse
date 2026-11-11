-- Read-only account for the app backend (analytics queries only).
-- Supply password_sha256 as a named query parameter; there is no default credential.
-- See README.md in this directory for password entry and invocation.
-- Then set APP_CLICKHOUSE_USER / APP_CLICKHOUSE_PASSWORD in the ignored root .env.
-- The account holds SELECT on the bluesky database and nothing else, so it cannot insert,
-- alter or drop. The time limit stops a slow dashboard query from holding the server.
CREATE USER IF NOT EXISTS bluesky_app
    IDENTIFIED WITH sha256_hash BY {password_sha256:String}
    SETTINGS max_execution_time = 15;

GRANT SELECT ON bluesky.* TO bluesky_app;
