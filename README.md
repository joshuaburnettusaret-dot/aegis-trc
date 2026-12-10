# AEGIS-TRC

Cyber risk quantification (CRQ) for security and finance teams. Read-only connectors pull findings and detections from a customer's security tools. Model A turns them into a risk register valued in USD or EUR through FAIR-aligned Monte Carlo runs (P10/P50/P90). Public exploit evidence (CISA KEV, FIRST EPSS), public breach losses (VERIS Community Database) and the customer's own incident costs inform the estimates.

Deploying: see [deploy/README.md](deploy/README.md). Everything runs as one self-hosted Docker Compose stack.

## Layout

- `src/` web app (React 18, TypeScript, Vite, Tailwind/shadcn). `src/engine/` holds the risk and cost engines, shared with the API.
- `server/` API service (Express 5): simulations, risk runs, telemetry ingest, connectors (`server/connectors/`), invitations, SSO, data export and account deletion, scheduled jobs.
- `supabase/migrations/` database schema, row-level security and database functions. Applied in order by the stack's migration runner.
- `deploy/` Docker Compose stack: Postgres, GoTrue, PostgREST, nginx gateway, API, migrations, backups, optional off-host backups.
- `reference/vcdb/` public breach-loss data (CC BY-SA 4.0, see its README). `scripts/build-vcdb-losses.py` rebuilds it.
- `tests/engine`, `tests/server` unit tests (Jest). `tests/stack/` end-to-end checks against a running stack.
- `docs/phase1-plan.md` original build plan.

## Develop

```bash
pnpm install
pnpm dev              # Vite dev server
pnpm typecheck        # web app
pnpm build:server     # API bundle (dist-server/main.mjs)
pnpm test             # unit tests
pnpm build:preview    # offline view-only preview with demo data (dist-preview/)
```

The stack test needs the Compose stack running and the keys from `deploy/.env`:

```bash
set -a; . deploy/.env; set +a
SITE_URL=http://localhost:8080 pnpm test:stack
```

CI runs the type check, build and unit tests, then starts the full stack and runs the stack test.
