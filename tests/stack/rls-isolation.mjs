// Tenant-isolation checks against a running stack (deploy/docker-compose.yml).
// Usage: SITE_URL=http://localhost:8080 ANON_KEY=... SERVICE_ROLE_KEY=... node tests/stack/rls-isolation.mjs
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { enrolTotp } from './totp.mjs';
import { makeIdp } from './saml-idp.mjs';

const url = process.env.SITE_URL ?? 'http://localhost:8080';
const anonKey = process.env.ANON_KEY;
const serviceKey = process.env.SERVICE_ROLE_KEY;
if (!anonKey || !serviceKey) {
  console.error('ANON_KEY and SERVICE_ROLE_KEY are required');
  process.exit(2);
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
// The gateway refuses the auth admin API; the test reaches GoTrue directly (published on localhost for tests only).
const authAdminUrl = (process.env.AUTH_ADMIN_URL ?? 'http://127.0.0.1:9999').replace(/\/+$/, '');
const adminFetch = (input, init) => {
  const u = typeof input === 'string' ? input : input.url;
  const direct = u.startsWith(`${url}/auth/v1/admin/`) ? `${authAdminUrl}${u.slice(`${url}/auth/v1`.length)}` : u;
  return fetch(direct, init);
};
const admin = createClient(url, serviceKey, { ...opts, global: { fetch: adminFetch } });
const run = randomUUID().slice(0, 8);
let failures = 0;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failures++;
}

async function makeUser(label, appMetadata) {
  const email = `${label}-${run}@example.test`;
  const password = `pw-${randomUUID()}`;
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: appMetadata });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  const client = createClient(url, anonKey, opts);
  const { error: signErr } = await client.auth.signInWithPassword({ email, password });
  if (signErr) throw new Error(`signIn ${label}: ${signErr.message}`);
  // Platform admin rights need a two-factor session.
  if (appMetadata?.platform_admin) await enrolTotp(client);
  const { data: sess } = await client.auth.getSession();
  return { email, client, token: sess.session.access_token };
}

