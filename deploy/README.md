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
- Self sign-up is closed (the gateway refuses `/auth/v1/signup`, `/otp`, `/magiclink`). Accounts come from invitations (Access Control), `bootstrap.sh`, or a registered SSO identity provider.
- Migrations in `supabase/migrations` run on every `up` and are applied once each.
- Gateway defaults: CSP, frame denial, HSTS (effective once your TLS proxy serves HTTPS), and a sign-in limit of 30 attempts a minute per client address (burst 20). Behind a TLS proxy, every client shares the proxy's address unless you forward the real one, so raise the limit in `nginx/default.conf.template` for large sites.
- Keep `.env` secret. Rotating `JWT_SECRET` requires regenerating `ANON_KEY` and `SERVICE_ROLE_KEY` and signs everyone out.
- Upgrades: `git pull && docker compose up -d --build`.

## Backups, restore checks and monitoring

- **Backups.** `pg_dump` daily into `BACKUP_DIR`, kept `BACKUP_KEEP_DAYS` days (written to a temp file first, so a failed dump never looks like a good one).
- **Restore check.** Every `RESTORE_CHECK_DAYS` days (default 7) the newest backup is restored into a scratch database, key tables are compared with the live database, and the result goes to `BACKUP_DIR/restore-check.json`. Run one now: `docker compose exec backup bash /verify-restore.sh`. The `backup` container is unhealthy when no good backup is newer than 26 hours or the last restore check failed.
- **Off-host copies (do this in production).** `docker compose --profile offsite up -d` copies backups every `OFFSITE_INTERVAL_HOURS` (6) to S3-compatible storage (AWS S3, Backblaze B2, Wasabi, MinIO...), encrypted before they leave the server with rclone crypt, kept `OFFSITE_KEEP_DAYS` (90). Set `OFFSITE_PASSPHRASE` (store a copy outside the server: without it the copies cannot be read), `OFFSITE_S3_ENDPOINT`, `OFFSITE_S3_REGION`, `OFFSITE_S3_ACCESS_KEY_ID`, `OFFSITE_S3_SECRET_ACCESS_KEY`, `OFFSITE_S3_BUCKET_PATH` (e.g. `bucket/aegis-trc`). Use a bucket key that can write but not delete if the provider supports object lock.
- **Restore a backup.** Stop `api`, then `docker compose exec backup pg_restore --clean --if-exists --no-owner -d postgres /backups/aegis-trc-<time>.dump`, then start `api`. From off-host: `rclone copy vault:aegis-trc-<time>.dump .` with the same `OFFSITE_*` settings.
- **Monitoring.** `GET /api/health/status` with `Authorization: Bearer $STATUS_TOKEN` (from `gen-keys.sh`) returns `ok`/`warn`/`fail` for the database, sign-in service, exchange rates, CISA KEV, FIRST EPSS, connectors, backups and the restore check; `fail` answers HTTP 503. Point an uptime monitor (Uptime Kuma, Better Stack, Zabbix, Prometheus blackbox) at it every 5 minutes and alert on non-200, and on `"status":"warn"` if you want early warnings. `GET /healthz` is the unauthenticated liveness check. Docker health checks cover db, auth, api and backup.
- **Outbound hosts** the API needs: `www.ecb.europa.eu` (exchange rates), `www.cisa.gov` or `raw.githubusercontent.com` (KEV), `api.first.org` (EPSS), plus your connectors' vendor APIs. Check `/api/health/status` after installing to confirm the feeds load.

## Sign-in: invitations, two-factor, SSO

- **Invitations.** Admins invite by email in Access Control. With `SMTP_*` set, the invitation is emailed; without a mail server the admin gets a one-time link (valid 24 hours) to pass on. The invitee lands on `/welcome` and chooses a password.
- **Two-factor sign-in (TOTP).** Anyone can add an authenticator app under Access Control. An owner can require it for the whole organisation; members without it then see no data until they set it up (enforced in the database). Platform admins (`app_metadata.platform_admin`) always need a two-factor session. A user who loses their phone: a platform admin removes the factor with the GoTrue admin API (`DELETE /auth/v1/admin/users/{id}/factors/{factor_id}`).
- **SSO (SAML 2.0: Entra ID, Okta, others).** `gen-keys.sh` creates `SAML_PRIVATE_KEY` and sets `SAML_ENABLED=true`. Give the customer's identity-provider admin the Entity ID, Reply URL (ACS) and metadata URL shown in Access Control (`SITE_URL/auth/v1/sso/saml/...`). A platform admin then adds the customer's IdP metadata and email domains in Admin console → Security, after confirming the customer owns those domains. People from those domains join the organisation on first sign-in with the chosen default role (an existing password member keeps their role). GoTrue keeps SSO accounts separate from password accounts.

