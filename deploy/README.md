# Self-hosted deployment

Runs AEGIS-TRC on one Docker host (VPS or on-prem): Supabase Postgres, GoTrue auth, PostgREST, a migration runner, the risk-engine API, nightly backups, and the web app behind nginx on a single origin.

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
- Backups: `pg_dump` daily into `BACKUP_DIR`, kept `BACKUP_KEEP_DAYS` days. Copy them off the host. The `backup` container reports unhealthy when no good backup is newer than 26 hours.
- Gateway defaults: CSP, frame denial, HSTS (effective once your TLS proxy serves HTTPS), and a sign-in limit of 30 attempts a minute per client address (burst 20). Behind a TLS proxy, every client shares the proxy's address unless you forward the real one, so raise the limit in `nginx/default.conf.template` for large sites.
- Keep `.env` secret. Rotating `JWT_SECRET` requires regenerating `ANON_KEY` and `SERVICE_ROLE_KEY` and signs everyone out.
- Upgrades: `git pull && docker compose up -d --build`.

## Risk engine and currency

- The `api` service runs FAIR Monte Carlo simulations (`POST /api/v1/simulations`) and is the only writer of simulation results. It needs outbound HTTPS to `www.ecb.europa.eu` to refresh the EUR/USD reference rate every 6 hours. Without a stored rate, runs that need a USD/EUR conversion return a clear error; same-currency runs still work.
- The `api` service also loads public exploitation evidence every 12 hours: the CISA Known Exploited Vulnerabilities catalogue (`www.cisa.gov`, falling back to `raw.githubusercontent.com/cisagov/kev-data`; CC0) and FIRST EPSS scores for CVEs on open findings (`api.first.org`). Allow outbound HTTPS to those hosts, or set `THREAT_INTEL=off` (scanner exploit flags only) or `KEV_URL` / `EPSS_URL` to internal mirrors.
- Each organisation's reporting currency (USD or EUR) is set by `bootstrap.sh` and can be changed in Configuration while the organisation is onboarding. After an owner completes rollout, a change needs approval from a different owner or an Aegis platform admin.
- Make a user a platform admin (sees and decides currency requests for all organisations):
  `docker compose exec db psql -U postgres -c "update auth.users set raw_app_meta_data = raw_app_meta_data || '{\"platform_admin\": true}' where email = 'you@aegis.example'"` then sign out and in again.

## Tests

`tests/stack/rls-isolation.mjs` checks tenant isolation, roles, the simulation API and the currency approval workflow (49 checks) against a running stack (`set -a; . deploy/.env; node tests/stack/rls-isolation.mjs`). CI runs it on every push.
