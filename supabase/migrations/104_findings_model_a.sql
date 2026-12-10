-- AEGIS-TRC Phase 4: telemetry-driven risk.
-- findings: current state of scanner findings (open / resolved), one row per source finding.
-- model_parameters: versioned Model A parameters and severity crosswalk (governance artifact).
-- risk_runs: engine-only portfolio simulations with posterior snapshot, per bucket/asset/finding results.
-- connectors: read-only connections to customer security tools (secrets kept outside the database rows users can read).

create type public.finding_status as enum ('open', 'resolved');

create table public.findings (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  entity_id         uuid not null references public.entities(id) on delete cascade,
  asset_id          uuid not null references public.assets(id) on delete cascade,
  source_system     text not null,
  finding_ref       text not null,
  cve               text,
  title             text,
  cvss              numeric(3,1) check (cvss between 0 and 10),
  native_severity   text,
  exploit_available boolean not null default false,
  canonical_tier    public.canonical_tier not null,
  -- GRL 1: failed = Critical/High + exploit confirmed; everything else held
  control_outcome   text not null check (control_outcome in ('failed', 'held')),
  crosswalk_version text not null,
  status            public.finding_status not null default 'open',
  first_seen_at     timestamptz not null,
  last_seen_at      timestamptz not null,
  resolved_at       timestamptz,
  is_demo           boolean not null default false,
  unique (tenant_id, source_system, finding_ref)
);
create index on public.findings (tenant_id, status, asset_id);

-- Versioned model parameters. tenant_id null = platform default. New versions are inserted, never edited.
create table public.model_parameters (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid references public.tenants(id) on delete cascade,
  version     text not null,
  params      jsonb not null,
  status      text not null default 'working_default' check (status in ('working_default', 'approved', 'superseded')),
  notes       text,
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (tenant_id, version)
);

create table public.risk_runs (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants(id) on delete cascade,
  trigger           text not null check (trigger in ('ingest', 'manual', 'schedule')),
  engine_version    text not null,
  model_version     text not null,
  params_version    text not null,
  crosswalk_version text not null,
  iterations        int not null check (iterations > 0),
  seed              bigint not null,
  currency          char(3) not null check (currency in ('USD','EUR')),
  p10               numeric(18,2) not null,
  p50               numeric(18,2) not null,
  p90               numeric(18,2) not null,
  mean              numeric(18,2) not null,
  -- headline provenance (GRL 24): High / Medium / Low from tier_source mix
  confidence        text not null check (confidence in ('high', 'medium', 'low')),
  open_findings     int not null,
  -- posterior snapshot + per entity / bucket / asset / finding results
  results           jsonb not null,
  is_demo           boolean not null default false,
  created_by        uuid references auth.users(id),
  created_at        timestamptz not null default now()
);
create index on public.risk_runs (tenant_id, created_at desc);

-- Read-only connectors to customer security tools. Credentials live in connector_secrets,
-- which no user role can read; only the engine service (service_role) uses them.
create table public.connectors (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  entity_id      uuid not null references public.entities(id) on delete cascade,
  kind           text not null,
  display_name   text not null check (length(display_name) between 2 and 120),
  config         jsonb not null default '{}',
  enabled        boolean not null default true,
  last_sync_at   timestamptz,
  last_status    text,
  last_message   text,
  created_by     uuid references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now()
);
create table public.connector_secrets (
  connector_id uuid primary key references public.connectors(id) on delete cascade,
  secret       jsonb not null,
  updated_at   timestamptz not null default now()
);

create trigger findings_entity_tenant before insert or update on public.findings
  for each row execute function app.check_entity_tenant();
create trigger connectors_entity_tenant before insert or update on public.connectors
  for each row execute function app.check_entity_tenant();
create trigger risk_runs_insert_only before update or delete on public.risk_runs
  for each row when (current_user <> 'postgres') execute function app.reject_mutation();
create trigger model_parameters_insert_only before delete on public.model_parameters
  for each row when (current_user <> 'postgres') execute function app.reject_mutation();

alter table public.findings          enable row level security;
alter table public.model_parameters  enable row level security;
alter table public.risk_runs         enable row level security;
alter table public.connectors        enable row level security;
alter table public.connector_secrets enable row level security;

revoke all on public.findings, public.model_parameters, public.risk_runs, public.connectors, public.connector_secrets from anon, authenticated;
grant select on public.findings, public.risk_runs, public.model_parameters to authenticated;
grant select, update (display_name, enabled, config), delete on public.connectors to authenticated;
-- connector_secrets: no grants to users at all.

create policy findings_read on public.findings for select to authenticated using (app.has_role(tenant_id));
create policy risk_runs_read on public.risk_runs for select to authenticated using (app.has_role(tenant_id));
create policy params_read on public.model_parameters for select to authenticated
  using (tenant_id is null or app.has_role(tenant_id));
create policy connectors_read on public.connectors for select to authenticated using (app.has_role(tenant_id));
create policy connectors_update on public.connectors for update to authenticated
  using (app.has_role(tenant_id, 'admin')) with check (app.has_role(tenant_id, 'admin'));
create policy connectors_delete on public.connectors for delete to authenticated using (app.has_role(tenant_id, 'admin'));

do $$
declare t text;
begin
  -- findings change on every sync; each ingest batch writes one audit event instead.
  foreach t in array array['risk_runs','connectors'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function app.audit_row()', t);
  end loop;
end $$;

-- model_parameters has a nullable tenant: audit tenant-specific versions only.
create or replace function app.audit_params()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.tenant_id is not null then
    insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, auth.uid(), lower(tg_op), 'model_parameters', new.id::text,
            jsonb_build_object('version', new.version, 'status', new.status));
  end if;
  return new;
end $$;
create trigger model_parameters_audit after insert or update on public.model_parameters
  for each row execute function app.audit_params();

-- Results that change when risk is recomputed should not flood the audit trail with full payloads.
create or replace function app.audit_row()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare rec record;
begin
  rec := coalesce(new, old);
  -- Sync bookkeeping (last seen / last scanned) is not a change worth auditing.
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'last_seen_at' - 'last_scanned_at' - 'updated_at')
                        = (to_jsonb(old) - 'last_seen_at' - 'last_scanned_at' - 'updated_at') then
    return new;
  end if;
  insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
  values (rec.tenant_id, auth.uid(), lower(tg_op), tg_table_name,
          coalesce(to_jsonb(rec)->>'id', to_jsonb(rec)->>'user_id'),
          case when tg_op = 'DELETE' then '{}'::jsonb
               else to_jsonb(new) - 'payload' - 'inputs_snapshot' - 'results' - 'items' end);
  return rec;
end $$;

-- Vulnerability node observations: an asset counts as observed once a scanner has reported on it.
alter table public.assets add column last_scanned_at timestamptz;

-- Idempotent ingestion: the same source record is stored once (NULL source_ref rows are unaffected).
create unique index canonical_events_source_uniq on public.canonical_events (tenant_id, source_system, source_ref);
