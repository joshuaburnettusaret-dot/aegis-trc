# AEGIS-TRC

Cyber risk quantification (CRQ) platform: FAIR-aligned Monte Carlo loss estimates (P10/P50/P90, $/€), local cost modeling, vendor telemetry ingestion and an auditable model chain.

## Status

This repository is the consolidated baseline (v2.2.0) of the MGX-generated prototype:

- v2.1 (v2.0 + v2.0.6 server/admin/DLQ/Trust page + v2.1 Docker) merged with the Feb 2026 "v2.2 (2)" test, type and dependency fixes.
- Hardcoded Supabase keys removed. Configure through environment variables (see `.env.example`); `src/lib/supabase-secure.ts` is the client.
- Phase 1 (done): self-hosted Docker stack (`deploy/`), CRQ schema with tenant RLS (`supabase/migrations/`), real login, and live tenant data on Overview, Events, Assets, Access Control and Audit Trail. Other tabs still show sample content and say so on screen.
- Next: Phase 2, the FAIR Monte Carlo engine. See `docs/phase1-plan.md` for the roadmap.

Deploying: see [deploy/README.md](deploy/README.md).

Legacy generator notes and the v2.2 pre-release reports are kept in `docs/legacy/` for reference.

## Develop

```bash
pnpm install
pnpm dev            # Vite dev server
pnpm exec tsc --noEmit -p tsconfig.app.json
pnpm exec vite build
pnpm test           # Jest
```

Baseline on import: typecheck clean, build passes, 146 tests pass / 83 skipped (need env), ESLint reports ~690 issues (mostly `any` in tests).

## Layout

- `src/` React 18 + TypeScript + Vite + Tailwind/shadcn front end; `src/server`, `src/routes`, `src/services` Express API stubs
- `migrations/`, `db/` Supabase/PostgreSQL schema with RLS
- `services/` service skeletons (compliance, KMS, licensing, normalizer, ingest, retention, secrets vault)
- `packages/connectors-sdk`, `connectors/` connector SDK with Tenable, Splunk, ServiceNow
- `Dockerfile`, `docker-compose.yml`, `nginx.conf` static front-end container