async function api(path, token, body) {
  const res = await fetch(`${url}/api${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
}

const alice = await makeUser('alice');
const bob = await makeUser('bob');
const vera = await makeUser('vera'); // viewer in Alice's tenant
const anon = createClient(url, anonKey, opts);

// Tenants
const { data: tA, error: tAerr } = await alice.client.rpc('create_tenant', { p_name: `A ${run}`, p_slug: `a-${run}` });
check('alice creates tenant', !tAerr && !!tA, tAerr?.message);
const { data: tB, error: tBerr } = await bob.client.rpc('create_tenant', { p_name: `B ${run}`, p_slug: `b-${run}` });
check('bob creates tenant', !tBerr && !!tB, tBerr?.message);

const { error: addErr } = await alice.client.rpc('add_member_by_email', { p_tenant: tA, p_email: vera.email, p_role: 'viewer' });
check('alice adds vera as viewer', !addErr, addErr?.message);

// Alice writes data
const { data: ent, error: entErr } = await alice.client.from('entities')
  .insert({ tenant_id: tA, name: 'Ministry of Finance', country: 'ME' }).select().single();
check('alice inserts entity', !entErr, entErr?.message);

const { data: asset, error: assetErr } = await alice.client.from('assets')
  .insert({ tenant_id: tA, entity_id: ent?.id, name: 'Portal', asset_class: 'EXT_WEB', control_tags: ['EDR_COVERED', 'LEGACY_UNSUPPORTED'] })
  .select().single();
check('alice inserts asset', !assetErr, assetErr?.message);
check('primary control is weakest tag', asset?.primary_control === 'LEGACY_UNSUPPORTED', asset?.primary_control);

const { data: scen, error: scenErr } = await alice.client.from('scenarios')
  .insert({ tenant_id: tA, entity_id: ent?.id, name: 'Data breach', buckets: ['EXT_WEB:LEGACY_UNSUPPORTED'] }).select().single();
check('alice inserts scenario', !scenErr, scenErr?.message);

const { data: ev, error: evErr } = await alice.client.from('canonical_events').insert({
  tenant_id: tA, entity_id: ent?.id, event_type: 'TEF', bucket_key: 'EXT_WEB:LEGACY_UNSUPPORTED',
  canonical_tier: 'High', source_system: 'test', occurred_at: new Date().toISOString(),
}).select().single();
check('alice inserts canonical event', !evErr, evErr?.message);

// Isolation
for (const table of ['entities', 'assets', 'scenarios', 'canonical_events', 'tenant_members']) {
  const { data } = await bob.client.from(table).select('*').eq('tenant_id', tA);
  check(`bob cannot read alice's ${table}`, (data ?? []).length === 0, `${data?.length} rows`);
}
const { data: bobTenants } = await bob.client.from('tenants').select('id');
check('bob sees only his tenant', (bobTenants ?? []).length === 1 && bobTenants[0].id === tB);

const { error: crossErr } = await bob.client.from('entities').insert({ tenant_id: tA, name: 'intrusion' });
check('bob cannot insert into alice tenant', !!crossErr);

const { data: crossAsset } = await bob.client.from('entities').insert({ tenant_id: tB, name: 'B entity' }).select().single();
const { error: mixErr } = await bob.client.from('assets')
  .insert({ tenant_id: tB, entity_id: ent?.id, name: 'x', asset_class: 'INT_SERVER' });
check('bob cannot attach asset to alice entity', !!mixErr, crossAsset ? '' : 'no B entity');

// Roles
const { data: veraRead } = await vera.client.from('assets').select('id').eq('tenant_id', tA);
check('viewer can read', (veraRead ?? []).length === 1);
const { error: veraWrite } = await vera.client.from('entities').insert({ tenant_id: tA, name: 'viewer write' });
check('viewer cannot write', !!veraWrite);
const { error: escalate } = await vera.client.from('tenant_members')
  .update({ role: 'owner' }).eq('tenant_id', tA).eq('user_id', (await vera.client.auth.getUser()).data.user.id);
const { data: veraRole } = await vera.client.rpc('my_tenants');
check('viewer cannot self-escalate', veraRole?.[0]?.role === 'viewer', escalate?.message);
const { error: bobAdd } = await bob.client.rpc('add_member_by_email', { p_tenant: tA, p_email: bob.email, p_role: 'owner' });
check('outsider cannot add self to tenant', !!bobAdd);

// Insert-only and audit
const { error: updEv } = await alice.client.from('canonical_events').update({ source_system: 'changed' }).eq('id', ev?.id);
const { data: evAfter } = await alice.client.from('canonical_events').select('source_system').eq('id', ev?.id).single();
check('canonical events are immutable', evAfter?.source_system === 'test', updEv?.message);
const { data: audit } = await alice.client.from('audit_events').select('action,target_type').eq('tenant_id', tA);
check('audit trail records changes', (audit ?? []).some((a) => a.target_type === 'assets'), `${audit?.length} rows`);
const { error: auditWrite } = await alice.client.from('audit_events').insert({ tenant_id: tA, action: 'forged' });
check('users cannot write audit rows', !!auditWrite);

// Simulations: only the engine (service role) stores runs, through the API
const { data: ana } = { data: await makeUser('ana') }; // analyst in Alice's tenant
await alice.client.rpc('add_member_by_email', { p_tenant: tA, p_email: ana.email, p_role: 'analyst' });
const fairInputs = {
  currency: 'USD', years: 1,
  buckets: [{ bucket: 'EXT_WEB:LEGACY_UNSUPPORTED', tefMean: 2, tefStrength: 2, vulnMean: 0.3, vulnStrength: 10,
    primaryLoss: { low: 20000, high: 500000 } }],
};
const { error: fairErr } = await ana.client.from('scenarios').update({ fair_inputs: fairInputs }).eq('id', scen?.id);
check('analyst edits scenario inputs', !fairErr, fairErr?.message);
const { error: directRun } = await ana.client.from('simulation_runs').insert({
  tenant_id: tA, scenario_id: scen?.id, engine_version: 'forged', iterations: 1000, currency: 'USD',
  inputs_snapshot: {}, p10: 0, p50: 0, p90: 0, tier_source: 'analyst_prior',
});
check('users cannot write simulation runs directly', !!directRun);
const health = await api('/health');
check('api health', health.status === 200, String(health.status));
const noAuth = await api('/v1/simulations', null, { scenario_id: scen?.id, iterations: 2000 });
check('api requires sign-in', noAuth.status === 401, String(noAuth.status));
const runRes = await api('/v1/simulations', ana.token, { scenario_id: scen?.id, iterations: 5000, seed: 7 });
check('analyst runs simulation via api', runRes.status === 201 && runRes.json?.engine_version?.startsWith('fair-mc-'),
  `${runRes.status} ${JSON.stringify(runRes.json)?.slice(0, 200)}`);
check('run records provenance', runRes.json?.seed === 7 && runRes.json?.fx_source && runRes.json?.tier_source === 'analyst_prior'
  && Number(runRes.json?.p90) >= Number(runRes.json?.p50));
const veraRun = await api('/v1/simulations', vera.token, { scenario_id: scen?.id, iterations: 2000 });
check('viewer cannot run simulations', veraRun.status === 403, String(veraRun.status));
const bobRun = await api('/v1/simulations', bob.token, { scenario_id: scen?.id, iterations: 2000 });
check('outsider cannot run on another tenant', bobRun.status === 404, String(bobRun.status));
const { data: veraRuns } = await vera.client.from('simulation_runs').select('id').eq('tenant_id', tA);
check('viewer can read runs', (veraRuns ?? []).length === 1);
const { data: bobRuns } = await bob.client.from('simulation_runs').select('id').eq('tenant_id', tA);
check("bob cannot read alice's runs", (bobRuns ?? []).length === 0);

// Reporting currency: free during onboarding, approval required after rollout
const olga = await makeUser('olga'); // second owner in Alice's tenant
await alice.client.rpc('add_member_by_email', { p_tenant: tA, p_email: olga.email, p_role: 'owner' });
const pat = await makeUser('pat', { platform_admin: true });
const tenantRow = async () => (await alice.client.from('tenants').select('base_currency,rollout_status').eq('id', tA).single()).data;
const { error: anaCur } = await ana.client.rpc('set_reporting_currency', { p_tenant: tA, p_currency: 'EUR' });
check('analyst cannot set currency', !!anaCur);
const { error: setCur } = await alice.client.rpc('set_reporting_currency', { p_tenant: tA, p_currency: 'EUR' });
check('owner sets currency during onboarding', !setCur && (await tenantRow())?.base_currency === 'EUR', setCur?.message);
const { error: directCur } = await alice.client.from('tenants').update({ base_currency: 'USD' }).eq('id', tA);
check('currency cannot be changed by direct update', !!directCur || (await tenantRow())?.base_currency === 'EUR');
const { error: doneErr } = await alice.client.rpc('complete_rollout', { p_tenant: tA });
check('owner completes rollout', !doneErr && (await tenantRow())?.rollout_status === 'active', doneErr?.message);
const { error: lockedCur } = await alice.client.rpc('set_reporting_currency', { p_tenant: tA, p_currency: 'USD' });
check('currency locked after rollout', !!lockedCur);
const { data: req1, error: req1Err } = await alice.client.rpc('request_currency_change',
  { p_tenant: tA, p_currency: 'USD', p_reason: 'Donor reporting moved to USD' });
check('owner requests currency change', !req1Err && !!req1, req1Err?.message);
const { error: selfApprove } = await alice.client.rpc('decide_currency_change', { p_request: req1, p_approve: true });
check('requester cannot approve own request', !!selfApprove);
const { error: anaApprove } = await ana.client.rpc('decide_currency_change', { p_request: req1, p_approve: true });
check('analyst cannot approve', !!anaApprove);
const { error: bobApprove } = await bob.client.rpc('decide_currency_change', { p_request: req1, p_approve: true });
check('outsider cannot approve', !!bobApprove);
const { error: olgaApprove } = await olga.client.rpc('decide_currency_change', { p_request: req1, p_approve: true, p_note: 'ok' });
check('second owner approves', !olgaApprove && (await tenantRow())?.base_currency === 'USD', olgaApprove?.message);
const { data: req2 } = await alice.client.rpc('request_currency_change',
  { p_tenant: tA, p_currency: 'EUR', p_reason: 'Back to EUR for EU programme' });
const { data: patPending } = await pat.client.rpc('pending_currency_requests');
check('platform admin sees pending requests', (patPending ?? []).some((r) => r.id === req2));
const { data: bobPending, error: bobPendErr } = await bob.client.rpc('pending_currency_requests');
check('non-admin cannot list all pending requests', !!bobPendErr || (bobPending ?? []).length === 0);
const { error: patApprove } = await pat.client.rpc('decide_currency_change', { p_request: req2, p_approve: true, p_note: 'agreed with customer' });
check('platform admin approves', !patApprove && (await tenantRow())?.base_currency === 'EUR', patApprove?.message);
const { data: curAudit } = await alice.client.from('audit_events').select('action,target_type').eq('tenant_id', tA);
check('currency decisions audited', (curAudit ?? []).filter((a) => a.target_type === 'currency_change_requests').length >= 4,
  JSON.stringify(curAudit?.map((a) => `${a.target_type}:${a.action}`)));

// Costing: cost lines with quote ranges, insert-only actuals, engine-only estimate runs
const { data: line1, error: line1Err } = await ana.client.from('cost_lines').insert({
  tenant_id: tA, component: 'labor', name: 'Security engineer', unit: 'hour', currency: 'EUR',
  quote_low: 40, quote_high: 90, quote_source: 'Two local vendor quotes, Nov 2026',
}).select().single();
check('analyst adds cost line', !line1Err && !!line1, line1Err?.message);
const { error: badLine } = await ana.client.from('cost_lines').insert({
  tenant_id: tA, component: 'labor', name: 'Inverted', unit: 'hour', currency: 'EUR', quote_low: 90, quote_high: 40, quote_source: 'x quote',
});
check('inverted quote range rejected', !!badLine);
const { error: veraLine } = await vera.client.from('cost_lines').insert({
  tenant_id: tA, component: 'hardware', name: 'Firewall', unit: 'device', currency: 'EUR', quote_low: 1, quote_high: 2, quote_source: 'list price',
});
check('viewer cannot add cost lines', !!veraLine);
const { data: act, error: actErr } = await ana.client.from('cost_actuals').insert({
  tenant_id: tA, cost_line_id: line1?.id, unit_cost: 62, quantity: 120, currency: 'EUR', incurred_on: '2026-11-30',
  document_type: 'invoice', source_ref: 'INV-2026-114',
}).select().single();
check('analyst records cost actual', !actErr, actErr?.message);
await ana.client.from('cost_actuals').update({ unit_cost: 1 }).eq('id', act?.id);
const { data: actAfter } = await ana.client.from('cost_actuals').select('unit_cost').eq('id', act?.id).single();
check('cost actuals are immutable', Number(actAfter?.unit_cost) === 62);
const { data: bobLines } = await bob.client.from('cost_lines').select('id').eq('tenant_id', tA);
check("bob cannot read alice's cost lines", (bobLines ?? []).length === 0);
const { data: est, error: estErr } = await ana.client.from('cost_estimates').insert({
  tenant_id: tA, entity_id: ent?.id, name: 'Portal hardening',
  items: [{ cost_line_id: line1?.id, quantity_low: 200, quantity_high: 400 }],
}).select().single();
check('analyst creates estimate', !estErr, estErr?.message);
const { error: directCost } = await ana.client.from('cost_estimate_runs').insert({
  tenant_id: tA, estimate_id: est?.id, engine_version: 'forged', iterations: 1, inputs_snapshot: {}, currency: 'EUR',
  p10: 0, p50: 0, p90: 0, basis: 'forged',
});
check('users cannot write cost runs directly', !!directCost);
const costRun = await api('/v1/cost-runs', ana.token, { estimate_id: est?.id, iterations: 5000, seed: 9 });
check('analyst runs cost estimate via api', costRun.status === 201 && costRun.json?.engine_version?.startsWith('cost-mc-'),
  `${costRun.status} ${JSON.stringify(costRun.json)?.slice(0, 200)}`);
check('cost run records basis and evidence', costRun.json?.basis === 'vendor_quote'
  && costRun.json?.results?.evidence?.[0]?.actuals === 1 && Number(costRun.json?.p90) >= Number(costRun.json?.p10));
// Model B: from 3 actuals the line's unit-cost range is calibrated from them
for (const [i, v] of [[1, 95], [2, 98]]) {
  await ana.client.from('cost_actuals').insert({ tenant_id: tA, cost_line_id: line1?.id, unit_cost: v, quantity: 10, currency: 'EUR',
    incurred_on: '2026-12-0' + i, document_type: 'invoice', source_ref: `INV-MB-${i}` });
}
const calRun = await api('/v1/cost-runs', ana.token, { estimate_id: est?.id, iterations: 5000, seed: 9 });
check('three actuals calibrate the cost line (Model B)', calRun.json?.basis === 'calibrated' && calRun.json?.results?.evidence?.[0]?.actuals === 3
  && !!calRun.json?.results?.evidence?.[0]?.posterior && Number(calRun.json?.p50) !== Number(costRun.json?.p50),
  `${calRun.json?.basis} ${JSON.stringify(calRun.json?.results?.evidence)?.slice(0, 200)}`);
const veraCost = await api('/v1/cost-runs', vera.token, { estimate_id: est?.id, iterations: 2000 });
check('viewer cannot run cost estimates', veraCost.status === 403, String(veraCost.status));
const bobCost = await api('/v1/cost-runs', bob.token, { estimate_id: est?.id, iterations: 2000 });
check('outsider cannot run cost estimates', bobCost.status === 404, String(bobCost.status));

// Telemetry -> automatic business risk
// Test fixture rate dated 2000-01-01 so any real ECB rate (newer) always wins; needed where the ECB is unreachable.
await admin.from('fx_rates').upsert({ rate_date: '2000-01-01', base: 'EUR', quote: 'USD', rate: 1.1, source: 'stack-test fixture (not a real rate)' },
  { onConflict: 'rate_date,base,quote' });
const now = new Date().toISOString();
const vulnBatch = { kind: 'vulnerability', entity_id: ent?.id, source_system: 'Stack scanner', records: [
  { finding_id: 'S-1', asset_ref: 'srv-legacy-1', asset_name: 'Legacy server', cve: 'CVE-2024-6387', cvss: 8.1, exploit_available: true, observed_at: now },
  { finding_id: 'S-2', asset_ref: 'srv-legacy-1', native_severity: 'Medium', observed_at: now },
] };
const ing1 = await api('/v1/ingest', ana.token, vulnBatch);
check('analyst imports scanner findings', ing1.status === 201 && ing1.json?.events === 2 && ing1.json?.assets_created === 1,
  `${ing1.status} ${JSON.stringify(ing1.json)?.slice(0, 200)}`);
check('import recalculates risk', !!ing1.json?.risk && Number(ing1.json.risk.mean) > 0);
const ing2 = await api('/v1/ingest', ana.token, vulnBatch);
check('re-import is idempotent', ing2.json?.events === 0 && ing2.json?.duplicates === 2, JSON.stringify(ing2.json)?.slice(0, 200));
const det = await api('/v1/ingest', ana.token, { kind: 'detection', entity_id: ent?.id, source_system: 'Stack EDR', records: [
  { alert_id: 'D-1', asset_ref: 'srv-legacy-1', threat_signature: 'sig-a', native_severity: 'High', detected_at: now },
  { alert_id: 'D-2', asset_ref: 'srv-legacy-1', threat_signature: 'sig-a', native_severity: 'Critical', detected_at: now },
  { alert_id: 'D-3', asset_ref: 'srv-legacy-1', threat_signature: 'sig-b', native_severity: 'Low', detected_at: now },
] });
check('detections dedup and route low severity to monitoring', det.json?.events === 2 && det.json?.duplicates === 1 && det.json?.monitoring_only === 1,
  JSON.stringify(det.json)?.slice(0, 200));
const crossTool = await api('/v1/ingest', ana.token, { kind: 'vulnerability', entity_id: ent?.id, source_system: 'Stack EDR 2', records: [
  { finding_id: 'X-1', asset_ref: 'edr-device-42', asset_name: 'Legacy server.corp.local', cve: 'CVE-2021-44228', cvss: 10, exploit_available: true, observed_at: now },
] });
check('same host from a second tool lands on the existing asset', crossTool.json?.assets_created === 0 && crossTool.json?.events === 1, JSON.stringify(crossTool.json)?.slice(0, 200));
const { data: alias } = await vera.client.from('asset_aliases').select('external_ref,matched_on').eq('tenant_id', tA);
check('cross-tool match recorded and visible to members', (alias ?? []).some((x) => x.external_ref === 'edr-device-42' && x.matched_on === 'host_name'));
const { data: bobAlias } = await bob.client.from('asset_aliases').select('id').eq('tenant_id', tA);
check("bob cannot read alice's asset aliases", (bobAlias ?? []).length === 0);
const { error: aliasWrite } = await ana.client.from('asset_aliases').insert({ tenant_id: tA, entity_id: ent?.id, asset_id: asset?.id, external_ref: 'x', source_system: 'x' });
check('users cannot create aliases directly', !!aliasWrite);
const inv = { kind: 'inventory', entity_id: ent?.id, source_system: 'Stack CMDB', records: [{ asset_ref: 'srv-legacy-1', criticality: 'critical' }] };
const inv1 = await api('/v1/ingest', ana.token, inv);
check('CMDB inventory sets business criticality', inv1.status === 201 && inv1.json?.assets_updated === 1, JSON.stringify(inv1.json)?.slice(0, 200));
const inv2 = await api('/v1/ingest', ana.token, inv);
check('unchanged CMDB inventory updates nothing', inv2.json?.assets_updated === 0, JSON.stringify(inv2.json)?.slice(0, 200));
const { data: fnd } = await vera.client.from('findings').select('cve,canonical_tier,control_outcome').eq('tenant_id', tA);
check('findings mapped by crosswalk', (fnd ?? []).some((f) => f.cve === 'CVE-2024-6387' && f.canonical_tier === 'High' && f.control_outcome === 'failed'));
const { data: bobFnd } = await bob.client.from('findings').select('id').eq('tenant_id', tA);
check("bob cannot read alice's findings", (bobFnd ?? []).length === 0);
const veraIng = await api('/v1/ingest', vera.token, vulnBatch);
check('viewer cannot import telemetry', veraIng.status === 403, String(veraIng.status));
const bobIng = await api('/v1/ingest', bob.token, vulnBatch);
check('outsider cannot import into another tenant', bobIng.status === 404, String(bobIng.status));
const rr = await api('/v1/risk-runs', ana.token, { tenant_id: tA });
check('analyst recalculates risk register', rr.status === 201 && rr.json?.results?.assets?.some((x) => x.reductionIfRemediated > 0),
  `${rr.status} ${JSON.stringify(rr.json)?.slice(0, 160)}`);
// Public exploitation evidence (CISA KEV / FIRST EPSS) is shared reference data written only by the engine
const testCve = `CVE-2099-${10000 + Math.floor(Math.random() * 89999)}`;
const { error: intelWrite } = await alice.client.from('cve_intel').insert({ cve: testCve, kev: true });
check('users cannot write exploit intel', !!intelWrite);
await api('/v1/ingest', ana.token, { kind: 'vulnerability', entity_id: ent?.id, source_system: 'Stack scanner 2', records: [
  { finding_id: 'K-1', asset_ref: 'srv-kev-1', cve: testCve, cvss: 7.5, exploit_available: false, observed_at: now }] });
const rrNoIntel = await api('/v1/risk-runs', ana.token, { tenant_id: tA });
const heldBefore = rrNoIntel.json?.results?.findings?.find((f) => f.cve === testCve);
check('finding without exploit evidence is held', heldBefore?.control_outcome === 'held', JSON.stringify(heldBefore));
const { error: intelSeed } = await admin.from('cve_intel').insert({ cve: testCve, kev: true, kev_ransomware: true, epss: 0.42, epss_percentile: 0.99 });
const { data: intelRead } = await vera.client.from('cve_intel').select('cve,kev').eq('cve', testCve);
check('members read exploit intel', !intelSeed && intelRead?.[0]?.kev === true, intelSeed?.message);
const rrIntel = await api('/v1/risk-runs', ana.token, { tenant_id: tA });
const kevFinding = rrIntel.json?.results?.findings?.find((f) => f.cve === testCve);
check('KEV listing makes the finding an exploitable control failure', kevFinding?.control_outcome === 'failed' && kevFinding?.exploit_basis === 'kev'
  && kevFinding?.kev_ransomware === true && kevFinding?.epss === 0.42 && rrIntel.json?.results?.exploitIntel?.kevFindings >= 1,
  JSON.stringify(kevFinding));
const failedIn = (r) => (r.json?.results?.buckets ?? []).reduce((n, b) => n + b.vuln.failed, 0);
check('exploit evidence feeds the vulnerability posterior', failedIn(rrIntel) === failedIn(rrNoIntel) + 1, `${failedIn(rrNoIntel)} -> ${failedIn(rrIntel)}`);
await admin.from('cve_intel').delete().eq('cve', testCve);

// Organisation profile (industry, size) steers public breach-loss evidence (VCDB, CC BY-SA 4.0)
const { error: veraProfile } = await vera.client.rpc('set_organisation_profile', { p_tenant: tA, p_industry: '52', p_band: '101-1000' });
check('viewer cannot set organisation profile', !!veraProfile);
const { error: badProfile } = await alice.client.rpc('set_organisation_profile', { p_tenant: tA, p_industry: 'bank', p_band: '101-1000' });
check('invalid industry code rejected', !!badProfile);
const { error: setProfile } = await alice.client.rpc('set_organisation_profile', { p_tenant: tA, p_industry: '52', p_band: '101-1000' });
check('admin sets organisation profile', !setProfile, setProfile?.message);
const rrExt = await api('/v1/risk-runs', ana.token, { tenant_id: tA });
const extInfo = rrExt.json?.results?.externalLoss;
check('public breach evidence used with attribution', extInfo?.used === true && extInfo?.bucketsUsing >= 1 && extInfo?.license === 'CC BY-SA 4.0'
  && extInfo?.profile?.industry === '52' && extInfo?.profile?.size === 'small', JSON.stringify(extInfo)?.slice(0, 240));
const extBucket = rrExt.json?.results?.buckets?.find((b) => b.loss.external);
check('bucket records public evidence and value-based range', !!extBucket?.loss.external.valueBased && extBucket.loss.external.primary?.n >= 5,
  JSON.stringify(extBucket?.loss)?.slice(0, 240));
const { data: profAudit } = await alice.client.from('audit_events').select('details').eq('tenant_id', tA).eq('target_type', 'tenants');
check('profile change audited', (profAudit ?? []).some((a) => a.details?.industry_naics === '52'));

// The organisation's own incident losses (ITSM / finance) update loss sizes
const lossBatch = { kind: 'loss', entity_id: ent?.id, source_system: 'Stack ITSM', records: [
  { loss_id: 'L-1', title: 'Ransomware on legacy server', occurred_at: now, asset_ref: 'srv-legacy-1', primary_amount: 250000, secondary_amount: 40000, currency: 'EUR' },
  { loss_id: 'L-2', title: 'Web defacement', occurred_at: now, asset_class: 'EXT_WEB', primary_amount: 12000, currency: 'EUR' }] };
const veraLoss = await api('/v1/ingest', vera.token, lossBatch);
check('viewer cannot record losses', veraLoss.status === 403, String(veraLoss.status));
const bobLoss = await api('/v1/ingest', bob.token, lossBatch);
check('outsider cannot record losses in another tenant', bobLoss.status === 404, String(bobLoss.status));
const { error: directLoss } = await alice.client.from('loss_events').insert({ tenant_id: tA, entity_id: ent?.id, asset_class: 'EXT_WEB',
  source_system: 'x', loss_ref: 'x', occurred_at: '2026-01-01', primary_amount: 1, currency: 'EUR' });
check('users cannot write losses directly', !!directLoss);
const loss1 = await api('/v1/ingest', ana.token, lossBatch);
check('analyst records incident losses', loss1.status === 201 && loss1.json?.losses === 2 && loss1.json?.unmatched_assets === 0, JSON.stringify(loss1.json)?.slice(0, 200));
const { data: lossRows } = await vera.client.from('loss_events').select('loss_ref,asset_id,asset_class').eq('tenant_id', tA).order('loss_ref');
check('loss matched to the existing asset', !!lossRows?.[0]?.asset_id && lossRows?.[1]?.asset_id === null && lossRows?.[1]?.asset_class === 'EXT_WEB', JSON.stringify(lossRows));
const loss2 = await api('/v1/ingest', ana.token, lossBatch);
check('unchanged losses are not rewritten', loss2.json?.losses === 0, JSON.stringify(loss2.json)?.slice(0, 120));
const loss3 = await api('/v1/ingest', ana.token, { ...lossBatch, records: [{ ...lossBatch.records[1], primary_amount: 15000 }] });
check('revised loss amount updates in place', loss3.json?.losses === 1, JSON.stringify(loss3.json)?.slice(0, 120));
const rrLoss = await api('/v1/risk-runs', ana.token, { tenant_id: tA });
check('own losses feed the risk run', rrLoss.json?.results?.customerLoss?.incidents === 2 && rrLoss.json?.results?.customerLoss?.bucketsUsing >= 1
  && rrLoss.json?.results?.buckets?.some((b) => b.loss.customer?.n >= 1), JSON.stringify(rrLoss.json?.results?.customerLoss));
const { data: bobLosses } = await bob.client.from('loss_events').select('id').eq('tenant_id', tA);
check("bob cannot read alice's losses", (bobLosses ?? []).length === 0);
const l2id = (await alice.client.from('loss_events').select('id').eq('tenant_id', tA).eq('loss_ref', 'L-2')).data?.[0]?.id;
await ana.client.from('loss_events').delete().eq('id', l2id);
const { data: stillThere } = await alice.client.from('loss_events').select('id').eq('id', l2id);
check('analyst cannot delete losses', (stillThere ?? []).length === 1);
const { error: delErr } = await alice.client.from('loss_events').delete().eq('id', l2id);
const { data: gone } = await alice.client.from('loss_events').select('id').eq('id', l2id);
check('admin deletes a wrong loss', !delErr && (gone ?? []).length === 0, delErr?.message);
const { data: lossAudit } = await alice.client.from('audit_events').select('action').eq('tenant_id', tA).eq('target_type', 'loss_events');
check('loss changes audited', ['insert', 'update', 'delete'].every((a) => (lossAudit ?? []).some((x) => x.action === a)), JSON.stringify(lossAudit?.map((x) => x.action)));

const { data: veraRisk } = await vera.client.from('risk_runs').select('id').eq('tenant_id', tA);
check('viewer reads risk register', (veraRisk ?? []).length >= 2);
const { data: bobRisk } = await bob.client.from('risk_runs').select('id').eq('tenant_id', tA);
check("bob cannot read alice's risk register", (bobRisk ?? []).length === 0);
const { error: secretRead } = await alice.client.from('connector_secrets').select('*');
check('connector secrets are not readable by users', !!secretRead);
const kinds = await api('/v1/connector-kinds', vera.token);
check('connector types listed', kinds.status === 200 && ['microsoft-sentinel', 'microsoft-defender'].every((k) => kinds.json?.some((x) => x.kind === k)),
  `${kinds.status} ${JSON.stringify(kinds.json?.map?.((x) => x.kind))}`);
const connBody = { entity_id: ent?.id, kind: 'microsoft-sentinel', display_name: 'Stack Sentinel', config: {}, secret: {} };
const anaConn = await api('/v1/connectors', ana.token, connBody);
check('analyst cannot add connectors', anaConn.status === 403, String(anaConn.status));
const badKind = await api('/v1/connectors', alice.token, { ...connBody, kind: 'nope' });
check('unknown connector type rejected', badKind.status === 400, `${badKind.status} ${badKind.json?.error}`);
const incomplete = await api('/v1/connectors', alice.token, connBody);
check('incomplete connection details rejected', incomplete.status === 400, `${incomplete.status} ${incomplete.json?.error}`);
const { error: directConn } = await alice.client.from('connectors').insert({ tenant_id: tA, entity_id: ent?.id, kind: 'microsoft-sentinel', display_name: 'x' });
check('users cannot create connectors directly', !!directConn);
// Model parameter governance: owner/admin proposes through the API, another owner or platform admin decides
const { data: defaultSet } = await vera.client.from('model_parameters').select('params').is('tenant_id', null).eq('status', 'working_default')
  .order('created_at', { ascending: false }).limit(1).single();
const baseParams = { ...defaultSet?.params }; delete baseParams.version;
const tweaked = structuredClone(baseParams); tweaked.tier1.vulnByControl.UNMANAGED = 0.3;
const reasonP = 'Stack test: unmanaged hosts breached more often in our incident history';
const anaProp = await api('/v1/model-parameters', ana.token, { tenant_id: tA, params: tweaked, reason: reasonP });
check('analyst cannot propose parameters', anaProp.status === 403, String(anaProp.status));
const badProp = await api('/v1/model-parameters', alice.token, { tenant_id: tA, params: { ...tweaked, tier1: { ...tweaked.tier1, vulnByControl: { ...tweaked.tier1.vulnByControl, UNMANAGED: 3 } } }, reason: reasonP });
check('invalid parameter values rejected', badProp.status === 400, `${badProp.status} ${badProp.json?.error}`);
const { error: directParams } = await alice.client.from('model_parameters').insert({ tenant_id: tA, version: 'x', params: tweaked, status: 'approved' });
check('users cannot write parameter sets directly', !!directParams);
const prop = await api('/v1/model-parameters', alice.token, { tenant_id: tA, params: tweaked, reason: reasonP });
check('owner proposes parameter set', prop.status === 201 && prop.json?.status === 'proposed', `${prop.status} ${JSON.stringify(prop.json)?.slice(0, 160)}`);
const prop2 = await api('/v1/model-parameters', alice.token, { tenant_id: tA, params: tweaked, reason: reasonP });
check('only one proposal pending at a time', prop2.status === 409, String(prop2.status));
const rrBefore = await api('/v1/risk-runs', ana.token, { tenant_id: tA });
check('proposal does not change risk until approved', rrBefore.json?.params_version === defaultSet?.params?.version, rrBefore.json?.params_version);
const prev = await api(`/v1/model-parameters/${prop.json?.id}/preview`, ana.token, {});
check('impact preview compares in-force and proposed', prev.status === 200 && prev.json?.proposed?.params_version === prop.json?.version
  && prev.json?.current?.params_version === defaultSet?.params?.version, `${prev.status} ${JSON.stringify(prev.json)?.slice(0, 160)}`);
const bobPrev = await api(`/v1/model-parameters/${prop.json?.id}/preview`, bob.token, {});
check('outsider cannot preview proposal', bobPrev.status === 404, String(bobPrev.status));
const selfDecide = await api(`/v1/model-parameters/${prop.json?.id}/decide`, alice.token, { approve: true });
check('author cannot approve own proposal', selfDecide.status === 409, `${selfDecide.status} ${selfDecide.json?.error}`);
const anaDecide = await api(`/v1/model-parameters/${prop.json?.id}/decide`, ana.token, { approve: true });
check('analyst cannot approve parameters', anaDecide.status === 409, String(anaDecide.status));
const bobDecide = await api(`/v1/model-parameters/${prop.json?.id}/decide`, bob.token, { approve: true });
check('outsider cannot approve parameters', bobDecide.status === 409, String(bobDecide.status));
const olgaDecide = await api(`/v1/model-parameters/${prop.json?.id}/decide`, olga.token, { approve: true, note: 'reviewed with CISO' });
check('second owner approves parameters and risk is recomputed', olgaDecide.status === 200 && olgaDecide.json?.risk?.params_version === prop.json?.version,
  `${olgaDecide.status} ${JSON.stringify(olgaDecide.json)?.slice(0, 160)}`);
const rrAfter = await api('/v1/risk-runs', ana.token, { tenant_id: tA });
check('risk runs use the approved set', rrAfter.json?.params_version === prop.json?.version, rrAfter.json?.params_version);
// a second proposal, withdrawn by its author; then one approved by a platform admin supersedes the first
const tweaked2 = structuredClone(tweaked); tweaked2.tefWindowDays = 180;
const propW = await api('/v1/model-parameters', olga.token, { tenant_id: tA, params: tweaked2, reason: reasonP });
const { error: aliceCancel } = await alice.client.rpc('cancel_model_parameters', { p_id: propW.json?.id });
check('only the author can withdraw a proposal', !!aliceCancel);
const { error: olgaCancel } = await olga.client.rpc('cancel_model_parameters', { p_id: propW.json?.id });
check('author withdraws proposal', propW.status === 201 && !olgaCancel, olgaCancel?.message);
const propP = await api('/v1/model-parameters', alice.token, { tenant_id: tA, params: tweaked2, reason: reasonP });
const { data: patList } = await pat.client.rpc('pending_parameter_proposals');
check('platform admin sees pending proposal', (patList ?? []).some((x) => x.id === propP.json?.id), JSON.stringify(patList)?.slice(0, 120));
const { data: aliceList } = await alice.client.rpc('pending_parameter_proposals');
check('customers do not see the cross-tenant queue', (aliceList ?? []).length === 0);
const patDecide = await api(`/v1/model-parameters/${propP.json?.id}/decide`, pat.token, { approve: true, note: 'agreed with customer' });
check('platform admin approves parameters', patDecide.status === 200, `${patDecide.status} ${patDecide.json?.error}`);
const { data: sets } = await vera.client.from('model_parameters').select('version,status').eq('tenant_id', tA);
check('approval supersedes the previous set', sets?.filter((x) => x.status === 'approved').length === 1
  && sets?.some((x) => x.version === prop.json?.version && x.status === 'superseded'), JSON.stringify(sets));
const { data: paramAudit } = await alice.client.from('audit_events').select('action').eq('tenant_id', tA).eq('target_type', 'model_parameters');
check('parameter decisions are audited', ['model_parameters_proposed', 'model_parameters_approved', 'model_parameters_cancelled', 'model_parameters_superseded']
  .every((a) => (paramAudit ?? []).some((x) => x.action === a)), JSON.stringify(paramAudit?.map((x) => x.action)));
const { data: bobSets } = await bob.client.from('model_parameters').select('id').eq('tenant_id', tA);
check("bob cannot read alice's parameter sets", (bobSets ?? []).length === 0);

await admin.from('fx_rates').delete().eq('rate_date', '2000-01-01').like('source', 'stack-test fixture%');

// Anonymous
const { data: anonData } = await anon.from('assets').select('id');
check('anonymous sees nothing', (anonData ?? []).length === 0);
const { data: refData } = await alice.client.from('asset_classes').select('id');
check('taxonomy seeded (8 asset classes)', refData?.length === 8);

// Two-factor sign-in: an organisation can require it; platform admins always need it.
{
  const mOwner = await makeUser('mfa-owner');
  const mViewer = await makeUser('mfa-viewer');
  const { data: mt } = await mOwner.client.rpc('create_tenant', { p_name: `MFA ${run}`, p_slug: `mfa-${run}` });
  const tM = typeof mt === 'string' ? mt : mt?.id ?? mt?.[0]?.id ?? mt?.[0];
  await mOwner.client.rpc('add_member_by_email', { p_tenant: tM, p_email: mViewer.email, p_role: 'viewer' });
  const { error: noAal2 } = await mOwner.client.rpc('set_require_mfa', { p_tenant: tM, p_required: true });
  check('requiring 2FA needs the owner\'s own 2FA session', !!noAal2 && /two-factor/.test(noAal2.message), noAal2?.message);
  await enrolTotp(mOwner.client);
  const { error: setReq } = await mOwner.client.rpc('set_require_mfa', { p_tenant: tM, p_required: true });
  check('owner with 2FA requires it for the organisation', !setReq, setReq?.message);
  const { data: vTen } = await mViewer.client.rpc('my_tenants');
  const { data: vRows } = await mViewer.client.from('tenants').select('id').eq('id', tM);
  const { data: vStatus } = await mViewer.client.rpc('mfa_status');
  check('member without 2FA sees nothing in a 2FA organisation', !(vTen ?? []).some((t) => t.tenant_id === tM) && (vRows ?? []).length === 0);
  check('mfa_status tells the app 2FA is required', vStatus?.[0]?.required === true && vStatus?.[0]?.aal === 'aal1', JSON.stringify(vStatus));
  await enrolTotp(mViewer.client);
  const { data: vTen2 } = await mViewer.client.rpc('my_tenants');
  check('member with 2FA gets access back', (vTen2 ?? []).some((t) => t.tenant_id === tM && t.require_mfa === true));
  const { data: roster } = await mOwner.client.rpc('tenant_roster', { p_tenant: tM });
  check('roster shows who has 2FA', (roster ?? []).length === 2 && roster.every((r) => r.mfa_enabled === true), JSON.stringify(roster?.map((r) => r.mfa_enabled)));
  const { data: reqAudit } = await mOwner.client.from('audit_events').select('details').eq('tenant_id', tM).eq('target_type', 'tenants');
  check('2FA requirement change is audited', (reqAudit ?? []).some((a) => a.details?.require_mfa === true && a.details?.previous_require_mfa === false));

  // A platform admin without a 2FA session has no platform rights.
  const plain = await makeUser('pat-nomfa', { platform_admin: false });
  await admin.auth.admin.updateUserById((await plain.client.auth.getUser()).data.user.id, { app_metadata: { platform_admin: true } });
  await plain.client.auth.refreshSession();
  const plainToken = (await plain.client.auth.getSession()).data.session.access_token;
  const { data: plainList } = await plain.client.rpc('platform_tenants');
  check('platform admin without 2FA is not a platform admin', (plainList ?? []).length === 0);
  const plainSso = await api('/v1/sso-connections', plainToken, { tenant_id: tA, label: 'x', domains: ['x.example.test'], metadata_url: 'https://x.example.test/m' });
  check('API refuses platform actions without 2FA', plainSso.status === 403, String(plainSso.status));
}

// Invitations (no mail server in the test stack: the admin gets a link to pass on).
{
  const inviteEmail = `invitee-${run}@example.test`;
  const inv = await api('/v1/invitations', alice.token, { tenant_id: tA, email: inviteEmail, role: 'analyst' });
  check('admin invites by email', inv.status === 200 && ['link', 'emailed'].includes(inv.json?.outcome), `${inv.status} ${JSON.stringify(inv.json)}`);
  check('invitation link points at the welcome page', inv.json?.outcome !== 'link' || /\/auth\/v1\/verify\?.*type=invite.*redirect_to=.*%2Fwelcome|\/welcome/.test(inv.json?.link ?? ''), inv.json?.link);
  const { data: rosterA } = await alice.client.rpc('tenant_roster', { p_tenant: tA });
  const invited = (rosterA ?? []).find((r) => r.email === inviteEmail);
  check('invitee is a member with the chosen role, marked invited', invited?.role === 'analyst' && invited?.invite_pending === true, JSON.stringify(invited));
  const again = await api('/v1/invitations', alice.token, { tenant_id: tA, email: bob.email, role: 'viewer' });
  check('inviting an existing account adds it directly', again.status === 200 && again.json?.outcome === 'added', JSON.stringify(again.json));
  await alice.client.from('tenant_members').delete().eq('tenant_id', tA).eq('user_id', (await bob.client.auth.getUser()).data.user.id);
  const vInv = await api('/v1/invitations', vera.token, { tenant_id: tA, email: `x-${run}@example.test`, role: 'viewer' });
  check('viewer cannot invite', vInv.status === 403, String(vInv.status));
  const anaOwner = await api('/v1/invitations', bob.token, { tenant_id: tA, email: `y-${run}@example.test`, role: 'owner' });
  check('outsider cannot invite into another organisation', anaOwner.status === 403, String(anaOwner.status));
  const { data: invAudit } = await alice.client.from('audit_events').select('action,target_type').eq('tenant_id', tA).eq('target_type', 'tenant_members');
  check('invitation membership is audited', (invAudit ?? []).length > 0);
}

// Enterprise SSO (SAML): platform admin registers the IdP; people from its domains join on first sign-in.
{
  const domain = `corp-${run}.example.test`;
  const idp = makeIdp();
  const denied = await api('/v1/sso-connections', alice.token, { tenant_id: tA, label: 'Corp', domains: [domain], metadata_xml: idp.metadata });
  check('customer admins cannot register identity providers', denied.status === 403, String(denied.status));
  const created = await api('/v1/sso-connections', pat.token, { tenant_id: tA, label: 'Corp IdP', domains: [domain], metadata_xml: idp.metadata, default_role: 'analyst' });
  check('platform admin registers a SAML identity provider', created.status === 201 && !!created.json?.provider_id, `${created.status} ${JSON.stringify(created.json)}`);
  const dupe = await api('/v1/sso-connections', pat.token, { tenant_id: tA, label: 'Again', domains: [domain], metadata_xml: idp.metadata });
  check('a domain can have only one identity provider', dupe.status === 409, String(dupe.status));
  const { data: aliceSso } = await alice.client.from('sso_connections').select('label,domains').eq('tenant_id', tA);
  const { data: bobSso } = await bob.client.from('sso_connections').select('id');
  check('organisation admins see their SSO set-up; others do not', (aliceSso ?? []).length === 1 && (bobSso ?? []).length === 0);

  const ssoSignIn = async (email) => {
    const r = await fetch(`${url}/auth/v1/sso`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: anonKey },
      body: JSON.stringify({ domain, skip_http_redirect: true, redirect_to: url }) });
    const j = await r.json();
    if (!j.url) return { error: JSON.stringify(j) };
    const { acs, form } = idp.respond(j.url, email);
    const post = await fetch(acs.replace(/^https?:\/\/[^/]+/, url), { method: 'POST', body: form, redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    const loc = post.headers.get('location') ?? '';
    const token = new URLSearchParams(loc.split('#')[1] ?? '').get('access_token');
    if (!token) return { error: loc.slice(0, 200) };
    return { token, client: createClient(url, anonKey, { ...opts, global: { headers: { Authorization: `Bearer ${token}` } } }) };
  };
  const jane = await ssoSignIn(`jane@${domain}`);
  check('SAML sign-in through the identity provider works', !!jane.token, jane.error);
  if (jane.client) {
    const { data: claim } = await jane.client.rpc('claim_sso_membership');
    const { data: janeTen } = await jane.client.rpc('my_tenants');
    check('SSO user joins the organisation with the default role', (claim ?? []).some((c) => c.tenant_id === tA && c.role === 'analyst')
      && (janeTen ?? []).some((t) => t.tenant_id === tA), JSON.stringify(claim));
    const { data: janeOther } = await jane.client.from('tenants').select('id').eq('id', tB);
    check('SSO user sees no other organisation', (janeOther ?? []).length === 0);
  }
  const mallory = await ssoSignIn(`mallory@elsewhere-${run}.example.test`);
  if (mallory.client) {
    const { data: mClaim } = await mallory.client.rpc('claim_sso_membership');
    check('identity provider cannot vouch for addresses outside its domains', (mClaim ?? []).length === 0, JSON.stringify(mClaim));
  } else {
    check('identity provider cannot vouch for addresses outside its domains', true);
  }
  const { data: ssoAudit } = await alice.client.from('audit_events').select('action').eq('tenant_id', tA).eq('action', 'sso_join');
  check('SSO joins are audited', (ssoAudit ?? []).length >= 1);
  const del = await fetch(`${url}/api/v1/sso-connections/${created.json?.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${pat.token}` } });
  check('platform admin removes the identity provider', del.status === 204, String(del.status));
}

