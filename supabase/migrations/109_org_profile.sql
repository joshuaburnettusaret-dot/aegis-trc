-- 109: organisation profile used to match public breach-loss evidence (industry sector and size).
alter table public.tenants
  add column industry_naics text check (industry_naics ~ '^[0-9]{2,6}$'),
  add column employee_band text check (employee_band in
    ('1-10', '11-100', '101-1000', '1001-10000', '10001-25000', '25001-50000', '50001-100000', '100000+'));

comment on column public.tenants.industry_naics is 'NAICS code (sector or finer); matches public breach-loss evidence by industry.';
comment on column public.tenants.employee_band is 'Employee count band; matches public breach-loss evidence by organisation size.';

create or replace function public.set_organisation_profile(p_tenant uuid, p_industry text, p_band text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not app.has_role(p_tenant, 'admin') then raise exception 'insufficient privileges'; end if;
  update public.tenants set industry_naics = nullif(p_industry, ''), employee_band = nullif(p_band, '') where id = p_tenant;
end $$;
revoke all on function public.set_organisation_profile(uuid, text, text) from public, anon;
grant execute on function public.set_organisation_profile(uuid, text, text) to authenticated;

create or replace function app.audit_tenant_row()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
  values (new.id, auth.uid(), 'update', 'tenants', new.id::text,
          jsonb_build_object('name', new.name, 'base_currency', new.base_currency, 'rollout_status', new.rollout_status,
                             'previous_currency', old.base_currency, 'industry_naics', new.industry_naics,
                             'employee_band', new.employee_band));
  return new;
end $$;
