-- AEGIS-TRC Phase 3: costing engine data (design package, Model B structure).
-- Cost lines carry a vendor-quote / list-price range (a prior, never a substitute for an actual).
-- Actuals (invoices, SOWs, contracts) are stored insert-only; calibration from them is Model B (Phase 5).
-- Estimates combine cost lines and quantities; runs are written only by the engine service.

create type public.cost_component as enum ('labor', 'hardware', 'facilities', 'licensing');
create type public.cost_document_type as enum ('invoice', 'sow', 'contract', 'other');

create table public.cost_lines (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  -- null = applies to every entity in the organisation
  entity_id    uuid references public.entities(id) on delete cascade,
  component    public.cost_component not null,
  name         text not null check (length(name) between 2 and 200),
  -- what one unit is: hour, device, m2-month, seat-year ...
  unit         text not null check (length(unit) between 1 and 40),
  currency     char(3) not null check (currency in ('USD','EUR')),
  -- 90% range for the cost of one unit, from vendor quotes or list prices
  quote_low    numeric(18,2) not null check (quote_low > 0),
  quote_high   numeric(18,2) not null,
  quote_source text not null check (length(quote_source) between 2 and 500),
  notes        text,
  is_demo      boolean not null default false,
  created_by   uuid references auth.users(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (quote_high >= quote_low)
);
create index on public.cost_lines (tenant_id, component);

create table public.cost_actuals (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  cost_line_id  uuid not null references public.cost_lines(id) on delete cascade,
  unit_cost     numeric(18,2) not null check (unit_cost > 0),
  quantity      numeric(18,4) not null check (quantity > 0),
  currency      char(3) not null check (currency in ('USD','EUR')),
  incurred_on   date not null,
  document_type public.cost_document_type not null,
  source_ref    text not null check (length(source_ref) between 1 and 300),
  is_demo       boolean not null default false,
  created_by    uuid references auth.users(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create index on public.cost_actuals (tenant_id, cost_line_id, incurred_on desc);

create table public.cost_estimates (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  entity_id   uuid not null references public.entities(id) on delete cascade,
  name        text not null check (length(name) between 2 and 200),
  description text,
  -- [{cost_line_id, quantity_low, quantity_high}], validated by the engine
  items       jsonb not null default '[]',
  is_demo     boolean not null default false,
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.cost_estimates (tenant_id, entity_id);

create table public.cost_estimate_runs (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  estimate_id     uuid not null references public.cost_estimates(id) on delete cascade,
  engine_version  text not null,
  iterations      int not null check (iterations > 0),
  seed            bigint,
  inputs_snapshot jsonb not null,
  currency        char(3) not null check (currency in ('USD','EUR')),
  fx              jsonb not null default '[]',
  p10             numeric(18,2) not null,
  p50             numeric(18,2) not null,
  p90             numeric(18,2) not null,
  mean            numeric(18,2),
  -- which evidence the interval rests on: 'vendor_quote' until Model B calibration exists
  basis           text not null,
  results         jsonb not null default '{}',
  is_demo         boolean not null default false,
  created_by      uuid references auth.users(id),
  created_at      timestamptz not null default now()
);
create index on public.cost_estimate_runs (tenant_id, estimate_id, created_at desc);

-- Tenant consistency checks
create or replace function app.check_cost_line_tenant()
returns trigger language plpgsql as $$
begin
  if new.entity_id is not null and not exists
     (select 1 from public.entities e where e.id = new.entity_id and e.tenant_id = new.tenant_id) then
    raise exception 'entity % does not belong to tenant %', new.entity_id, new.tenant_id;
  end if;
  return new;
end $$;
create trigger cost_lines_tenant before insert or update on public.cost_lines
  for each row execute function app.check_cost_line_tenant();

create or replace function app.check_actual_tenant()
returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.cost_lines l where l.id = new.cost_line_id and l.tenant_id = new.tenant_id) then
    raise exception 'cost line % does not belong to tenant %', new.cost_line_id, new.tenant_id;
  end if;
  return new;
end $$;
create trigger cost_actuals_tenant before insert on public.cost_actuals
  for each row execute function app.check_actual_tenant();

create trigger cost_estimates_entity_tenant before insert or update on public.cost_estimates
  for each row execute function app.check_entity_tenant();

create or replace function app.check_estimate_tenant()
returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.cost_estimates e where e.id = new.estimate_id and e.tenant_id = new.tenant_id) then
    raise exception 'estimate % does not belong to tenant %', new.estimate_id, new.tenant_id;
  end if;
  return new;
end $$;
create trigger cost_estimate_runs_tenant before insert on public.cost_estimate_runs
  for each row execute function app.check_estimate_tenant();

-- Insert-only records
create trigger cost_actuals_insert_only before update or delete on public.cost_actuals
  for each row when (current_user <> 'postgres') execute function app.reject_mutation();
create trigger cost_estimate_runs_insert_only before update or delete on public.cost_estimate_runs
  for each row when (current_user <> 'postgres') execute function app.reject_mutation();

create trigger cost_lines_touch before update on public.cost_lines
  for each row execute function app.touch_updated_at();
create trigger cost_estimates_touch before update on public.cost_estimates
  for each row execute function app.touch_updated_at();

-- Row-level security
alter table public.cost_lines         enable row level security;
alter table public.cost_actuals       enable row level security;
alter table public.cost_estimates     enable row level security;
alter table public.cost_estimate_runs enable row level security;

revoke all on public.cost_lines, public.cost_actuals, public.cost_estimates, public.cost_estimate_runs from anon;
grant select, insert, update, delete on public.cost_lines, public.cost_estimates to authenticated;
grant select, insert on public.cost_actuals to authenticated;
grant select on public.cost_estimate_runs to authenticated;

do $$
declare t text;
begin
  foreach t in array array['cost_lines','cost_estimates'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (app.has_role(tenant_id))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (app.has_role(tenant_id, ''analyst''))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (app.has_role(tenant_id, ''analyst'')) with check (app.has_role(tenant_id, ''analyst''))', t);
    execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (app.has_role(tenant_id, ''admin''))', t);
  end loop;
  execute 'create policy cost_actuals_read on public.cost_actuals for select to authenticated using (app.has_role(tenant_id))';
  execute 'create policy cost_actuals_insert on public.cost_actuals for insert to authenticated with check (app.has_role(tenant_id, ''analyst''))';
  execute 'create policy cost_estimate_runs_read on public.cost_estimate_runs for select to authenticated using (app.has_role(tenant_id))';
  foreach t in array array['cost_lines','cost_actuals','cost_estimates','cost_estimate_runs'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function app.audit_row()', t);
  end loop;
end $$;