// Platform console: counts per organisation for platform admins only.
{
  const { data: ov } = await pat.client.rpc('platform_overview');
  const rowA = (ov ?? []).find((r) => r.tenant_id === tA);
  check('platform admin sees organisation counts', !!rowA && typeof rowA.members === 'number' && rowA.members >= 2, JSON.stringify(rowA));
  const { data: ovA } = await alice.client.rpc('platform_overview');
  check('customers cannot see the platform overview', (ovA ?? []).length === 0);
}

// Server-side counts for the dashboard (exact past the 1,000-row response cap), under row-level security.
{
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data: tiersA } = await alice.client.rpc('events_by_tier', { p_tenant: tA, p_since: since });
  const { data: tiersB } = await bob.client.rpc('events_by_tier', { p_tenant: tA, p_since: since });
  check('event counts by tier for members only', (tiersA ?? []).length > 0 && (tiersB ?? []).length === 0, JSON.stringify(tiersA));
  const debtArgs = { p_tenant: tA, p_critical: 15, p_high: 30, p_medium: 90, p_low: 180 };
  const { data: debtA } = await alice.client.rpc('security_debt_counts', debtArgs);
  const { data: debtB } = await bob.client.rpc('security_debt_counts', debtArgs);
  const { count: openCount } = await alice.client.from('findings').select('id', { count: 'exact', head: true }).eq('tenant_id', tA).eq('status', 'open');
  check('security debt counts match the open findings', Number(debtA?.[0]?.total) === openCount && openCount > 0, `${debtA?.[0]?.total} vs ${openCount}`);
  check('security debt counts hide other organisations', Number(debtB?.[0]?.total) === 0, JSON.stringify(debtB));
}

