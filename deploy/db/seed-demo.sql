-- Demo tenant for walkthroughs. Clearly flagged (tenants.is_demo, canonical_events.is_demo).
-- Fictional organisations and assets; no simulation results are seeded (the engine produces those).
-- Usage (psql variable): -v owner_email='you@example.org'
begin;

insert into public.tenants (name, slug, is_demo, base_currency)
values ('Demo Country Portfolio', 'demo-portfolio', true, 'EUR')
on conflict (slug) do nothing;

with t as (select id from public.tenants where slug = 'demo-portfolio'),
     u as (select id from auth.users where lower(email) = lower(:'owner_email'))
insert into public.tenant_members (tenant_id, user_id, role)
select t.id, u.id, 'owner' from t, u
on conflict (tenant_id, user_id) do nothing;

with t as (select id from public.tenants where slug = 'demo-portfolio')
insert into public.entities (tenant_id, name, country, sector)
select t.id, v.name, v.country, v.sector from t,
  (values ('Demo Ministry of Finance', 'ME', 'Government'),
          ('Demo National Health Insurance Fund', 'ME', 'Health'),
          ('Demo Tax Administration', 'AL', 'Government')) as v(name, country, sector)
on conflict (tenant_id, name) do nothing;

with t as (select id from public.tenants where slug = 'demo-portfolio'),
     e as (select id, name from public.entities where tenant_id = (select id from t))
insert into public.assets (tenant_id, entity_id, name, external_ref, asset_class, control_tags, criticality, value_estimate, confidence_flag, assignment_source)
select (select id from t), e.id, v.name, v.ref, v.cls, v.tags, v.crit, v.val, v.conf::public.confidence_flag, v.src
from e join (values
  ('Demo Ministry of Finance', 'e-Treasury portal',        'mof-001', 'EXT_WEB',        array['PATCH_MANAGED'],              'critical', 4200000, 'high',   'cmdb'),
  ('Demo Ministry of Finance', 'Budget planning database', 'mof-002', 'DATA_STORE',     array['SEGMENTED','PATCH_MANAGED'],  'critical', 3100000, 'high',   'cmdb'),
  ('Demo Ministry of Finance', 'Staff VPN gateway',        'mof-003', 'EXT_NET',        array['PATCH_MANAGED'],              'high',     650000,  'medium', 'vendor_tag'),
  ('Demo Ministry of Finance', 'Active Directory',         'mof-004', 'IDENTITY_INFRA', array['EDR_COVERED'],                'critical', 1800000, 'high',   'cmdb'),
  ('Demo Ministry of Finance', 'Finance workstations',     'mof-005', 'INT_ENDPOINT',   array['EDR_COVERED'],                'medium',   240000,  'medium', 'vendor_tag'),
  ('Demo National Health Insurance Fund', 'Claims system', 'nhif-001', 'INT_SERVER',    array['LEGACY_UNSUPPORTED'],         'critical', 2600000, 'medium', 'cmdb'),
  ('Demo National Health Insurance Fund', 'Member records', 'nhif-002','DATA_STORE',    array['COMPENSATING_CONTROL'],       'critical', 5200000, 'medium', 'cmdb'),
  ('Demo National Health Insurance Fund', 'Public e-services', 'nhif-003','EXT_WEB',    array[]::text[],                     'high',     900000,  'low',    'default'),
  ('Demo Tax Administration', 'e-Filing cloud workload',   'tax-001', 'CLOUD_WORKLOAD', array['EDR_COVERED','SEGMENTED'],    'high',     1400000, 'high',   'vendor_tag'),
  ('Demo Tax Administration', 'Branch office PCs',         'tax-002', 'INT_ENDPOINT',   array['UNMANAGED'],                  'low',      120000,  'low',    'default')
) as v(entity, name, ref, cls, tags, crit, val, conf, src) on v.entity = e.name
on conflict (entity_id, external_ref) do nothing;

-- A few demo events across the three adapter templates.
with t as (select id from public.tenants where slug = 'demo-portfolio')
insert into public.canonical_events (tenant_id, entity_id, asset_id, event_type, bucket_key, canonical_tier, payload, confidence_flag, source_system, source_ref, occurred_at, is_demo)
select (select id from t), a.entity_id, a.id, v.typ::public.event_type, a.asset_class || ':' || a.primary_control,
       v.tier::public.canonical_tier, jsonb_build_object('summary', v.summary), 'medium', v.src, v.sref,
       now() - (v.days || ' days')::interval, true
from public.assets a join (values
  ('mof-001',  'Vulnerability', 'Critical', 'Demo: CVSS 9.8 deserialisation flaw, exploit available', 'Vulnerability scanner (demo)', 'demo-v-1', 2),
  ('mof-003',  'Vulnerability', 'High',     'Demo: VPN appliance firmware CVE, patch pending',          'Vulnerability scanner (demo)', 'demo-v-2', 5),
  ('mof-004',  'TEF',           'High',     'Demo: password spraying against domain accounts',         'EDR/SIEM (demo)',              'demo-t-1', 1),
  ('mof-005',  'TEF',           'Critical', 'Demo: credential-theft phishing, 3 hosts',                'EDR/SIEM (demo)',              'demo-t-2', 7),
  ('nhif-001', 'Vulnerability', 'Critical', 'Demo: unsupported OS, no patch path',                     'Vulnerability scanner (demo)', 'demo-v-3', 12),
  ('nhif-003', 'TEF',           'Medium',   'Demo: web scanning activity',                             'EDR/SIEM (demo)',              'demo-t-3', 3),
  ('nhif-002', 'LossMagnitude', 'High',     'Demo: 14h claims outage, 220 staff-hours recovery',       'ITSM (demo)',                  'demo-l-1', 20),
  ('tax-002',  'TEF',           'Low',      'Demo: blocked commodity malware',                         'EDR/SIEM (demo)',              'demo-t-4', 9)
) as v(ref, typ, tier, summary, src, sref, days) on v.ref = a.external_ref
where a.tenant_id = (select id from t)
  and not exists (select 1 from public.canonical_events ce where ce.tenant_id = a.tenant_id and ce.source_ref = v.sref);

insert into public.scenarios (tenant_id, entity_id, name, description, buckets)
select e.tenant_id, e.id, 'Member records breach', 'Exfiltration of member records via the public e-services front end',
       array['EXT_WEB:UNMANAGED', 'DATA_STORE:COMPENSATING_CONTROL']
from public.entities e
where e.name = 'Demo National Health Insurance Fund'
  and e.tenant_id = (select id from public.tenants where slug = 'demo-portfolio')
  and not exists (select 1 from public.scenarios s where s.entity_id = e.id and s.name = 'Member records breach');

commit;
