-- Two-factor sign-in (TOTP, built into GoTrue).
--
-- An organisation can require two-factor sign-in. When it does, a session that has not
-- completed the second factor (JWT claim aal = 'aal1') has no access to that organisation's
-- data: app.has_role, which every policy and RPC uses, returns false. Platform admins
-- (Aegis staff) always need a two-factor session.

alter table public.tenants add column require_mfa boolean not null default false;

create or replace function app.session_aal()
returns text language sql stable as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1')
$$;
grant execute on function app.session_aal() to authenticated;

create or replace function app.has_role(p_tenant uuid, p_min public.member_role default 'viewer')
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.tenant_members m join public.tenants t on t.id = m.tenant_id
    where m.tenant_id = p_tenant
      and m.user_id = auth.uid()
      and app.role_rank(m.role) >= app.role_rank(p_min)
      and (not t.require_mfa or app.session_aal() = 'aal2')
  )
$$;

create or replace function app.is_platform_admin()
returns boolean language sql stable as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'platform_admin')::boolean, false)
     and app.session_aal() = 'aal2'
$$;

-- Tenant list: only organisations the session may open. mfa_status() tells the app
-- whether a second factor is needed to see the rest.
drop function public.my_tenants();
create function public.my_tenants()
returns table (tenant_id uuid, name text, slug text, role public.member_role, is_demo boolean,
               base_currency char(3), rollout_status public.rollout_status, require_mfa boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name, t.slug, m.role, t.is_demo, t.base_currency, t.rollout_status, t.require_mfa
  from public.tenant_members m join public.tenants t on t.id = m.tenant_id
  where m.user_id = auth.uid()
    and (not t.require_mfa or app.session_aal() = 'aal2')
  order by t.name
$$;
revoke all on function public.my_tenants() from public, anon;
grant execute on function public.my_tenants() to authenticated;

create or replace function public.mfa_status()
returns table (aal text, required boolean, required_by text[])
language sql stable security definer set search_path = public, pg_temp as $$
  select app.session_aal(),
         coalesce((auth.jwt() -> 'app_metadata' ->> 'platform_admin')::boolean, false)
           or exists (select 1 from public.tenant_members m join public.tenants t on t.id = m.tenant_id
                      where m.user_id = auth.uid() and t.require_mfa),
         coalesce(array(select t.name from public.tenant_members m join public.tenants t on t.id = m.tenant_id
                        where m.user_id = auth.uid() and t.require_mfa order by t.name), '{}')
$$;
revoke all on function public.mfa_status() from public, anon;
grant execute on function public.mfa_status() to authenticated;

-- Owners turn the requirement on or off. Turning it on needs the owner's own two-factor
-- session, so nobody locks an organisation (or themselves) out by accident.
create or replace function public.set_require_mfa(p_tenant uuid, p_required boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app.has_role(p_tenant, 'owner') then
    raise exception 'only owners can change the two-factor requirement';
  end if;
  if p_required and app.session_aal() <> 'aal2' then
    raise exception 'set up two-factor sign-in for your own account first';
  end if;
  update public.tenants set require_mfa = p_required where id = p_tenant;
end $$;
revoke all on function public.set_require_mfa(uuid, boolean) from public, anon;
grant execute on function public.set_require_mfa(uuid, boolean) to authenticated;

-- Audit the requirement with the other tenant settings.
create or replace function app.audit_tenant_row()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
  values (new.id, auth.uid(), 'update', 'tenants', new.id::text,
          jsonb_build_object('name', new.name, 'base_currency', new.base_currency, 'rollout_status', new.rollout_status,
                             'previous_currency', old.base_currency, 'industry_naics', new.industry_naics,
                             'employee_band', new.employee_band, 'require_mfa', new.require_mfa,
                             'previous_require_mfa', old.require_mfa));
  return new;
end $$;
