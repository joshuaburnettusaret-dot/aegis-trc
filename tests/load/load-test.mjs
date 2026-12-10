// Load test for a running AEGIS-TRC stack (deploy/). Not part of CI.
//
//   set -a; . deploy/.env; set +a
//   SITE_URL=http://localhost:8080 node tests/load/load-test.mjs
//
// Settings (env): LOAD_USERS (virtual users, default 20), LOAD_SECONDS (default 120),
// LOAD_ASSETS (default 2000), LOAD_FINDINGS (default 20000), AUTH_ADMIN_URL (default http://127.0.0.1:9999),
// LOAD_KEEP=1 (keep the organisation and print a token, for profiling).
//
// It creates a throwaway organisation with LOAD_USERS analysts, imports LOAD_FINDINGS scanner findings
// across LOAD_ASSETS assets through the API, then runs a mixed workload: every user loads the dashboard
// (the same queries the app sends), imports a small telemetry batch about once a minute and
// recalculates risk about once every three minutes. It prints latency percentiles per operation.
// Sign-ins are paced to stay under the gateway's limit of 30 a minute per address.
// Run it against a test deployment only: it writes data and creates accounts (deleted at the end).
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

const url = (process.env.SITE_URL ?? 'http://localhost:8080').replace(/\/+$/, '');
const anonKey = process.env.ANON_KEY;
const serviceKey = process.env.SERVICE_ROLE_KEY;
if (!anonKey || !serviceKey) throw new Error('set ANON_KEY and SERVICE_ROLE_KEY (source deploy/.env)');
const USERS = Number(process.env.LOAD_USERS ?? 20);
const SECONDS = Number(process.env.LOAD_SECONDS ?? 120);
const ASSETS = Number(process.env.LOAD_ASSETS ?? 2000);
const FINDINGS = Number(process.env.LOAD_FINDINGS ?? 20000);
const authAdminUrl = (process.env.AUTH_ADMIN_URL ?? 'http://127.0.0.1:9999').replace(/\/+$/, '');
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const adminFetch = (input, init) => {
  const u = typeof input === 'string' ? input : input.url;
  return fetch(u.startsWith(`${url}/auth/v1/admin/`) ? `${authAdminUrl}${u.slice(`${url}/auth/v1`.length)}` : u, init);
};
const admin = createClient(url, serviceKey, { ...opts, global: { fetch: adminFetch } });
const run = randomUUID().slice(0, 8);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- measurements --------------------------------------------------------------------------------
const stats = new Map();
function record(op, ms, status) {
  const s = stats.get(op) ?? { ms: [], errors: 0, limited: 0, statuses: {} };
  s.ms.push(ms);
  if (status === 429) s.limited++;
  else if (status >= 400 || status === 0) { s.errors++; s.statuses[status] = (s.statuses[status] ?? 0) + 1; }
  stats.set(op, s);
}
async function timed(op, fn) {
  const t0 = performance.now();
  let status = 0;
  try { status = await fn(); } catch { status = 0; }
  record(op, performance.now() - t0, status);
  return status;
}
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

// ---- helpers -------------------------------------------------------------------------------------
async function signIn(email, password) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
    });
    if (res.status === 429) { await sleep(15000); continue; }
    const j = await res.json();
    if (!res.ok) throw new Error(`sign-in ${email}: ${JSON.stringify(j)}`);
    return j.access_token;
  }
  throw new Error('sign-in rate limited');
}
const rest = (token, path) => fetch(`${url}/rest/v1${path}`, { headers: { apikey: anonKey, authorization: `Bearer ${token}` } })
  .then(async (r) => { await r.arrayBuffer(); return r.status; });
