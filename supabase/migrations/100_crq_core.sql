-- AEGIS-TRC Phase 1: tenancy and CRQ core schema.
-- Runs on Supabase Postgres (self-hosted). auth.uid() comes from the GoTrue JWT.
-- Every tenant-scoped table is protected by RLS using membership in public.tenant_members.

create extension if not exists pgcrypto;

create schema if not exists app;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Tenancy
-- ---------------------------------------------------------------------------

create table public.tenants (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 200),
  slug        text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  is_demo     boolean not null default false,
  base_currency char(3) not null default 'USD' check (base_currency in ('USD','EUR')),
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id)
);

create type public.member_role as enum ('owner', 'admin', 'analyst', 'viewer');

create table public.tenant_members (
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       public.member_role not null default 'viewer',
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index on public.tenant_members (user_id);

-- Role rank for "at least" checks.
create or replace function app.role_rank(r public.member_role)
returns int language sql immutable as $$
  select case r when 'owner' then 4 when 'admin' then 3 when 'analyst' then 2 else 1 end
$$;

-- Membership check. SECURITY DEFINER so policies on tenant_members do not recurse.
create or replace function app.has_role(p_tenant uuid, p_min public.member_role default 'viewer')
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant
      and m.user_id = auth.uid()
      and app.role_rank(m.role) >= app.role_rank(p_min)
  )
$$;
revoke all on function app.has_role(uuid, public.member_role) from public;
grant execute on function app.has_role(uuid, public.member_role) to authenticated;
grant execute on function app.role_rank(public.member_role) to authenticated;

-- ---------------------------------------------------------------------------
-- Taxonomies (design package 3.3 and 3.4). Global reference data, read-only to users.
-- ---------------------------------------------------------------------------

create table public.asset_classes (
  id          text primary key,
  definition  text not null,
  precedence  int  not null unique   -- 1 = highest (EXT_WEB)
);

create table public.control_classes (
  id          text primary key,
  definition  text not null,
  weakness    int  not null           -- higher = weaker; primary control = weakest applicable
);

insert into public.asset_classes (id, definition, precedence) values
  ('EXT_WEB',        'Internet-facing web applications and APIs', 1),
  ('EXT_NET',        'Internet-facing network infrastructure (VPN gateways, firewalls, exposed RDP/SSH)', 2),
  ('IDENTITY_INFRA', 'Identity providers, AD/Entra, PAM systems', 3),
  ('DATA_STORE',     'Databases, file shares, data lakes', 4),
  ('OT_ICS',         'Operational technology / industrial control systems', 5),
  ('CLOUD_WORKLOAD', 'Cloud-hosted compute, storage, containers', 6),
  ('INT_SERVER',     'Internal servers, non-OT', 7),
  ('INT_ENDPOINT',   'Internal workstations and laptops', 8);

insert into public.control_classes (id, definition, weakness) values
  ('EDR_COVERED',          'Active EDR/XDR agent deployed and reporting', 1),
  ('SEGMENTED',            'Network-isolated (VLAN, microsegmentation, zero-trust enforced)', 2),
  ('PATCH_MANAGED',        'Under active patch management SLA', 3),
  ('COMPENSATING_CONTROL', 'No native control, documented compensating measure present', 4),
  ('UNMANAGED',            'No endpoint agent, no active monitoring', 5),
  ('LEGACY_UNSUPPORTED',   'End-of-life/unsupported systems, no patch path', 6);

-- ---------------------------------------------------------------------------
-- Entities and assets
-- ---------------------------------------------------------------------------

create table public.entities (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  name        text not null check (length(name) between 1 and 200),
  country     char(2),
  sector      text,
  created_at  timestamptz not null default now(),
  unique (tenant_id, name)
);
create index on public.entities (tenant_id);

create type public.confidence_flag as enum ('high', 'medium', 'low');

create table public.assets (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  entity_id        uuid not null references public.entities(id) on delete cascade,
  name             text not null,
  external_ref     text,                          -- CMDB / vendor asset id
  asset_class      text not null references public.asset_classes(id),
  secondary_class  text references public.asset_classes(id),
  control_tags     text[] not null default '{}',
  primary_control  text not null references public.control_classes(id),
  criticality      text not null default 'medium' check (criticality in ('critical','high','medium','low')),
  value_estimate   numeric(18,2) check (value_estimate >= 0),
  confidence_flag  public.confidence_flag not null default 'low',
  assignment_source text not null default 'default' check (assignment_source in ('cmdb','vendor_tag','default','manual')),
  last_seen_at     timestamptz,
  created_at       timestamptz not null default now(),
  unique (entity_id, external_ref)
);
create index on public.assets (tenant_id);
create index on public.assets (entity_id, asset_class, primary_control);

