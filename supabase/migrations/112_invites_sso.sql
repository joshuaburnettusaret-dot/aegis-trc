-- Email invitations and enterprise SSO (SAML 2.0 through GoTrue).
--
-- Invitations: the API creates the account through GoTrue (emailed link, or a link the admin
-- passes on when no mail server is set up) and adds the membership with add_member_by_email,
-- using the inviting admin's own session so the role checks and audit trail apply.
--
-- SSO: a platform admin (Aegis staff, after checking the customer owns the email domains)
-- registers the customer's identity provider. People who sign in through it join that
-- organisation on first sign-in with its default role. GoTrue keeps SSO accounts separate from
-- password accounts with the same address; the SSO account inherits that member's role.

create table public.sso_connections (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  provider_id   uuid not null unique,            -- GoTrue auth.sso_providers.id
  label         text not null check (length(label) between 1 and 80),
  domains       text[] not null check (cardinality(domains) between 1 and 20),
  default_role  public.member_role not null default 'viewer' check (default_role <> 'owner'),
  created_by    uuid,
  created_at    timestamptz not null default now()
);
create index sso_connections_tenant on public.sso_connections (tenant_id);

alter table public.sso_connections enable row level security;
-- Admins of the organisation can see how SSO is set up; only the API (service role) writes.
create policy sso_read on public.sso_connections for select to authenticated
  using (app.has_role(tenant_id, 'admin') or app.is_platform_admin());
grant select on public.sso_connections to authenticated;

create trigger audit_sso_connections after insert or update or delete on public.sso_connections
  for each row execute function app.audit_row();

-- Called by the app after every sign-in; does nothing for password accounts.
create or replace function public.claim_sso_membership()
returns table (tenant_id uuid, role public.member_role)
language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_domain text;
  c public.sso_connections;
  v_role public.member_role;
begin
  if v_uid is null then return; end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.is_sso_user;
  if v_email is null then return; end if;
  v_domain := split_part(v_email, '@', 2);

  for c in
    select sc.* from public.sso_connections sc
    where exists (select 1 from auth.identities i
                  where i.user_id = v_uid and i.provider = 'sso:' || sc.provider_id::text)
      and v_domain = any (sc.domains)
  loop
    if not exists (select 1 from public.tenant_members m where m.tenant_id = c.tenant_id and m.user_id = v_uid) then
      -- Same person's password account in this organisation: keep their role.
      select m.role into v_role
      from public.tenant_members m join auth.users u on u.id = m.user_id
      where m.tenant_id = c.tenant_id and lower(u.email) = v_email and not u.is_sso_user
      order by app.role_rank(m.role) desc limit 1;
      insert into public.tenant_members (tenant_id, user_id, role)
      values (c.tenant_id, v_uid, coalesce(v_role, c.default_role));
      insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
      values (c.tenant_id, v_uid, 'sso_join', 'tenant_members', v_uid::text,
              jsonb_build_object('email', v_email, 'role', coalesce(v_role, c.default_role), 'connection', c.label));
    end if;
    tenant_id := c.tenant_id;
    select m.role into role from public.tenant_members m where m.tenant_id = c.tenant_id and m.user_id = v_uid;
    return next;
  end loop;
end $$;
revoke all on function public.claim_sso_membership() from public, anon;
grant execute on function public.claim_sso_membership() to authenticated;

-- Roster: also two-factor, SSO and invitation status, so owners can see who is ready
-- before requiring two-factor sign-in.
drop function public.tenant_roster(uuid);
create function public.tenant_roster(p_tenant uuid)
returns table (user_id uuid, email text, role public.member_role, created_at timestamptz,
               last_sign_in_at timestamptz, mfa_enabled boolean, is_sso boolean, invite_pending boolean)
language sql stable security definer set search_path = public, auth, pg_temp as $$
  select m.user_id, u.email::text, m.role, m.created_at, u.last_sign_in_at,
         exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
         coalesce(u.is_sso_user, false),
         u.invited_at is not null and u.last_sign_in_at is null
  from public.tenant_members m join auth.users u on u.id = m.user_id
  where m.tenant_id = p_tenant and app.has_role(p_tenant)
  order by m.created_at
$$;
revoke all on function public.tenant_roster(uuid) from public, anon;
grant execute on function public.tenant_roster(uuid) to authenticated;

-- With SSO, one address can have a password account and an SSO account. Adding by email
-- picks the password account (the one an invitation creates).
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
  select id into v_user from auth.users where lower(email) = lower(p_email)
  order by coalesce(is_sso_user, false), created_at limit 1;
  if v_user is null then
    raise exception 'no user with that email';
  end if;
  insert into public.tenant_members (tenant_id, user_id, role) values (p_tenant, v_user, p_role)
  on conflict (tenant_id, user_id) do update set role = excluded.role;
end $$;

-- Organisation list for Aegis platform admins (to set up SSO for a customer).
create or replace function public.platform_tenants()
returns table (tenant_id uuid, name text, slug text, is_demo boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name, t.slug, t.is_demo from public.tenants t where app.is_platform_admin() order by t.name
$$;
revoke all on function public.platform_tenants() from public, anon;
grant execute on function public.platform_tenants() to authenticated;