const restJson = async (token, path, init = {}) => {
  const r = await fetch(`${url}/rest/v1${path}`, { ...init, headers: { apikey: anonKey, authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const api = async (token, path, body) => {
  const r = await fetch(`${url}/api${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = await r.json().catch(() => null);
  return { status: r.status, json };
};

// ---- setup ---------------------------------------------------------------------------------------
console.log(`setup: organisation, ${USERS} analysts, ${ASSETS} assets, ${FINDINGS} findings`);
const users = [];
for (let i = 0; i <= USERS; i++) {
  const email = `load-${i}-${run}@example.test`, password = `pw-${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(error.message);
  users.push({ id: data.user.id, email, password });
}
// Pace sign-ins: 20 a minute keeps clear of the gateway limit (30 a minute, burst 20).
for (const [i, u] of users.entries()) {
  if (i && i % 15 === 0) await sleep(45000);
  u.token = await signIn(u.email, u.password);
}
const owner = users[0];
const ownerClient = createClient(url, anonKey, { ...opts, global: { headers: { Authorization: `Bearer ${owner.token}` } } });
const { data: tenantId, error: tErr } = await ownerClient.rpc('create_tenant', { p_name: `Load ${run}`, p_slug: `load-${run}` });
if (tErr) throw new Error(tErr.message);
for (const u of users.slice(1)) {
  const { error } = await ownerClient.rpc('add_member_by_email', { p_tenant: tenantId, p_email: u.email, p_role: 'analyst' });
  if (error) throw new Error(error.message);
}
const { data: entity } = await ownerClient.from('entities').insert({ tenant_id: tenantId, name: 'Load entity' }).select().single();

const severities = ['Critical', 'High', 'Medium', 'Low'];
const now = Date.now();
const seedT0 = performance.now();
const BATCH = 1000;
for (let start = 0; start < FINDINGS; start += BATCH) {
  const records = [];
  for (let i = start; i < Math.min(FINDINGS, start + BATCH); i++) {
    records.push({
      finding_id: `F-${i}`, asset_ref: `host-${i % ASSETS}`, asset_name: `host-${i % ASSETS}.corp.example`,
      cve: `CVE-2024-${10000 + (i % 5000)}`, cvss: 4 + (i % 60) / 10, exploit_available: i % 7 === 0,
      native_severity: severities[i % 4], observed_at: new Date(now - (i % 400) * 86400000).toISOString(),
    });
  }
  const t0 = performance.now();
  const r = await api(owner.token, '/v1/ingest', { kind: 'vulnerability', entity_id: entity.id, source_system: 'Load scanner', records });
  record('seed import (1,000 findings)', performance.now() - t0, r.status);
  if (r.status !== 201) throw new Error(`seed import ${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);
}
console.log(`seeded in ${((performance.now() - seedT0) / 1000).toFixed(1)} s`);

// ---- workload ------------------------------------------------------------------------------------
const t = tenantId;
const since30 = () => new Date(Date.now() - 30 * 86400000).toISOString();
const dashboard = (token) => Promise.all([
  timed('my_tenants', () => restJson(token, '/rpc/my_tenants', { method: 'POST', body: '{}' }).then((r) => r.status)),
  timed('latest events (50)', () => rest(token, `/canonical_events?select=*&tenant_id=eq.${t}&order=occurred_at.desc&limit=50`)),
  timed('events by tier (30 days)', () => restJson(token, '/rpc/events_by_tier', { method: 'POST', body: JSON.stringify({ p_tenant: t, p_since: since30() }) }).then((r) => r.status)),
  timed('latest risk run', () => rest(token, `/risk_runs?select=*&tenant_id=eq.${t}&order=created_at.desc&limit=1`)),
  timed('risk history', () => rest(token, `/risk_runs?select=id,created_at,mean,p50,p90&tenant_id=eq.${t}&order=created_at.desc&limit=500`)),
  timed('assets (all pages)', async () => {
    for (let from = 0; ; from += 1000) {
      const r = await fetch(`${url}/rest/v1/assets?select=*&tenant_id=eq.${t}&order=name,id`, {
        headers: { apikey: anonKey, authorization: `Bearer ${token}`, range: `${from}-${from + 999}` } });
      const rows = await r.json();
      if (!r.ok) return r.status;
      if (rows.length < 1000) return r.status;
    }
  }),
  timed('security debt counts', () => restJson(token, '/rpc/security_debt_counts', { method: 'POST',
    body: JSON.stringify({ p_tenant: t, p_critical: 15, p_high: 30, p_medium: 90, p_low: 180 }) }).then((r) => r.status)),
]);

let batchNo = 0;
async function virtualUser(u, endAt) {
  let nextImport = Date.now() + Math.random() * 60000;
  let nextRisk = Date.now() + 30000 + Math.random() * 150000;
  while (Date.now() < endAt) {
    await dashboard(u.token);
    if (Date.now() >= nextImport) {
      const b = batchNo++;
      const records = Array.from({ length: 50 }, (_, i) => ({
        alert_id: `L-${b}-${i}`, asset_ref: `host-${(b * 50 + i) % ASSETS}`, threat_signature: `sig-${i % 9}`,
        native_severity: severities[i % 4], detected_at: new Date().toISOString(),
      }));
      await timed('import 50 detections', async () => (await api(u.token, '/v1/ingest', { kind: 'detection', entity_id: entity.id, source_system: 'Load EDR', records })).status);
      nextImport = Date.now() + 60000;
    }
    if (Date.now() >= nextRisk) {
      await timed('risk run', async () => (await api(u.token, '/v1/risk-runs', { tenant_id: t })).status);
      nextRisk = Date.now() + 180000;
    }
    await sleep(2000 + Math.random() * 3000); // think time between screens
  }
}

console.log(`load: ${USERS} users for ${SECONDS} s`);
const endAt = Date.now() + SECONDS * 1000;
const wallT0 = performance.now();
await Promise.all(users.slice(1).map((u) => virtualUser(u, endAt)));
const wall = (performance.now() - wallT0) / 1000;

// ---- report --------------------------------------------------------------------------------------
const rows = [...stats.entries()].map(([op, s]) => {
  const sorted = [...s.ms].sort((a, b) => a - b);
  return { op, n: sorted.length, p50: pct(sorted, 50), p95: pct(sorted, 95), max: sorted.at(-1), errors: s.errors, limited: s.limited, statuses: s.statuses };
});
const total = rows.filter((r) => !r.op.startsWith('seed')).reduce((n, r) => n + r.n, 0);
console.log(`\n${'operation'.padEnd(30)} ${'count'.padStart(6)} ${'p50 ms'.padStart(8)} ${'p95 ms'.padStart(8)} ${'max ms'.padStart(8)} errors  429s`);
for (const r of rows) {
  console.log(`${r.op.padEnd(30)} ${String(r.n).padStart(6)} ${r.p50.toFixed(0).padStart(8)} ${r.p95.toFixed(0).padStart(8)} ${r.max.toFixed(0).padStart(8)} ${String(r.errors).padStart(6)} ${String(r.limited).padStart(5)}${r.errors ? `  ${JSON.stringify(r.statuses)}` : ''}`);
}
console.log(`\n${total} requests in ${wall.toFixed(0)} s (${(total / wall).toFixed(1)} a second)`);

// The Security Debt counts must cover every open finding (row lists stop at PGRST_DB_MAX_ROWS).
const debt = await restJson(owner.token, '/rpc/security_debt_counts', { method: 'POST', body: JSON.stringify({ p_tenant: t, p_critical: 15, p_high: 30, p_medium: 90, p_low: 180 }) });
console.log(`open findings counted for Security Debt: ${debt.json?.[0]?.total} of ${FINDINGS}`);

// ---- clean up ------------------------------------------------------------------------------------
if (process.env.LOAD_KEEP === '1') { console.log(`kept organisation ${t}; analyst token:\n${users[1].token}`); process.exit(0); }
await admin.from('tenants').update({ deletion_due_at: new Date(Date.now() - 60000).toISOString() }).eq('id', t);
await admin.rpc('run_data_lifecycle');
for (const u of users) await admin.auth.admin.deleteUser(u.id);
console.log('cleaned up');
