-- 110: the organisation's own incident losses (ITSM / finance), the strongest evidence for Model A loss magnitude.
-- Written by the API (connector syncs, imports, manual entry through the API); members read; admins may delete a wrong entry.
create table public.loss_events (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  entity_id        uuid not null references public.entities(id) on delete cascade,
  asset_id         uuid references public.assets(id) on delete set null,
  asset_class      text not null references public.asset_classes(id),
  source_system    text not null,
  loss_ref         text not null,
  title            text,
  occurred_at      date not null,
  primary_amount   numeric(18,2) not null default 0 check (primary_amount >= 0),
  secondary_amount numeric(18,2) not null default 0 check (secondary_amount >= 0),
  currency         char(3) not null check (currency in ('USD','EUR')),
  is_demo          boolean not null default false,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (primary_amount + secondary_amount > 0),
  unique (tenant_id, source_system, loss_ref)
);
create index on public.loss_events (tenant_id, asset_class);

create trigger loss_events_entity_tenant before insert or update on public.loss_events
  for each row execute function app.check_entity_tenant();

alter table public.loss_events enable row level security;
revoke all on public.loss_events from anon, authenticated;
grant select, delete on public.loss_events to authenticated;
create policy loss_events_read on public.loss_events for select to authenticated using (app.has_role(tenant_id));
create policy loss_events_delete on public.loss_events for delete to authenticated using (app.has_role(tenant_id, 'admin'));

create trigger loss_events_audit after insert or update or delete on public.loss_events
  for each row execute function app.audit_row();
