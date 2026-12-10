# Self-hosted deployment

Runs AEGIS-TRC on one Docker host (VPS or on-prem): Supabase Postgres, GoTrue auth, PostgREST, a migration runner, nightly backups, and the web app behind nginx on a single origin.

## First install

```bash
cd deploy
cp .env.example .env
./gen-keys.sh >> .env          # Postgres password, JWT secret, anon and service keys
# edit .env: SITE_URL (the public https URL), SMTP settings
docker compose up -d --build
./bootstrap.sh admin@yourorg.org "Your Organisation" your-org EUR
```

Then open `SITE_URL` and sign in. Optional walkthrough data: `./seed-demo.sh admin@yourorg.org` adds a tenant called "Demo Country Portfolio", flagged as demo in the UI.

## Notes

- Put a TLS reverse proxy (Caddy, Traefik or nginx with Let's Encrypt) in front of port `HTTP_PORT`. Only that port is published; Postgres, auth and REST are internal.
- Signup is off. Admins add existing users from Access Control; create users with `bootstrap.sh` or the GoTrue admin API until invites are added.
- Migrations in `supabase/migrations` run on every `up` and are applied once each.
- Backups: `pg_dump` daily into `BACKUP_DIR`, kept `BACKUP_KEEP_DAYS` days. Copy them off the host.
- Keep `.env` secret. Rotating `JWT_SECRET` requires regenerating `ANON_KEY` and `SERVICE_ROLE_KEY` and signs everyone out.
- Upgrades: `git pull && docker compose up -d --build`.

## Tests

`tests/stack/rls-isolation.mjs` checks tenant isolation and roles against a running stack (`set -a; . deploy/.env; node tests/stack/rls-isolation.mjs`). CI runs it on every push.