// Data protection: retention, export, organisation deletion with grace period, account deletion.
{
  const { error: vRet } = await vera.client.rpc('set_retention', { p_tenant: tA, p_events: 400, p_findings: 400, p_runs: 400 });
  check('viewers cannot change retention', !!vRet);
  const { error: tooShort } = await alice.client.rpc('set_retention', { p_tenant: tA, p_events: 30, p_findings: 400, p_runs: 400 });
  check('retention below 90 days is refused', !!tooShort);
  const { error: aRet } = await alice.client.rpc('set_retention', { p_tenant: tA, p_events: 365, p_findings: 730, p_runs: 730 });
  check('owner sets retention', !aRet, aRet?.message);
  const old = new Date(Date.now() - 400 * 86400000).toISOString();
  const { data: oldEv, error: oldErr } = await alice.client.from('canonical_events').insert({
    tenant_id: tA, entity_id: ent?.id, event_type: 'TEF', bucket_key: 'EXT_WEB:LEGACY_UNSUPPORTED',
    canonical_tier: 'High', source_system: 'retention-test', occurred_at: old,
  }).select('id').single();
  check('old event inserted for the retention test', !oldErr, oldErr?.message);
  const { error: userRun } = await alice.client.rpc('run_data_lifecycle');
  check('customers cannot run the lifecycle job', !!userRun);
  const { data: lc, error: lcErr } = await admin.rpc('run_data_lifecycle');
  check('lifecycle job runs', !lcErr && typeof lc?.events === 'number', lcErr?.message);
  const { data: evLeft } = await alice.client.from('canonical_events').select('id').eq('tenant_id', tA);
  const leftIds = (evLeft ?? []).map((r) => r.id);
  check('retention deletes old events and keeps recent ones', !leftIds.includes(oldEv?.id) && leftIds.includes(ev?.id), JSON.stringify(leftIds));

  const vExp = await api(`/v1/tenants/${tA}/export`, vera.token);
  check('only owners can export', vExp.status === 403, String(vExp.status));
  const bExp = await api(`/v1/tenants/${tA}/export`, bob.token);
  check('outsiders cannot export', bExp.status === 403, String(bExp.status));
  const exp = await api(`/v1/tenants/${tA}/export`, alice.token);
  const ej = exp.json ?? {};
  check('owner export holds the organisation data', exp.status === 200 && ej.tenant?.id === tA && ej.assets?.some((a) => a.id === asset?.id)
    && ej.members?.length >= 2 && Array.isArray(ej.audit_events) && ej.connectors !== undefined, `${exp.status} ${Object.keys(ej).join(',')}`);
  const strays = Object.values(ej).filter(Array.isArray).flat().filter((r) => r && r.tenant_id && r.tenant_id !== tA);
  check('export holds no other organisation rows', strays.length === 0, `${strays.length}`);
  const { data: expAudit } = await alice.client.from('audit_events').select('id').eq('tenant_id', tA).eq('action', 'data_exported');
  check('exports are audited', (expAudit ?? []).length === 1);

  const dora = await makeUser('dora');
  const { data: tD } = await dora.client.rpc('create_tenant', { p_name: `D ${run}`, p_slug: `d-${run}` });
  await dora.client.from('entities').insert({ tenant_id: tD, name: 'D entity' });
  const soleOwner = await api('/v1/me/delete', dora.token, { confirm: 'DELETE' });
  check('sole owner cannot delete their account', soleOwner.status === 409, `${soleOwner.status} ${soleOwner.json?.error}`);
  const { error: wrongName } = await dora.client.rpc('request_tenant_deletion', { p_tenant: tD, p_confirm_name: 'wrong' });
  check('organisation deletion needs the exact name', !!wrongName);
  const { error: bobDel } = await bob.client.rpc('request_tenant_deletion', { p_tenant: tD, p_confirm_name: `D ${run}` });
  check('outsiders cannot delete an organisation', !!bobDel);
  const { data: dueAt, error: reqErr } = await dora.client.rpc('request_tenant_deletion', { p_tenant: tD, p_confirm_name: `D ${run}` });
  const days = (new Date(dueAt).getTime() - Date.now()) / 86400000;
  check('deletion is scheduled 14 days ahead', !reqErr && days > 13.9 && days < 14.1, reqErr?.message ?? String(dueAt));
  const { error: cancelErr } = await dora.client.rpc('cancel_tenant_deletion', { p_tenant: tD });
  check('owner can cancel during the grace period', !cancelErr, cancelErr?.message);
  await dora.client.rpc('request_tenant_deletion', { p_tenant: tD, p_confirm_name: `D ${run}` });
  const noConfirm = await api('/v1/me/delete', dora.token, { confirm: 'yes' });
  check('account deletion needs typed confirmation', noConfirm.status === 400);
  await admin.from('tenants').update({ deletion_due_at: new Date(Date.now() - 60000).toISOString() }).eq('id', tD);
  await admin.rpc('run_data_lifecycle');
  const { data: dGone } = await admin.from('tenants').select('id').eq('id', tD);
  const { data: dEnt } = await admin.from('entities').select('id').eq('tenant_id', tD);
  const { data: dLog } = await admin.from('tenant_deletions').select('tenant_name,row_counts').eq('tenant_id', tD);
  check('organisation and its data are deleted after the grace period', (dGone ?? []).length === 0 && (dEnt ?? []).length === 0);
  check('deletion is logged for the platform', dLog?.[0]?.tenant_name === `D ${run}`, JSON.stringify(dLog));
  const { data: dlA } = await alice.client.from('tenant_deletions').select('tenant_id');
  check('customers cannot read the deletion log', (dlA ?? []).length === 0);

  // Vera (viewer in A) deletes her account: membership gone, sign-in refused, audit keeps the event.
  const veraDel = await api('/v1/me/delete', vera.token, { confirm: 'DELETE' });
  check('member deletes their own account', veraDel.status === 204, `${veraDel.status} ${JSON.stringify(veraDel.json)}`);
  const { data: rosterAfter } = await alice.client.rpc('tenant_roster', { p_tenant: tA });
  check('deleted account leaves the organisation', !(rosterAfter ?? []).some((m) => m.email === vera.email), JSON.stringify(rosterAfter?.map((m) => m.email)));
  const again = createClient(url, anonKey, opts);
  const { error: reSign } = await again.auth.signInWithPassword({ email: vera.email, password: 'irrelevant' });
  check('deleted account cannot sign in', !!reSign);
  const { data: accAudit } = await alice.client.from('audit_events').select('id').eq('tenant_id', tA).eq('action', 'account_deleted');
  check('account deletion is audited', (accAudit ?? []).length === 1);
}

