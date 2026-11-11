# App read-only account

Run `001_app_readonly_user.sql` once as a ClickHouse administrator. It requires the
`password_sha256` query parameter and has no default password. It grants only
`SELECT` on `bluesky.*`; the query time limit is 15 seconds.

Choose a unique password in your password manager. Generate its SHA-256 digest
with a hidden prompt; do not put the plaintext password in SQL or shell history:

```sh
python3 -c 'import getpass, hashlib; password = getpass.getpass("App password: "); assert len(password) >= 20, "Use at least 20 characters"; print(hashlib.sha256(password.encode()).hexdigest())'
```

Treat the resulting hash as sensitive. Store it temporarily in the shell variable
`APP_PASSWORD_SHA256`, then run this from the repository root, using the actual
administrator username and server connection options:

```sh
clickhouse-client --user <admin> --password --param_password_sha256="$APP_PASSWORD_SHA256" --multiquery < clickhouse/access/001_app_readonly_user.sql
```

The client prompts for the administrator password. Configure
`APP_CLICKHOUSE_USER=bluesky_app` and the original app password as
`APP_CLICKHOUSE_PASSWORD` in the ignored root `.env`; preserve other existing
settings. Never commit either password or the hash. Clear the temporary shell
variable afterward.

`IF NOT EXISTS` preserves an existing account's password. Re-running this script
does not rotate credentials or remove privileges previously granted elsewhere;
inspect an existing account's grants before reusing it. This script does not
connect live analytics adapters or change pipeline tables/data.

The authentication syntax follows the official
[ClickHouse CREATE USER reference](https://clickhouse.com/docs/reference/statements/create/user).
