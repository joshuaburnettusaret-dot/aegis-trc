-- Customer data lifecycle (GDPR): retention settings, organisation deletion with a grace period,
-- and the purge jobs the API runs daily with the service role.
--
-- Purges run as the table owner (SECURITY DEFINER), which the insert-only triggers allow, and set
-- app.purging so the audit triggers do not write a row for every purged record (the purge itself is
-- logged once). Any new audit trigger must carry the same WHEN (app.audit_enabled()) condition.

create or replace function app.audit_enabled()
returns boolean language sql stable as $$
  select coalesce(current_setting('app.purging', true), '') <> 'on'
$$;

do $$
declare r record;
begin
  for r in
    select t.tgname, t.tgrelid::regclass as tbl, pg_get_triggerdef(t.oid) as def
    from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace n on n.oid = p.pronamespace
    where not t.tgisinternal and n.nspname = 'app'
      and p.proname in ('audit_row', 'audit_tenant_row', 'audit_currency_request', 'audit_params')
      and pg_get_triggerdef(t.oid) not like '%WHEN%'
  loop
    execute format('drop trigger %I on %s', r.tgname, r.tbl);
    execute replace(r.def, 'FOR EACH ROW EXECUTE', 'FOR EACH ROW WHEN (app.audit_enabled()) EXECUTE');
  end loop;
end $$;

-- Retention (days) per organisation, and the deletion request.
alter table public.tenants
  add column retention_events_days   int not null default 730 check (retention_events_days between 90 and 3650),
  add column retention_findings_days int not null default 730 check (retention_findings_days between 90 and 3650),
  add column retention_runs_days     int not null default 730 check (retention_runs_days between 90 and 3650),
  add column deletion_requested_at   timestamptz,
  add column deletion_requested_by   uuid,
  add column deletion_due_at         timestamptz;

-- One line per deleted organisation, kept after the data is gone (no customer data, counts only).
create table public.tenant_deletions (
  id            bigint generated always as identity primary key,
  tenant_id     uuid not null,
  tenant_name   text not null,
  requested_by  uuid,
  requested_at  timestamptz,
  deleted_at    timestamptz not null default now(),
  row_counts    jsonb not null default '{}'
);
alter table public.tenant_deletions enable row level security;
create policy tenant_deletions_read on public.tenant_deletions for select to authenticated using (app.is_platform_admin());
grant select on public.tenant_deletions to authenticated;

create table public.retention_runs (
  id          bigint generated always as identity primary key,
  ran_at      timestamptz not null default now(),
  deleted     jsonb not null
);
alter table public.retention_runs enable row level security;
create policy retention_runs_read on public.retention_runs for select to authenticated using (app.is_platform_admin());
grant select on public.retention_runs to authenticated;

-- Owners and admins set retention; owners only may shorten audit-relevant history below a year.
create or replace function public.set_retention(p_tenant uuid, p_events int, p_findings int, p_runs int)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app.has_role(p_tenant, 'admin') then raise exception 'admin role required'; end if;
  if least(p_events, p_findings, p_runs) < 365 and not app.has_role(p_tenant, 'owner') then
    raise exception 'only owners can keep data for less than a year';
  end if;
  update public.tenants set retention_events_days = p_events, retention_findings_days = p_findings,
         retention_runs_days = p_runs where id = p_tenant;
  insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
  values (p_tenant, auth.uid(), 'retention_changed', 'tenants', p_tenant::text,
          jsonb_build_object('events_days', p_events, 'findings_days', p_findings, 'runs_days', p_runs));
end $$;
revoke all on function public.set_retention(uuid, int, int, int) from public, anon;
grant execute on function public.set_retention(uuid, int, int, int) to authenticated;

-- An owner asks for the organisation to be deleted; it happens after a 14-day grace period
-- (any owner can cancel until then). The owner types the organisation's name to confirm.
create or replace function public.request_tenant_deletion(p_tenant uuid, p_confirm_name text)
returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.tenants;
begin
  if not app.has_role(p_tenant, 'owner') then raise exception 'only owners can delete the organisation'; end if;
  select * into t from public.tenants where id = p_tenant for update;
  if t.deletion_due_at is not null then raise exception 'deletion is already scheduled for %', t.deletion_due_at; end if;
  if p_confirm_name is distinct from t.name then raise exception 'type the organisation name exactly to confirm'; end if;
  update public.tenants set deletion_requested_at = now(), deletion_requested_by = auth.uid(),
         deletion_due_at = now() + interval '14 days' where id = p_tenant;
  insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
  values (p_tenant, auth.uid(), 'deletion_requested', 'tenants', p_tenant::text,
          jsonb_build_object('due_at', now() + interval '14 days'));
  return now() + interval '14 days';
end $$;
revoke all on function public.request_tenant_deletion(uuid, text) from public, anon;
grant execute on function public.request_tenant_deletion(uuid, text) to authenticated;

