-- 107: governance of Model A parameters (four-eyes approval).
-- An owner or admin proposes a new tenant parameter set through the API (which validates it against the engine schema).
-- A different owner of the tenant, or an Aegis platform admin, approves or rejects it. Approval supersedes the tenant's
-- previous set; the platform working default (tenant_id null) changes only with a software release.
-- Rows are never deleted, so every risk run's params_version stays traceable.

-- The platform default was re-inserted at every API start: NULL tenant ids never conflicted. Keep the first copy of each
-- version (risk runs cite the version string, not the row) and make NULLs conflict from now on.
delete from public.model_parameters p using public.model_parameters q
 where p.tenant_id is null and q.tenant_id is null and p.version = q.version
   and (q.created_at, q.id::text) < (p.created_at, p.id::text);
alter table public.model_parameters drop constraint if exists model_parameters_tenant_id_version_key;
alter table public.model_parameters add constraint model_parameters_tenant_id_version_key unique nulls not distinct (tenant_id, version);

alter table public.model_parameters drop constraint if exists model_parameters_status_check;
alter table public.model_parameters add constraint model_parameters_status_check
  check (status in ('working_default', 'proposed', 'approved', 'rejected', 'cancelled', 'superseded'));
alter table public.model_parameters
  add column if not exists decided_by uuid references auth.users(id),
  add column if not exists decided_at timestamptz,
  add column if not exists decision_note text,
  add column if not exists based_on text;

-- Tenant sets are proposals first: a tenant row may only be inserted as 'proposed', with a reason.
alter table public.model_parameters drop constraint if exists model_parameters_tenant_proposed;
alter table public.model_parameters add constraint model_parameters_tenant_proposed
  check (tenant_id is null or status <> 'working_default');
create unique index if not exists model_parameters_one_proposed on public.model_parameters (tenant_id) where status = 'proposed';
create unique index if not exists model_parameters_one_approved on public.model_parameters (tenant_id) where status = 'approved';

create or replace function public.decide_model_parameters(p_id uuid, p_approve boolean, p_note text default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.model_parameters;
begin
  select * into r from public.model_parameters where id = p_id for update;
  if r.id is null or r.tenant_id is null or r.status <> 'proposed' then raise exception 'no pending parameter proposal'; end if;
  if not (app.has_role(r.tenant_id, 'owner') or app.is_platform_admin()) then
    raise exception 'only another owner or the Aegis team can decide parameter changes';
  end if;
  if r.created_by = auth.uid() then raise exception 'a proposal must be decided by someone other than its author'; end if;
  if p_note is not null and length(p_note) > 2000 then raise exception 'note is too long'; end if;
  if p_approve then
    update public.model_parameters set status = 'superseded'
     where tenant_id = r.tenant_id and status = 'approved';
  end if;
  update public.model_parameters
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = p_note,
         approved_by = case when p_approve then auth.uid() end,
         approved_at = case when p_approve then now() end
   where id = p_id;
  return r.tenant_id::text;
end $$;

create or replace function public.cancel_model_parameters(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.model_parameters
     set status = 'cancelled', decided_by = auth.uid(), decided_at = now()
   where id = p_id and status = 'proposed' and created_by = auth.uid();
  if not found then raise exception 'no pending proposal of yours'; end if;
end $$;

-- Pending proposals across tenants, for platform admins.
create or replace function public.pending_parameter_proposals()
returns table (id uuid, tenant_id uuid, tenant_name text, version text, based_on text, notes text,
               proposed_by_email text, created_at timestamptz, base_currency char(3))
language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.tenant_id, t.name, p.version, p.based_on, p.notes, u.email::text, p.created_at, t.base_currency
  from public.model_parameters p
  join public.tenants t on t.id = p.tenant_id
  left join auth.users u on u.id = p.created_by
  where p.status = 'proposed' and app.is_platform_admin()
  order by p.created_at;
$$;

-- Platform admins also read the proposals they are asked to decide (and the set each one would replace).
drop policy if exists params_read on public.model_parameters;
create policy params_read on public.model_parameters for select to authenticated
  using (tenant_id is null or app.has_role(tenant_id) or app.is_platform_admin());

-- Record who decided in the audit trail.
create or replace function app.audit_params()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.tenant_id is not null then
    insert into public.audit_events (tenant_id, actor_id, action, target_type, target_id, details)
    values (new.tenant_id, auth.uid(),
            case when tg_op = 'INSERT' then 'model_parameters_proposed' else 'model_parameters_' || new.status end,
            'model_parameters', new.id::text,
            jsonb_build_object('version', new.version, 'status', new.status, 'based_on', new.based_on)
              || case when new.decision_note is not null then jsonb_build_object('note', new.decision_note) else '{}'::jsonb end);
  end if;
  return new;
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.decide_model_parameters(uuid, boolean, text)', 'public.cancel_model_parameters(uuid)',
    'public.pending_parameter_proposals()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