-- Primary control = weakest applicable tag (GRL item 11). Empty tag set = UNMANAGED (GRL item 7).
create or replace function app.weakest_control(tags text[])
returns text language sql stable as $$
  select coalesce(
    (select c.id from public.control_classes c where c.id = any(tags) order by c.weakness desc limit 1),
    'UNMANAGED')
$$;

create or replace function app.assets_set_primary_control()
returns trigger language plpgsql as $$
begin
  new.primary_control := app.weakest_control(new.control_tags);
  return new;
end $$;

create trigger assets_primary_control
  before insert or update of control_tags on public.assets
  for each row execute function app.assets_set_primary_control();

-- Keep tenant_id consistent with the parent entity.
create or replace function app.check_entity_tenant()
returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.entities e where e.id = new.entity_id and e.tenant_id = new.tenant_id) then
    raise exception 'entity % does not belong to tenant %', new.entity_id, new.tenant_id;
  end if;
  return new;
end $$;

create trigger assets_entity_tenant before insert or update on public.assets
  for each row execute function app.check_entity_tenant();

-- ---------------------------------------------------------------------------
-- Canonical event envelope (design 3.5). Insert-only.
-- ---------------------------------------------------------------------------

create type public.event_type as enum ('TEF', 'Vulnerability', 'LossMagnitude', 'CostActual');
create type public.canonical_tier as enum ('Critical', 'High', 'Medium', 'Low');

create table public.canonical_events (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  entity_id           uuid not null references public.entities(id) on delete cascade,
  asset_id            uuid references public.assets(id) on delete set null,
  event_type          public.event_type not null,
  bucket_key          text not null,                -- ASSET_CLASS:CONTROL_CLASS
  canonical_tier      public.canonical_tier,
  payload             jsonb not null default '{}',
  confidence_flag     public.confidence_flag not null default 'low',
  source_system       text not null,
  source_ref          text,
  occurred_at         timestamptz not null,
  ingestion_timestamp timestamptz not null default now(),
  schema_version      int not null default 1,
  is_demo             boolean not null default false
);
create index on public.canonical_events (tenant_id, entity_id, event_type, occurred_at desc);
create index on public.canonical_events (tenant_id, bucket_key);

create trigger events_entity_tenant before insert on public.canonical_events
  for each row execute function app.check_entity_tenant();

create or replace function app.reject_mutation()
returns trigger language plpgsql as $$
begin
  raise exception '% is insert-only', tg_table_name;
end $$;

create trigger canonical_events_insert_only before update or delete on public.canonical_events
  for each row when (current_user <> 'postgres') execute function app.reject_mutation();

-- ---------------------------------------------------------------------------
-- Scenarios and simulation runs
-- ---------------------------------------------------------------------------

create table public.scenarios (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  entity_id    uuid not null references public.entities(id) on delete cascade,
  name         text not null,
  description  text,
  buckets      text[] not null default '{}',
  -- FAIR inputs until posteriors exist (Phase 5). Shape validated by the engine.
  fair_inputs  jsonb not null default '{}',
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on public.scenarios (tenant_id, entity_id);

create trigger scenarios_entity_tenant before insert or update on public.scenarios
  for each row execute function app.check_entity_tenant();

create table public.simulation_runs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  scenario_id      uuid not null references public.scenarios(id) on delete cascade,
  engine_version   text not null,
  iterations       int not null check (iterations > 0),
  inputs_snapshot  jsonb not null,
  currency         char(3) not null check (currency in ('USD','EUR')),
  fx_rate          numeric(18,8),
  fx_source        text,
  p10              numeric(18,2) not null,
  p50              numeric(18,2) not null,
  p90              numeric(18,2) not null,
  mean             numeric(18,2),
  tier_source      text,
  is_demo          boolean not null default false,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now()
);
create index on public.simulation_runs (tenant_id, scenario_id, created_at desc);

create trigger simulation_runs_insert_only before update or delete on public.simulation_runs
  for each row when (current_user <> 'postgres') execute function app.reject_mutation();

create table public.fx_rates (
  rate_date  date not null,
  base       char(3) not null,
  quote      char(3) not null,
  rate       numeric(18,8) not null check (rate > 0),
  source     text not null,
  primary key (rate_date, base, quote)
);

-- ---------------------------------------------------------------------------
-- Audit log for CRQ actions
-- ---------------------------------------------------------------------------

create table public.audit_events (
  id          bigint generated always as identity primary key,
  tenant_id   uuid references public.tenants(id) on delete cascade,
  actor_id    uuid,
  action      text not null,
  target_type text,
  target_id   text,
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index on public.audit_events (tenant_id, created_at desc);

create trigger audit_events_insert_only before update or delete on public.audit_events
  for each row when (current_user <> 'postgres') execute function app.reject_mutation();
