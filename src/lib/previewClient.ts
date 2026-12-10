/**
 * In-browser stand-in for the Supabase client, used only by the preview build (VITE_PREVIEW=true).
 * It serves the demo tenant from memory so the UI can be viewed without a backend.
 * Nothing is persisted and no network calls are made.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { buildRunRecord, FairInputsSchema, RunRequestSchema } from '@/engine/scenario';
import { newSeed } from '@/engine/random';
import { starterBucketInput } from '@/engine/starterPriors';
import { buildCostRunRecord, EstimateItemsSchema } from '@/engine/costing';

type Row = Record<string, any>;

const now = Date.now();
const day = 24 * 3600 * 1000;
const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
const id = (p: string, n: number) => `00000000-0000-4000-8000-${p}${String(n).padStart(12 - p.length, '0')}`;

const TENANT = id('a', 1);
const USER = { id: id('b', 1), email: 'preview@aegis-trc.demo', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: iso(30 * day) };

const assetClasses = [
  ['EXT_WEB', 'Internet-facing web applications and APIs'],
  ['EXT_NET', 'Internet-facing network infrastructure'],
  ['IDENTITY_INFRA', 'Identity providers, AD/Entra, PAM systems'],
  ['DATA_STORE', 'Databases, file shares, data lakes'],
  ['OT_ICS', 'Operational technology / industrial control systems'],
  ['CLOUD_WORKLOAD', 'Cloud-hosted compute, storage, containers'],
  ['INT_SERVER', 'Internal servers, non-OT'],
  ['INT_ENDPOINT', 'Internal workstations and laptops'],
].map(([i, d], n) => ({ id: i, definition: d, precedence: n + 1 }));

const controlClasses = [
  ['EDR_COVERED', 'Active EDR/XDR agent deployed and reporting'],
  ['SEGMENTED', 'Network-isolated'],
  ['PATCH_MANAGED', 'Under active patch management SLA'],
  ['COMPENSATING_CONTROL', 'Documented compensating measure present'],
  ['UNMANAGED', 'No endpoint agent, no active monitoring'],
  ['LEGACY_UNSUPPORTED', 'End-of-life/unsupported systems'],
].map(([i, d], n) => ({ id: i, definition: d, weakness: n + 1 }));

const weakest = (tags: string[]) =>
  controlClasses.filter((c) => tags.includes(c.id)).sort((a, b) => b.weakness - a.weakness)[0]?.id ?? 'UNMANAGED';

const entities: Row[] = [
  ['Demo Ministry of Finance', 'ME', 'Government'],
  ['Demo National Health Insurance Fund', 'ME', 'Health'],
  ['Demo Tax Administration', 'AL', 'Government'],
].map(([name, country, sector], n) => ({ id: id('c', n + 1), tenant_id: TENANT, name, country, sector, created_at: iso(20 * day) }));

const E = (name: string) => entities.find((e) => e.name.endsWith(name))!.id;

const assets: Row[] = ([
  ['Finance', 'e-Treasury portal', 'mof-001', 'EXT_WEB', ['PATCH_MANAGED'], 'critical', 4200000, 'high', 'cmdb'],
  ['Finance', 'Budget planning database', 'mof-002', 'DATA_STORE', ['SEGMENTED', 'PATCH_MANAGED'], 'critical', 3100000, 'high', 'cmdb'],
  ['Finance', 'Staff VPN gateway', 'mof-003', 'EXT_NET', ['PATCH_MANAGED'], 'high', 650000, 'medium', 'vendor_tag'],
  ['Finance', 'Active Directory', 'mof-004', 'IDENTITY_INFRA', ['EDR_COVERED'], 'critical', 1800000, 'high', 'cmdb'],
  ['Finance', 'Finance workstations', 'mof-005', 'INT_ENDPOINT', ['EDR_COVERED'], 'medium', 240000, 'medium', 'vendor_tag'],
  ['Fund', 'Claims system', 'nhif-001', 'INT_SERVER', ['LEGACY_UNSUPPORTED'], 'critical', 2600000, 'medium', 'cmdb'],
  ['Fund', 'Member records', 'nhif-002', 'DATA_STORE', ['COMPENSATING_CONTROL'], 'critical', 5200000, 'medium', 'cmdb'],
  ['Fund', 'Public e-services', 'nhif-003', 'EXT_WEB', [], 'high', 900000, 'low', 'default'],
  ['Administration', 'e-Filing cloud workload', 'tax-001', 'CLOUD_WORKLOAD', ['EDR_COVERED', 'SEGMENTED'], 'high', 1400000, 'high', 'vendor_tag'],
  ['Administration', 'Branch office PCs', 'tax-002', 'INT_ENDPOINT', ['UNMANAGED'], 'low', 120000, 'low', 'default'],
] as const).map(([ent, name, ref, cls, tags, crit, val, conf, src], n) => ({
  id: id('d', n + 1), tenant_id: TENANT, entity_id: E(ent), name, external_ref: ref, asset_class: cls, secondary_class: null,
  control_tags: [...tags], primary_control: weakest([...tags]), criticality: crit, value_estimate: val,
  confidence_flag: conf, assignment_source: src, last_seen_at: iso(day), created_at: iso(20 * day),
}));

const A = (ref: string) => assets.find((a) => a.external_ref === ref)!;

const events: Row[] = ([
  ['mof-001', 'Vulnerability', 'Critical', 'CVSS 9.8 deserialisation flaw, exploit available', 'Vulnerability scanner', 2],
  ['mof-003', 'Vulnerability', 'High', 'VPN appliance firmware CVE, patch pending', 'Vulnerability scanner', 5],
  ['mof-004', 'TEF', 'High', 'Password spraying against domain accounts', 'EDR/SIEM', 1],
  ['mof-005', 'TEF', 'Critical', 'Credential-theft phishing, 3 hosts', 'EDR/SIEM', 7],
  ['nhif-001', 'Vulnerability', 'Critical', 'Unsupported OS, no patch path', 'Vulnerability scanner', 12],
  ['nhif-003', 'TEF', 'Medium', 'Web scanning activity', 'EDR/SIEM', 3],
  ['nhif-002', 'LossMagnitude', 'High', '14h claims outage, 220 staff-hours recovery', 'ITSM', 20],
  ['tax-002', 'TEF', 'Low', 'Blocked commodity malware', 'EDR/SIEM', 9],
] as const).map(([ref, typ, tier, summary, src, days], n) => {
  const a = A(ref);
  return {
    id: id('e', n + 1), tenant_id: TENANT, entity_id: a.entity_id, asset_id: a.id, event_type: typ,
    bucket_key: `${a.asset_class}:${a.primary_control}`, canonical_tier: tier, payload: { summary }, confidence_flag: 'medium',
    source_system: `${src} (demo)`, source_ref: `demo-${n + 1}`, occurred_at: iso(days * day), is_demo: true,
  };
});

const members: Row[] = [{ tenant_id: TENANT, user_id: USER.id, role: 'owner', created_at: iso(30 * day) }];
const audit: Row[] = [...entities, ...assets].map((r, n) => ({
  id: n + 1, tenant_id: TENANT, actor_id: USER.id, action: 'insert',
  target_type: 'entity_id' in r ? 'assets' : 'entities', target_id: r.id, details: { name: r.name }, created_at: r.created_at,
}));

const bucketValue = (entityId: string, bucket: string) => assets
  .filter((a) => a.entity_id === entityId && `${a.asset_class}:${a.primary_control}` === bucket)
  .reduce((s, a) => s + (a.value_estimate ?? 0), 0);
const scenario = (n: number, ent: string, name: string, buckets: string[]) => ({
  id: id('f', n), tenant_id: TENANT, entity_id: E(ent), name, description: null, buckets, created_by: USER.id,
  fair_inputs: { currency: 'EUR', years: 1, buckets: buckets.map((b) => starterBucketInput(b, bucketValue(E(ent), b))) },
  created_at: iso(10 * day), updated_at: iso(10 * day),
});
const scenarios: Row[] = [
  scenario(1, 'Fund', 'Member records breach', ['DATA_STORE:COMPENSATING_CONTROL', 'EXT_WEB:UNMANAGED', 'INT_SERVER:LEGACY_UNSUPPORTED']),
  scenario(2, 'Finance', 'Treasury portal compromise', ['EXT_WEB:PATCH_MANAGED', 'IDENTITY_INFRA:EDR_COVERED']),
];

const costLine = (n: number, component: string, name: string, unit: string, low: number, high: number, source: string) => ({
  id: id('9', n), tenant_id: TENANT, entity_id: null, component, name, unit, currency: 'EUR', quote_low: low, quote_high: high,
  quote_source: source, notes: null, is_demo: true, created_at: iso(15 * day),
});
const costLines: Row[] = [
  costLine(1, 'labor', 'Senior security engineer', 'hour', 38, 75, 'Demo: illustrative local vendor quotes'),
  costLine(2, 'hardware', 'Replacement application server', 'server', 6500, 11000, 'Demo: illustrative list prices'),
  costLine(3, 'licensing', 'EDR agent', 'seat-year', 28, 52, 'Demo: illustrative vendor quote'),
  costLine(4, 'facilities', 'Colocation rack space', 'rack-month', 450, 900, 'Demo: illustrative provider pricing'),
];
const costActuals: Row[] = [55, 61, 58].map((c, n) => ({
  id: id('8', n + 1), tenant_id: TENANT, cost_line_id: costLines[0].id, unit_cost: c, quantity: 40 + n * 10, currency: 'EUR',
  incurred_on: iso((40 - n * 10) * day).slice(0, 10), document_type: 'invoice', source_ref: `DEMO-INV-${n + 1}`, created_at: iso((40 - n * 10) * day),
}));
const costEstimates: Row[] = [{
  id: id('7', 1), tenant_id: TENANT, entity_id: E('Fund'), name: 'Replace unsupported claims servers', description: null, is_demo: true,
  items: [
    { cost_line_id: costLines[0].id, quantity_low: 160, quantity_high: 400 },
    { cost_line_id: costLines[1].id, quantity_low: 3, quantity_high: 3 },
    { cost_line_id: costLines[2].id, quantity_low: 150, quantity_high: 150 },
  ],
  created_at: iso(5 * day), updated_at: iso(5 * day),
}];

const tenant: Row = { id: TENANT, name: 'Demo Country Portfolio', slug: 'demo-portfolio', is_demo: true, base_currency: 'EUR', rollout_status: 'onboarding' };

const tables: Record<string, Row[]> = {
  tenants: [tenant],
  currency_change_requests: [],
  tenant_members: members,
  asset_classes: assetClasses,
  control_classes: controlClasses,
  entities,
  assets,
  canonical_events: events,
  scenarios,
  simulation_runs: [],
  audit_events: audit,
  fx_rates: [],
  cost_lines: costLines,
  cost_actuals: costActuals,
  cost_estimates: costEstimates,
  cost_estimate_runs: [],
};

type Result = { data: any; error: { message: string } | null };

class Query implements PromiseLike<Result> {
  private filters: Array<(r: Row) => boolean> = [];
  private sort: { col: string; asc: boolean } | null = null;
  private max: number | null = null;
  private one = false;
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private payload: Row | Row[] | null = null;

  constructor(private table: string) {}

  select(_cols?: string) { return this; }
  eq(col: string, val: unknown) { this.filters.push((r) => r[col] === val); return this; }
  order(col: string, opts?: { ascending?: boolean }) { this.sort = { col, asc: opts?.ascending !== false }; return this; }
  limit(n: number) { this.max = n; return this; }
  single() { this.one = true; return this; }
  insert(p: Row | Row[]) { this.op = 'insert'; this.payload = p; return this; }
  update(p: Row) { this.op = 'update'; this.payload = p; return this; }
  delete() { this.op = 'delete'; return this; }

  private run(): Result {
    const rows = (tables[this.table] ??= []);
    if (this.op === 'insert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((p) => {
        const r: Row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...p };
        if (this.table === 'assets') {
          r.control_tags = r.control_tags ?? [];
          r.primary_control = weakest(r.control_tags);
        }
        rows.push(r);
        audit.unshift({ id: audit.length + 1, tenant_id: TENANT, actor_id: USER.id, action: 'insert', target_type: this.table, target_id: r.id, details: { name: r.name }, created_at: r.created_at });
        return r;
      });
      return { data: this.one ? list[0] : list, error: null };
    }
    let out = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') {
      out.forEach((r) => Object.assign(r, this.payload));
      return { data: out, error: null };
    }
    if (this.op === 'delete') {
      tables[this.table] = rows.filter((r) => !out.includes(r));
      if (this.table === 'tenant_members') members.splice(0, members.length, ...tables[this.table]);
      return { data: out, error: null };
    }
    if (this.sort) {
      const { col, asc } = this.sort;
      out = [...out].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (asc ? 1 : -1));
    }
    if (this.max != null) out = out.slice(0, this.max);
    return { data: this.one ? out[0] ?? null : out, error: null };
  }

  then<T1 = Result, T2 = never>(ok?: ((v: Result) => T1 | PromiseLike<T1>) | null, err?: ((e: any) => T2 | PromiseLike<T2>) | null) {
    return Promise.resolve().then(() => this.run()).then(ok, err);
  }
}

const ok = (data: any = null): Promise<Result> => Promise.resolve({ data, error: null });
const no = (message: string): Promise<Result> => Promise.resolve({ data: null, error: { message } });
const logAudit = (action: string, target_type: string, target_id: string, details: Row) =>
  audit.unshift({ id: audit.length + 1, tenant_id: TENANT, actor_id: USER.id, action, target_type, target_id, details, created_at: new Date().toISOString() });

function rpc(fn: string, args: Row = {}): Promise<Result> {
  const requests = tables.currency_change_requests;
  const pending = requests.find((r) => r.status === 'pending');
  switch (fn) {
    case 'my_tenants':
      return ok([{ tenant_id: TENANT, name: tenant.name, slug: tenant.slug, role: 'owner', is_demo: true,
        base_currency: tenant.base_currency, rollout_status: tenant.rollout_status }]);
    case 'set_reporting_currency':
      if (tenant.rollout_status !== 'onboarding') return no('rollout is complete: submit a currency change request for approval');
      logAudit('update', 'tenants', TENANT, { base_currency: { from: tenant.base_currency, to: args.p_currency } });
      tenant.base_currency = args.p_currency;
      return ok();
    case 'complete_rollout':
      tenant.rollout_status = 'active';
      logAudit('update', 'tenants', TENANT, { rollout_status: 'active' });
      return ok();
    case 'request_currency_change': {
      if (tenant.rollout_status === 'onboarding') return no('still onboarding: change the currency directly');
      if (pending) return no('a request is already pending');
      if (String(args.p_reason ?? '').length < 10) return no('reason must be at least 10 characters');
      const r = { id: crypto.randomUUID(), tenant_id: TENANT, from_currency: tenant.base_currency, to_currency: args.p_currency,
        reason: args.p_reason, status: 'pending', requested_by: USER.id, requested_at: new Date().toISOString(),
        decided_by: null, decided_at: null, decision_note: null };
      requests.push(r);
      logAudit('currency_change_requested', 'currency_change_requests', r.id, { from: r.from_currency, to: r.to_currency });
      return ok(r.id);
    }
    case 'decide_currency_change':
      return no('a request must be decided by a different owner or by the Aegis team (in this preview you are the requester)');
    case 'cancel_currency_change':
      if (!pending) return no('no pending request of yours');
      pending.status = 'cancelled';
      logAudit('currency_change_cancelled', 'currency_change_requests', pending.id, {});
      return ok();
    case 'pending_currency_requests':
      return ok([]);
    case 'tenant_roster':
      return Promise.resolve({
        data: tables.tenant_members.map((m) => ({ ...m, email: m.user_id === USER.id ? USER.email : m.email, last_sign_in_at: new Date().toISOString() })),
        error: null,
      });
    case 'add_member_by_email':
      return Promise.resolve({ data: null, error: { message: 'Preview only: adding members is disabled' } });
    default:
      return Promise.resolve({ data: null, error: { message: `Preview: ${fn} not available` } });
  }
}

type AuthCb = (event: string, session: any) => void;
const listeners = new Set<AuthCb>();
let session: any = { access_token: 'preview', token_type: 'bearer', user: USER, expires_in: 3600 };
const emit = (event: string) => listeners.forEach((cb) => cb(event, session));

/** Preview stand-in for the API service: runs the same FAIR engine in the browser. */
export async function previewApi(path: string, body: unknown): Promise<unknown> {
  if (path === '/v1/cost-runs') return previewCostRun(body as Row);
  if (path !== '/v1/simulations') throw new Error('Preview: not available');
  const req = RunRequestSchema.parse(body);
  const sc = scenarios.find((x) => x.id === req.scenario_id);
  if (!sc) throw new Error('scenario not found');
  const inputs = FairInputsSchema.safeParse(sc.fair_inputs);
  if (!inputs.success) throw new Error('scenario inputs are incomplete');
  const to = tenant.base_currency;
  // Illustrative rate for the offline preview only; the real service uses the latest ECB reference rate.
  const rate = inputs.data.currency === to ? 1 : inputs.data.currency === 'EUR' ? 1.08 : 1 / 1.08;
  const source = inputs.data.currency === to ? 'same currency' : 'preview illustrative rate (not ECB)';
  const { row } = buildRunRecord({
    tenantId: TENANT, scenarioId: sc.id, userId: USER.id, inputs: inputs.data, iterations: req.iterations,
    seed: req.seed ?? newSeed(), isDemo: true,
    fx: { from: inputs.data.currency, to, rate, date: new Date().toISOString().slice(0, 10), source },
  });
  const saved = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
  tables.simulation_runs.push(saved);
  return saved;
}

