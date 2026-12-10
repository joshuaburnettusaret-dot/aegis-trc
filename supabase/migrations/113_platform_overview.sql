-- Admin console overview for Aegis platform admins: one row per customer organisation, counts only
-- (no customer data). Replaces the sample figures the console used to show.
create or replace function public.platform_overview()
returns table (
  tenant_id uuid, name text, is_demo boolean, rollout_status public.rollout_status, base_currency char(3),
  created_at timestamptz, members int, assets int, open_findings int,
  last_risk_at timestamptz, last_risk_mean numeric, last_risk_currency char(3),
  connectors int, connectors_failing int, last_sync_at timestamptz,
  require_mfa boolean, sso_connections int
)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name, t.is_demo, t.rollout_status, t.base_currency, t.created_at,
    (select count(*)::int from public.tenant_members m where m.tenant_id = t.id),
    (select count(*)::int from public.assets a where a.tenant_id = t.id),
    (select count(*)::int from public.findings f where f.tenant_id = t.id and f.status = 'open'),
    r.created_at, r.mean, r.currency,
    (select count(*)::int from public.connectors c where c.tenant_id = t.id and c.enabled),
    (select count(*)::int from public.connectors c where c.tenant_id = t.id and c.enabled and c.last_status = 'error'),
    (select max(c.last_sync_at) from public.connectors c where c.tenant_id = t.id),
    t.require_mfa,
    (select count(*)::int from public.sso_connections s where s.tenant_id = t.id)
  from public.tenants t
  left join lateral (select rr.created_at, rr.mean, rr.currency from public.risk_runs rr
                     where rr.tenant_id = t.id order by rr.created_at desc limit 1) r on true
  where app.is_platform_admin()
  order by t.is_demo, t.name
$$;
revoke all on function public.platform_overview() from public, anon;
grant execute on function public.platform_overview() to authenticated;