## Data protection (export, deletion, retention)

- Export: owners download all of their organisation's records as one JSON file (Configuration, Data & privacy; `GET /api/v1/tenants/:id/export`). Connector credentials are never included. Each export is audited.
- Organisation deletion: an owner types the organisation name; everything (including its audit log) is deleted 14 days later unless an owner cancels. Platform admins can read `tenant_deletions` (name, who asked, row counts).
- Account deletion: `POST /api/v1/me/delete` removes the user's memberships and soft-deletes the sign-in (email replaced by a hash; the user id stays in audit records). Refused while the user is the only owner of an organisation.
- Retention: per organisation, 90 to 3650 days (default 730) for telemetry events, resolved findings and run history; below 365 days needs an owner. The API applies retention and due deletions daily (`run_data_lifecycle`, logged in `retention_runs`).
- Backups still hold deleted data until they age out: `BACKUP_KEEP_DAYS` on the server and `OFFSITE_KEEP_DAYS` off-host. State these periods in your privacy notice.

## Capacity and load testing

`tests/load/load-test.mjs` creates a throwaway organisation, imports scanner findings through the API, then runs a mixed workload of dashboard loads, telemetry imports and risk runs. It prints latency percentiles per operation and deletes everything at the end. Run it only against a test deployment, with the test overlay that publishes the auth service on localhost: `docker compose -f docker-compose.yml -f ../tests/stack/compose.test.yml up -d`.

Result on 10 December 2026, on a 4-CPU, 16 GB development host running the whole stack, with 20 users, 2,000 assets and 20,000 findings for 2 minutes. These are indicative figures, not a service level.

| Operation | p50 | p95 |
| --- | --- | --- |
| Dashboard reads (each query) | 20 to 190 ms | 170 to 600 ms |
| Import of 50 detections (includes the risk recalculation) | 6.8 s | 9.1 s |
| Risk run | 7.6 s | 9.7 s |
| Risk run, idle system | 0.55 s | |

Recalculations are limited to one per organisation at a time. Imports that arrive during a run share the next one.

## Risk engine and currency

- The `api` service runs FAIR Monte Carlo simulations (`POST /api/v1/simulations`) and is the only writer of simulation results. It needs outbound HTTPS to `www.ecb.europa.eu` to refresh the EUR/USD reference rate every 6 hours. Without a stored rate, runs that need a USD/EUR conversion return a clear error; same-currency runs still work.
- The `api` service also loads public exploitation evidence every 12 hours: the CISA Known Exploited Vulnerabilities catalogue (`www.cisa.gov`, falling back to `raw.githubusercontent.com/cisagov/kev-data`; CC0) and FIRST EPSS scores for CVEs on open findings (`api.first.org`). Allow outbound HTTPS to those hosts, or set `THREAT_INTEL=off` (scanner exploit flags only) or `KEV_URL` / `EPSS_URL` to internal mirrors.
- Each organisation's reporting currency (USD or EUR) is set by `bootstrap.sh` and can be changed in Configuration while the organisation is onboarding. After an owner completes rollout, a change needs approval from a different owner or an Aegis platform admin.
- Make a user a platform admin (sees and decides currency requests for all organisations):
  `docker compose exec db psql -U postgres -c "update auth.users set raw_app_meta_data = raw_app_meta_data || '{\"platform_admin\": true}' where email = 'you@aegis.example'"` then sign out and in again.

## Tests

`tests/stack/rls-isolation.mjs` checks tenant isolation, roles, the simulation API and the currency approval workflow (49 checks) against a running stack (`set -a; . deploy/.env; node tests/stack/rls-isolation.mjs`). CI runs it on every push.