create or replace function public.cancel_tenant_deletion(p_tenant uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app.has_role(p_tenant, 'owner') then raise exception 'only owners can cancel the deletion'; end if;
  update public.tenants set deletion_requested_at = null, deletion_requested_by = null, deletion_due_at = null
  where id = p_tenant and deletion_due_at is not null;
  if not found then raise exception 'no deletion is scheduled'; end if;
  insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
  values (p_tenant, auth.uid(), 'deletion_cancelled', 'tenants', p_tenant::text, '{}');
end $$;
revoke all on function public.cancel_tenant_deletion(uuid) from public, anon;
grant execute on function public.cancel_tenant_deletion(uuid) to authenticated;

-- Daily job (API, service role): delete organisations past their grace period, then apply retention.
create or replace function public.run_data_lifecycle()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d record;
  n bigint;
  deleted_tenants int := 0;
  ev bigint := 0; fi bigint := 0; rr bigint := 0; sr bigint := 0; cr bigint := 0;
  counts jsonb;
begin
  perform set_config('app.purging', 'on', true);

  for d in select * from public.tenants where deletion_due_at is not null and deletion_due_at <= now() loop
    counts := jsonb_build_object(
      'members', (select count(*) from public.tenant_members where tenant_id = d.id),
      'assets', (select count(*) from public.assets where tenant_id = d.id),
      'findings', (select count(*) from public.findings where tenant_id = d.id),
      'events', (select count(*) from public.canonical_events where tenant_id = d.id),
      'audit_events', (select count(*) from public.audit_events where tenant_id = d.id));
    delete from public.tenants where id = d.id;
    insert into public.tenant_deletions (tenant_id, tenant_name, requested_by, requested_at, row_counts)
    values (d.id, d.name, d.deletion_requested_by, d.deletion_requested_at, counts);
    deleted_tenants := deleted_tenants + 1;
  end loop;

  delete from public.canonical_events e using public.tenants t
  where e.tenant_id = t.id and e.occurred_at < now() - make_interval(days => t.retention_events_days);
  get diagnostics ev = row_count;

  delete from public.findings f using public.tenants t
  where f.tenant_id = t.id and f.status = 'resolved'
    and coalesce(f.resolved_at, f.last_seen_at) < now() - make_interval(days => t.retention_findings_days);
  get diagnostics fi = row_count;

  -- Run history: older than the retention period, but never an organisation's latest run.
  delete from public.risk_runs r using public.tenants t
  where r.tenant_id = t.id and r.created_at < now() - make_interval(days => t.retention_runs_days)
    and r.id <> (select r2.id from public.risk_runs r2 where r2.tenant_id = t.id order by r2.created_at desc limit 1);
  get diagnostics rr = row_count;
  delete from public.simulation_runs s using public.tenants t
  where s.tenant_id = t.id and s.created_at < now() - make_interval(days => t.retention_runs_days);
  get diagnostics sr = row_count;
  delete from public.cost_estimate_runs c using public.tenants t
  where c.tenant_id = t.id and c.created_at < now() - make_interval(days => t.retention_runs_days);
  get diagnostics cr = row_count;

  counts := jsonb_build_object('tenants', deleted_tenants, 'events', ev, 'resolved_findings', fi,
                               'risk_runs', rr, 'simulation_runs', sr, 'cost_runs', cr);
  insert into public.retention_runs (deleted) values (counts);
  return counts;
end $$;
revoke all on function public.run_data_lifecycle() from public, anon, authenticated;
grant execute on function public.run_data_lifecycle() to service_role;

-- Tenant list: also the retention settings and any scheduled deletion (for the banner).
drop function public.my_tenants();
create function public.my_tenants()
returns table (tenant_id uuid, name text, slug text, role public.member_role, is_demo boolean,
               base_currency char(3), rollout_status public.rollout_status, require_mfa boolean,
               deletion_due_at timestamptz, retention_events_days int, retention_findings_days int, retention_runs_days int)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name, t.slug, m.role, t.is_demo, t.base_currency, t.rollout_status, t.require_mfa,
         t.deletion_due_at, t.retention_events_days, t.retention_findings_days, t.retention_runs_days
  from public.tenant_members m join public.tenants t on t.id = m.tenant_id
  where m.user_id = auth.uid()
    and (not t.require_mfa or app.session_aal() = 'aal2')
  order by t.name
$$;
revoke all on function public.my_tenants() from public, anon;
grant execute on function public.my_tenants() to authenticated;

-- Organisations an account is the only owner of (account deletion must not orphan them).
create or replace function public.sole_owned_tenants(p_user uuid)
returns table (tenant_id uuid, name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name from public.tenants t
  where exists (select 1 from public.tenant_members m where m.tenant_id = t.id and m.user_id = p_user and m.role = 'owner')
    and not exists (select 1 from public.tenant_members m where m.tenant_id = t.id and m.user_id <> p_user and m.role = 'owner')
    and t.deletion_due_at is null  -- already scheduled for deletion: nothing is orphaned
$$;
revoke all on function public.sole_owned_tenants(uuid) from public, anon, authenticated;
grant execute on function public.sole_owned_tenants(uuid) to service_role;