// Gateway and API defaults
const page = await fetch(`${url}/`);
const csp = page.headers.get('content-security-policy') ?? '';
check('app page carries CSP and frame protection', csp.includes("frame-ancestors 'none'") && page.headers.get('x-frame-options') === 'DENY');
const badJson = await fetch(`${url}/api/v1/simulations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
const badText = await badJson.text();
check('API errors are JSON without stack traces', badJson.status === 400 && badText.startsWith('{') && !/\bat |node_modules|\/app\//.test(badText), badText.slice(0, 120));
const anonIngest = await fetch(`${url}/api/v1/ingest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
check('ingest requires sign-in before reading the body', anonIngest.status === 401);
const statusNoToken = await fetch(`${url}/api/health/status`);
check('monitoring status is hidden without its token', statusNoToken.status === 404);
if (process.env.STATUS_TOKEN) {
  const st = await fetch(`${url}/api/health/status`, { headers: { authorization: `Bearer ${process.env.STATUS_TOKEN}` } });
  const sj = await st.json().catch(() => ({}));
  check('monitoring status reports each dependency', [200, 503].includes(st.status) && Array.isArray(sj.checks)
    && sj.checks.some((c) => c.name === 'database' && c.status === 'ok'), JSON.stringify(sj).slice(0, 200));
}
const adminViaGateway = await fetch(`${url}/auth/v1/admin/users`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } });
check('auth admin API is not reachable through the gateway', adminViaGateway.status === 404, String(adminViaGateway.status));
const openapi = await fetch(`${url}/rest/v1/`, { headers: { apikey: anonKey } });
check('database schema description is not published', openapi.status !== 200, String(openapi.status));
const anonTable = await fetch(`${url}/rest/v1/sso_connections?select=id`, { headers: { apikey: anonKey, authorization: `Bearer ${anonKey}` } });
check('anonymous callers have no table access', anonTable.status === 401 || anonTable.status === 403, String(anonTable.status));
const selfSignup = await fetch(`${url}/auth/v1/signup`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: anonKey },
  body: JSON.stringify({ email: `self-${run}@example.test`, password: 'self-signup-password' }) });
check('self sign-up is closed at the gateway', selfSignup.status === 403);

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
