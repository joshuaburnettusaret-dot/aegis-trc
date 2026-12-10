-- AEGIS-TRC Phase 2: reporting-currency governance, amount currencies, and engine-only simulation runs.

-- ---------------------------------------------------------------------------
-- Rollout status and reporting currency
-- ---------------------------------------------------------------------------
create type public.rollout_status as enum ('onboarding', 'active');

alter table public.tenants
  add column rollout_status public.rollout_status not null default 'onboarding',
  add column rollout_completed_at timestamptz,
  add column rollout_completed_by uuid references auth.users(id);

comment on column public.tenants.base_currency is
  'Reporting currency (USD/EUR). Free to change during onboarding; after rollout only through currency_change_requests.';

-- Users may no longer update base_currency directly.
revoke update on public.tenants from authenticated;
grant update (name) on public.tenants to authenticated;

-- Audit tenants changes as well.
create trigger tenants_audit after update on public.tenants
  for each row execute function app.audit_row();

create or replace function app.audit_tenant_row()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
  values (new.id, auth.uid(), 'update', 'tenants', new.id::text,
          jsonb_build_object('name', new.name, 'base_currency', new.base_currency, 'rollout_status', new.rollout_status,
                             'previous_currency', old.base_currency));
  return new;
end $$;
drop trigger tenants_audit on public.tenants;
create trigger tenants_audit after update on public.tenants
  for each row execute function app.audit_tenant_row();

-- Amounts remember the currency they were entered in.
alter table public.assets add column value_currency char(3) check (value_currency in ('USD','EUR'));
update public.assets a set value_currency = t.base_currency from public.tenants t where t.id = a.tenant_id;

create or replace function app.default_value_currency()
returns trigger language plpgsql as $$
begin
  if new.value_currency is null then
    select base_currency into new.value_currency from public.tenants where id = new.tenant_id;
  end if;
  return new;
end $$;
create trigger assets_value_currency before insert on public.assets
  for each row execute function app.default_value_currency();

-- ---------------------------------------------------------------------------
-- Currency change workflow
-- ---------------------------------------------------------------------------
create type public.request_status as enum ('pending', 'approved', 'rejected', 'cancelled');

create table public.currency_change_requests (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  from_currency char(3) not null,
  to_currency   char(3) not null check (to_currency in ('USD','EUR')),
  reason        text not null check (length(reason) between 10 and 2000),
  status        public.request_status not null default 'pending',
  requested_by  uuid not null references auth.users(id),
  requested_at  timestamptz not null default now(),
  decided_by    uuid references auth.users(id),
  decided_at    timestamptz,
  decision_note text
);
create unique index currency_one_pending on public.currency_change_requests (tenant_id) where status = 'pending';
create index on public.currency_change_requests (tenant_id, requested_at desc);

alter table public.currency_change_requests enable row level security;
grant select on public.currency_change_requests to authenticated;
create policy ccr_read on public.currency_change_requests for select to authenticated
  using (app.has_role(tenant_id));

create or replace function app.audit_currency_request()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
  values (new.tenant_id, auth.uid(),
          case when tg_op = 'INSERT' then 'currency_change_requested' else 'currency_change_' || new.status::text end,
          'currency_change_requests', new.id::text,
          jsonb_build_object('from', new.from_currency, 'to', new.to_currency, 'reason', new.reason,
                             'note', new.decision_note, 'status', new.status));
  return new;
end $$;
create trigger currency_requests_audit after insert or update on public.currency_change_requests
  for each row execute function app.audit_currency_request();

-- During onboarding: admins set the reporting currency directly.
create or replace function public.set_reporting_currency(p_tenant uuid, p_currency char(3))
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_status public.rollout_status;
begin
  if not app.has_role(p_tenant, 'admin') then raise exception 'insufficient privileges'; end if;
  if p_currency not in ('USD','EUR') then raise exception 'unsupported currency'; end if;
  select rollout_status into v_status from public.tenants where id = p_tenant;
  if v_status <> 'onboarding' then
    raise exception 'rollout is complete: submit a currency change request for approval';
  end if;
  update public.tenants set base_currency = p_currency where id = p_tenant;
end $$;

