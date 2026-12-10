-- 105: one asset per real host across connectors.
-- Each tool identifies a host its own way (Defender device id, CrowdStrike aid, host name ...). When a tool reports a host
-- the platform has not seen under that reference, ingestion matches it to an existing asset of the same entity by short
-- host name (unique match only) and records the reference here, so findings from every tool land on one asset.

alter table public.assets
  add column if not exists host_key text generated always as (lower(split_part(btrim(name), '.', 1))) stored;
create index if not exists assets_entity_host_key on public.assets (entity_id, host_key);

create table public.asset_aliases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  entity_id uuid not null references public.entities(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  external_ref text not null,
  source_system text not null,
  matched_on text not null default 'host_name' check (matched_on in ('host_name', 'manual')),
  created_at timestamptz not null default now(),
  unique (entity_id, external_ref)
);
create index asset_aliases_asset on public.asset_aliases (asset_id);

alter table public.asset_aliases enable row level security;
revoke all on public.asset_aliases from anon, authenticated;
grant select, delete on public.asset_aliases to authenticated;
create policy asset_aliases_read on public.asset_aliases for select to authenticated using (app.has_role(tenant_id));
-- An admin can undo a wrong match; the next sync then creates a separate asset for that reference.
create policy asset_aliases_delete on public.asset_aliases for delete to authenticated using (app.has_role(tenant_id, 'admin'));
create trigger asset_aliases_audit after insert or update or delete on public.asset_aliases for each row execute function app.audit_row();
