// Tenant-isolation checks against a running stack (deploy/docker-compose.yml).
// Usage: SITE_URL=http://localhost:8080 ANON_KEY=... SERVICE_ROLE_KEY=... node tests/stack/rls-isolation.mjs
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

const url = process.env.SITE_URL ?? 'http://localhost:8080';
const anonKey = process.env.ANON_KEY;
const serviceKey = process.env.SERVICE_ROLE_KEY;
if (!anonKey || !serviceKey) {
  console.error('ANON_KEY and SERVICE_ROLE_KEY are required');
  process.exit(2);
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, opts);
const run = randomUUID().slice(0, 8);
let failures = 0;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failures++;
}

async function makeUser(label) {
  const email = `${label}-${run}@example.test`;
  const password = `pw-${randomUUID()}`;
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser ${label}: ${error.message}`);
  const client = createClient(url, anonKey, opts);
  const { error: signErr } = await client.auth.signInWithPassword({ email, password });
  if (signErr) throw new Error(`signIn ${label}: ${signErr.message}`);
  return { email, client };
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

// Anonymous
const { data: anonData } = await anon.from('assets').select('id');
check('anonymous sees nothing', (anonData ?? []).length === 0);
const { data: refData } = await alice.client.from('asset_classes').select('id');
check('taxonomy seeded (8 asset classes)', refData?.length === 8);

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
