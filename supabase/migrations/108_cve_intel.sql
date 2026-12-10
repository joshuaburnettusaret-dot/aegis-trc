-- 108: public exploitation evidence per CVE (shared reference data, not tenant data).
-- Filled by the API service from CISA KEV (CC0) and FIRST EPSS; read by Model A when risk is computed.
create table public.cve_intel (
  cve              text primary key check (cve ~ '^CVE-[0-9]{4}-[0-9]{4,}$'),
  kev              boolean not null default false,
  kev_date_added   date,
  kev_ransomware   boolean not null default false,
  epss             numeric(10,9) check (epss between 0 and 1),
  epss_percentile  numeric(10,9) check (epss_percentile between 0 and 1),
  epss_date        date,
  kev_seen_at      timestamptz,
  updated_at       timestamptz not null default now()
);
create index cve_intel_kev on public.cve_intel (cve) where kev;

-- Which catalogue versions were loaded, for provenance in risk runs.
create table public.reference_data_loads (
  id         bigint generated always as identity primary key,
  source     text not null check (source in ('cisa_kev', 'first_epss')),
  version    text,
  rows       int not null,
  loaded_at  timestamptz not null default now()
);
create index on public.reference_data_loads (source, loaded_at desc);

alter table public.cve_intel enable row level security;
alter table public.reference_data_loads enable row level security;
revoke all on public.cve_intel, public.reference_data_loads from anon, authenticated;
grant select on public.cve_intel, public.reference_data_loads to authenticated;
create policy cve_intel_read on public.cve_intel for select to authenticated using (true);
create policy reference_loads_read on public.reference_data_loads for select to authenticated using (true);
