-- 106: host_key keeps IP addresses whole (105 cut "10.0.0.5" to "10"), so SIEM offenses keyed by IP match the right asset.
drop index if exists public.assets_entity_host_key;
alter table public.assets drop column if exists host_key;
alter table public.assets add column host_key text generated always as (
  case when btrim(name) ~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' then btrim(name)
       else lower(split_part(btrim(name), '.', 1)) end) stored;
create index assets_entity_host_key on public.assets (entity_id, host_key);
