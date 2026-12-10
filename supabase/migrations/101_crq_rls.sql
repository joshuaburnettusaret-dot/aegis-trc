-- AEGIS-TRC Phase 1: row-level security and API functions for the CRQ core schema.

-- simulation_runs.tenant_id must match its scenario.
create or replace function app.check_scenario_tenant()
returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.scenarios s where s.id = new.scenario_id and s.tenant_id = new.tenant_id) then
    raise exception 'scenario % does not belong to tenant %', new.scenario_id, new.tenant_id;
  end if;
  return new;
end $$;
create trigger simulation_runs_scenario_tenant before insert on public.simulation_runs
  for each row execute function app.check_scenario_tenant();

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------
alter table public.tenants          enable row level security;
alter table public.tenant_members   enable row level security;
alter table public.asset_classes    enable row level security;
alter table public.control_classes  enable row level security;
alter table public.entities         enable row level security;
alter table public.assets           enable row level security;
alter table public.canonical_events enable row level security;
alter table public.scenarios        enable row level security;
alter table public.simulation_runs  enable row level security;
alter table public.fx_rates         enable row level security;
alter table public.audit_events     enable row level security;

-- Anonymous users get nothing.
revoke all on all tables in schema public from anon;

grant select on public.asset_classes, public.control_classes, public.fx_rates to authenticated;
grant select on public.tenants, public.tenant_members to authenticated;
grant select, insert, update, delete on public.entities, public.assets, public.scenarios to authenticated;
grant select, insert on public.canonical_events, public.simulation_runs to authenticated;
grant select on public.audit_events to authenticated;
grant update (name, base_currency) on public.tenants to authenticated;
grant insert, update, delete on public.tenant_members to authenticated;

-- Reference data
create policy ref_read on public.asset_classes   for select to authenticated using (true);
create policy ref_read on public.control_classes for select to authenticated using (true);
create policy ref_read on public.fx_rates        for select to authenticated using (true);

-- Tenants
create policy tenant_read   on public.tenants for select to authenticated using (app.has_role(id));
create policy tenant_update on public.tenants for update to authenticated
  using (app.has_role(id, 'admin')) with check (app.has_role(id, 'admin'));

-- Members: any member sees the roster; admins manage it; nobody but an owner grants owner.
create policy members_read on public.tenant_members for select to authenticated
  using (app.has_role(tenant_id));
create policy members_insert on public.tenant_members for insert to authenticated
  with check (app.has_role(tenant_id, 'admin') and (role <> 'owner' or app.has_role(tenant_id, 'owner')));
create policy members_update on public.tenant_members for update to authenticated
  using (app.has_role(tenant_id, 'admin'))
  with check (app.has_role(tenant_id, 'admin') and (role <> 'owner' or app.has_role(tenant_id, 'owner')));
create policy members_delete on public.tenant_members for delete to authenticated
  using (app.has_role(tenant_id, 'admin') and user_id <> auth.uid());

-- Tenant-scoped data: viewers read, analysts write, admins delete.
do $$
declare t text;
begin
  foreach t in array array['entities','assets','scenarios'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (app.has_role(tenant_id))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (app.has_role(tenant_id, ''analyst''))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (app.has_role(tenant_id, ''analyst'')) with check (app.has_role(tenant_id, ''analyst''))', t);
    execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (app.has_role(tenant_id, ''admin''))', t);
  end loop;
  foreach t in array array['canonical_events','simulation_runs'] loop
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (app.has_role(tenant_id))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (app.has_role(tenant_id, ''analyst''))', t);
  end loop;
end $$;

create policy audit_read on public.audit_events for select to authenticated
  using (tenant_id is not null and app.has_role(tenant_id, 'admin'));

-- ---------------------------------------------------------------------------
-- Audit triggers (SECURITY DEFINER so users cannot write audit rows directly)
-- ---------------------------------------------------------------------------
create or replace function app.audit_row()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare rec record;
begin
  rec := coalesce(new, old);
  insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
  values (rec.tenant_id, auth.uid(), lower(tg_op), tg_table_name,
          coalesce(to_jsonb(rec)->>'id', to_jsonb(rec)->>'user_id'),
          case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) - 'payload' - 'inputs_snapshot' end);
  return rec;
end $$;

do $$
declare t text;
begin
  foreach t in array array['entities','assets','scenarios','simulation_runs','tenant_members'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function app.audit_row()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RPC: create a tenant and make the caller its owner.
-- ---------------------------------------------------------------------------
create or replace function public.create_tenant(p_name text, p_slug text, p_currency char(3) default 'USD')
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  insert into public.tenants (name, slug, base_currency, created_by)
  values (p_name, p_slug, p_currency, auth.uid()) returning id into v_id;
  insert into public.tenant_members (tenant_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end $$;
revoke all on function public.create_tenant(text, text, char) from public, anon;
grant execute on function public.create_tenant(text, text, char) to authenticated;

-- RPC: the caller's tenants and role, for the tenant switcher.
create or replace function public.my_tenants()
returns table (tenant_id uuid, name text, slug text, role public.member_role, is_demo boolean, base_currency char(3))
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name, t.slug, m.role, t.is_demo, t.base_currency
  from public.tenant_members m join public.tenants t on t.id = m.tenant_id
  where m.user_id = auth.uid()
  order by t.name
$$;
revoke all on function public.my_tenants() from public, anon;
grant execute on function public.my_tenants() to authenticated;

-- RPC: add an existing user to a tenant by email (admins only).
create or replace function public.add_member_by_email(p_tenant uuid, p_email text, p_role public.member_role default 'viewer')
returns void
language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare v_user uuid;
begin
  if not app.has_role(p_tenant, 'admin') then
    raise exception 'insufficient privileges';
  end if;
  if p_role = 'owner' and not app.has_role(p_tenant, 'owner') then
    raise exception 'only owners can grant owner';
  end if;
  select id into v_user from auth.users where lower(email) = lower(p_email);
  if v_user is null then
    raise exception 'no user with that email';
  end if;
  insert into public.tenant_members (tenant_id, user_id, role) values (p_tenant, v_user, p_role)
  on conflict (tenant_id, user_id) do update set role = excluded.role;
end $$;
revoke all on function public.add_member_by_email(uuid, text, public.member_role) from public, anon;
grant execute on function public.add_member_by_email(uuid, text, public.member_role) to authenticated;

-- Roster with emails for the access-control screen.
create or replace function public.tenant_roster(p_tenant uuid)
returns table (user_id uuid, email text, role public.member_role, created_at timestamptz, last_sign_in_at timestamptz)
language sql stable security definer set search_path = public, auth, pg_temp as $$
  select m.user_id, u.email::text, m.role, m.created_at, u.last_sign_in_at
  from public.tenant_members m join auth.users u on u.id = m.user_id
  where m.tenant_id = p_tenant and app.has_role(p_tenant)
  order by m.created_at
$$;
revoke all on function public.tenant_roster(uuid) from public, anon;
grant execute on function public.tenant_roster(uuid) to authenticated;