function previewCostRun(body: Row) {
  const est = tables.cost_estimates.find((e) => e.id === body.estimate_id);
  if (!est) throw new Error('estimate not found');
  const items = EstimateItemsSchema.parse(est.items);
  const lines = tables.cost_lines.filter((l) => items.some((i) => i.cost_line_id === l.id)) as any[];
  const to = tenant.base_currency;
  const fx = [...new Set(lines.map((l) => l.currency))].filter((c) => c !== to)
    .map((c) => ({ from: c, to, rate: c === 'EUR' ? 1.08 : 1 / 1.08, date: new Date().toISOString().slice(0, 10), source: 'preview illustrative rate (not ECB)' }));
  const actualsCount: Record<string, number> = {};
  for (const a of tables.cost_actuals) actualsCount[a.cost_line_id] = (actualsCount[a.cost_line_id] ?? 0) + 1;
  const { row } = buildCostRunRecord({
    tenantId: TENANT, estimateId: est.id, userId: USER.id, items, lines, reporting: to, fx: fx as any, actualsCount,
    iterations: Number(body.iterations ?? 10000), seed: newSeed(), isDemo: true,
  });
  const saved = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
  tables.cost_estimate_runs.push(saved);
  return saved;
}

export const previewClient = {
  from: (table: string) => new Query(table),
  rpc,
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    getUser: async () => ({ data: { user: session?.user ?? null }, error: null }),
    onAuthStateChange: (cb: AuthCb) => {
      listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
    },
    signInWithPassword: async () => {
      session = { access_token: 'preview', token_type: 'bearer', user: USER, expires_in: 3600 };
      emit('SIGNED_IN');
      return { data: { session }, error: null };
    },
    signOut: async () => {
      session = null;
      emit('SIGNED_OUT');
      return { error: null };
    },
    resetPasswordForEmail: async () => ({ data: {}, error: null }),
    updateUser: async () => ({ data: { user: USER }, error: null }),
  },
};