-- Owners mark rollout complete; from then on currency changes need approval.
create or replace function public.complete_rollout(p_tenant uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app.has_role(p_tenant, 'owner') then raise exception 'only owners can complete rollout'; end if;
  update public.tenants
     set rollout_status = 'active', rollout_completed_at = now(), rollout_completed_by = auth.uid()
   where id = p_tenant and rollout_status = 'onboarding';
end $$;

create or replace function public.request_currency_change(p_tenant uuid, p_currency char(3), p_reason text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_from char(3); v_status public.rollout_status; v_id uuid;
begin
  if not app.has_role(p_tenant, 'admin') then raise exception 'insufficient privileges'; end if;
  select base_currency, rollout_status into v_from, v_status from public.tenants where id = p_tenant;
  if v_status = 'onboarding' then raise exception 'still onboarding: change the currency directly'; end if;
  if p_currency = v_from then raise exception 'that is already the reporting currency'; end if;
  insert into public.currency_change_requests (tenant_id, from_currency, to_currency, reason, requested_by)
  values (p_tenant, v_from, p_currency, p_reason, auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- Platform operators (Aegis side) carry app_metadata.platform_admin = true in their JWT, set only via the auth admin API.
create or replace function app.is_platform_admin()
returns boolean language sql stable as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'platform_admin')::boolean, false)
$$;
grant execute on function app.is_platform_admin() to authenticated;

-- A different owner of the tenant, or an Aegis platform admin working with the customer, approves or rejects.
-- The requester may cancel but never decide.
create or replace function public.decide_currency_change(p_request uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.currency_change_requests;
begin
  select * into r from public.currency_change_requests where id = p_request for update;
  if r.id is null or r.status <> 'pending' then raise exception 'no pending request'; end if;
  if not (app.has_role(r.tenant_id, 'owner') or app.is_platform_admin()) then
    raise exception 'only another owner or a platform admin can decide currency changes';
  end if;
  if r.requested_by = auth.uid() then raise exception 'a request must be decided by a different owner'; end if;
  update public.currency_change_requests
     set status = case when p_approve then 'approved'::public.request_status else 'rejected'::public.request_status end,
         decided_by = auth.uid(), decided_at = now(), decision_note = p_note
   where id = p_request;
  if p_approve then
    update public.tenants set base_currency = r.to_currency where id = r.tenant_id and base_currency = r.from_currency;
    if not found then raise exception 'reporting currency changed since the request; submit a new request'; end if;
  end if;
end $$;

create or replace function public.cancel_currency_change(p_request uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.currency_change_requests
     set status = 'cancelled', decided_by = auth.uid(), decided_at = now()
   where id = p_request and status = 'pending' and requested_by = auth.uid();
  if not found then raise exception 'no pending request of yours'; end if;
end $$;

-- Pending requests across tenants, for platform admins.
create or replace function public.pending_currency_requests()
returns table (id uuid, tenant_id uuid, tenant_name text, from_currency char(3), to_currency char(3), reason text,
               requested_by_email text, requested_at timestamptz)
language sql stable security definer set search_path = public, auth, pg_temp as $$
  select r.id, r.tenant_id, t.name, r.from_currency, r.to_currency, r.reason, u.email::text, r.requested_at
  from public.currency_change_requests r
  join public.tenants t on t.id = r.tenant_id
  join auth.users u on u.id = r.requested_by
  where r.status = 'pending' and app.is_platform_admin()
  order by r.requested_at
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.pending_currency_requests()',
    'public.set_reporting_currency(uuid, char)', 'public.complete_rollout(uuid)',
    'public.request_currency_change(uuid, char, text)', 'public.decide_currency_change(uuid, boolean, text)',
    'public.cancel_currency_change(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- my_tenants now also reports rollout status (drop first: the return type changes).
drop function public.my_tenants();
create function public.my_tenants()
returns table (tenant_id uuid, name text, slug text, role public.member_role, is_demo boolean,
               base_currency char(3), rollout_status public.rollout_status)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name, t.slug, m.role, t.is_demo, t.base_currency, t.rollout_status
  from public.tenant_members m join public.tenants t on t.id = m.tenant_id
  where m.user_id = auth.uid()
  order by t.name
$$;
revoke all on function public.my_tenants() from public, anon;
grant execute on function public.my_tenants() to authenticated;

-- ---------------------------------------------------------------------------
-- Simulation runs: written only by the engine service (service_role), never by users.
-- ---------------------------------------------------------------------------
revoke insert on public.simulation_runs from authenticated;
drop policy simulation_runs_insert on public.simulation_runs;

alter table public.simulation_runs
  add column seed bigint,
  add column results jsonb not null default '{}',
  add column reporting_currency_at_run char(3);

alter table public.scenarios alter column created_by set default auth.uid();
create or replace function app.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger scenarios_touch before update on public.scenarios
  for each row execute function app.touch_updated_at();
