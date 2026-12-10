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
import { assetRisks, computePosteriors, DEFAULT_MODEL_PARAMS, headlineConfidence, MODEL_VERSION, simulatePortfolio, type ModelParams } from '@/engine/modelA';
import { validateProposal } from '@/engine/paramGovernance';
import { sizeGroup, type ExternalLossLibrary } from '@/engine/externalLoss';
import vcdb from '../../reference/vcdb/losses.json';

const VCDB_LOSSES = vcdb as unknown as ExternalLossLibrary;
import { controlOutcome, CROSSWALK_VERSION, toCanonicalTier } from '@/engine/crosswalk';
import { ENGINE_VERSION } from '@/engine/fair';
import { IngestRequest } from '@/engine/ingestSchema';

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

const tenant: Row = { id: TENANT, name: 'Demo Country Portfolio', slug: 'demo-portfolio', is_demo: true, base_currency: 'EUR', rollout_status: 'onboarding', industry_naics: null, employee_band: null,
  deletion_due_at: null, retention_events_days: 730, retention_findings_days: 730, retention_runs_days: 730 };

const finding = (n: number, ref: string, cve: string | null, title: string, cvss: number | null, native: string | null, exploit: boolean) => {
  const a = A(ref);
  const { tier } = toCanonicalTier({ cvss, native_severity: native, exploit_available: exploit });
  a.last_scanned_at = iso(day);
  return {
    id: id('6', n), tenant_id: TENANT, entity_id: a.entity_id, asset_id: a.id, source_system: 'Vulnerability scanner (demo)',
    finding_ref: `demo-f-${n}`, cve, title, cvss, native_severity: native, exploit_available: exploit, canonical_tier: tier,
    control_outcome: controlOutcome(tier, exploit), crosswalk_version: CROSSWALK_VERSION, status: 'open',
    first_seen_at: iso(12 * day), last_seen_at: iso(day), resolved_at: null, is_demo: true,
  };
};
const findings: Row[] = [
  finding(1, 'mof-001', 'CVE-2025-00001', 'Demo: deserialisation flaw in portal framework', 9.8, null, true),
  finding(2, 'mof-003', 'CVE-2025-00002', 'Demo: VPN appliance firmware flaw', 8.6, null, true),
  finding(3, 'nhif-001', null, 'Demo: unsupported operating system, no patch path', null, 'Critical', true),
  finding(4, 'nhif-003', 'CVE-2025-00003', 'Demo: outdated web server component', 7.5, null, false),
  finding(5, 'nhif-002', null, 'Demo: weak TLS configuration', 5.3, null, false),
];
for (const ref of ['mof-002', 'mof-004', 'mof-005', 'tax-001', 'tax-002']) A(ref).last_scanned_at = iso(day);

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
  findings,
  risk_runs: [],
  loss_events: [],
  model_parameters: [{ id: id('5', 1), tenant_id: null, version: DEFAULT_MODEL_PARAMS.version, params: DEFAULT_MODEL_PARAMS, status: 'working_default', notes: 'Design package working defaults; pending CIO/CISO review.', created_at: iso(30 * day) }],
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
  /** PostgREST or-filters are not interpreted offline; the preview holds only the demo tenant's rows anyway. */
  or(_expr: string) { return this; }
  gte(col: string, val: unknown) { this.filters.push((r) => String(r[col]) >= String(val)); return this; }
  lte(col: string, val: unknown) { this.filters.push((r) => String(r[col]) <= String(val)); return this; }
  in(col: string, vals: unknown[]) { this.filters.push((r) => vals.includes(r[col])); return this; }
  order(col: string, opts?: { ascending?: boolean }) { this.sort = { col, asc: opts?.ascending !== false }; return this; }
  limit(n: number) { this.max = n; return this; }
  /** The preview holds a few dozen rows: one page is always the whole list. */
  range(from: number, to: number) { this.max = from === 0 ? to + 1 : 0; return this; }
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
        base_currency: tenant.base_currency, rollout_status: tenant.rollout_status, deletion_due_at: tenant.deletion_due_at,
        retention_events_days: tenant.retention_events_days, retention_findings_days: tenant.retention_findings_days,
        retention_runs_days: tenant.retention_runs_days }]);
    case 'set_reporting_currency':
      if (tenant.rollout_status !== 'onboarding') return no('rollout is complete: submit a currency change request for approval');
      logAudit('update', 'tenants', TENANT, { base_currency: { from: tenant.base_currency, to: args.p_currency } });
      tenant.base_currency = args.p_currency;
      return ok();
    case 'set_organisation_profile':
      tenant.industry_naics = args.p_industry || null;
      tenant.employee_band = args.p_band || null;
      logAudit('update', 'tenants', TENANT, { industry_naics: tenant.industry_naics, employee_band: tenant.employee_band });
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
    case 'pending_parameter_proposals':
      return ok([]);
    case 'cancel_model_parameters': {
      const p = tables.model_parameters.find((r) => r.id === args.p_id && r.status === 'proposed' && r.created_by === USER.id);
      if (!p) return no('no pending proposal of yours');
      Object.assign(p, { status: 'cancelled', decided_by: USER.id, decided_at: new Date().toISOString() });
      logAudit('model_parameters_cancelled', 'model_parameters', p.id, { version: p.version });
      return ok();
    }
    case 'tenant_roster':
      return Promise.resolve({
        data: tables.tenant_members.map((m) => ({ ...m, email: m.user_id === USER.id ? USER.email : m.email, last_sign_in_at: new Date().toISOString() })),
        error: null,
      });
    case 'add_member_by_email':
      return Promise.resolve({ data: null, error: { message: 'Preview only: adding members is disabled' } });
    case 'mfa_status':
      return ok([{ aal: 'aal1', required: false, required_by: [] }]);
    case 'claim_sso_membership':
    case 'platform_tenants':
      return ok([]);
    case 'events_by_tier': {
      const c: Record<string, number> = {};
      for (const e of tables.canonical_events) if (String(e.occurred_at) >= String(args.p_since)) c[e.canonical_tier] = (c[e.canonical_tier] ?? 0) + 1;
      return ok(Object.entries(c).map(([tier, events]) => ({ tier, events })));
    }
    case 'security_debt_counts': {
      const open = tables.findings.filter((f) => f.status === 'open');
      const ageOf = (f: Row) => Math.max(0, Math.floor((Date.now() - new Date(f.first_seen_at).getTime()) / 86400000));
      const due: Record<string, number> = { Critical: args.p_critical, High: args.p_high, Medium: args.p_medium, Low: args.p_low };
      const n = (pred: (a: number, f: Row) => boolean) => open.filter((f) => pred(ageOf(f), f)).length;
      return ok([{ total: open.length, age_30: n((a) => a <= 30), age_90: n((a) => a > 30 && a <= 90), age_180: n((a) => a > 90 && a <= 180),
        age_over: n((a) => a > 180), overdue: n((a, f) => a > (due[f.canonical_tier] ?? args.p_low)) }]);
    }
    case 'set_retention':
      tenant.retention_events_days = args.p_events;
      tenant.retention_findings_days = args.p_findings;
      tenant.retention_runs_days = args.p_runs;
      logAudit('retention_changed', 'tenants', TENANT, { events_days: args.p_events, findings_days: args.p_findings, runs_days: args.p_runs });
      return ok();
    case 'request_tenant_deletion': {
      if (args.p_confirm_name !== tenant.name) return no('type the organisation name exactly to confirm');
      tenant.deletion_due_at = new Date(Date.now() + 14 * 86400000).toISOString();
      logAudit('deletion_requested', 'tenants', TENANT, { due_at: tenant.deletion_due_at });
      return ok(tenant.deletion_due_at);
    }
    case 'cancel_tenant_deletion':
      if (!tenant.deletion_due_at) return no('no deletion is scheduled');
      tenant.deletion_due_at = null;
      logAudit('deletion_cancelled', 'tenants', TENANT, {});
      return ok();
    case 'set_require_mfa':
      return Promise.resolve({ data: null, error: { message: 'Preview only: two-factor sign-in needs the real service' } });
    default:
      return Promise.resolve({ data: null, error: { message: `Preview: ${fn} not available` } });
  }
}

type AuthCb = (event: string, session: any) => void;
const listeners = new Set<AuthCb>();
let session: any = { access_token: 'preview', token_type: 'bearer', user: USER, expires_in: 3600 };
const emit = (event: string) => listeners.forEach((cb) => cb(event, session));

/** Preview stand-in for the API service: runs the same FAIR engine in the browser. */
/** Preview stand-in for server/risk.ts: same engine, in-memory demo telemetry. */
function previewRisk(trigger: 'ingest' | 'manual' | 'schedule', override?: ModelParams, fixedSeed?: number, store = true) {
  const assetsM = tables.assets.map((a) => ({ id: a.id, entity_id: a.entity_id, name: a.name, asset_class: a.asset_class,
    primary_control: a.primary_control, criticality: a.criticality, value: a.value_estimate ?? null, scanned: !!a.last_scanned_at }));
  const byId = new Map(assetsM.map((a) => [a.id, a]));
  const fs = tables.findings.map((f) => ({ id: f.id, asset_id: f.asset_id, cve: f.cve, title: f.title, canonical_tier: f.canonical_tier,
    control_outcome: f.control_outcome, status: f.status, cvss: f.cvss, first_seen_at: f.first_seen_at }));
  const tef = tables.canonical_events.filter((e) => e.event_type === 'TEF' && (e.canonical_tier === 'Critical' || e.canonical_tier === 'High'))
    .map((e) => { const a = byId.get(e.asset_id); const [c, k] = e.bucket_key.split(':'); return { entity_id: e.entity_id, asset_class: a?.asset_class ?? c, primary_control: a?.primary_control ?? k, occurred_at: e.occurred_at }; });
  const P = override ?? previewParamsInForce();
  // Illustrative USD/EUR rate for the offline preview only (the server uses the latest ECB rate).
  const usdRate = tenant.base_currency === 'USD' ? 1 : 1 / 1.08;
  const external = { lib: VCDB_LOSSES, profile: { industry: tenant.industry_naics, size: sizeGroup(tenant.employee_band) }, usdRate };
  const toReporting = (amount: number, cur: string) => (cur === tenant.base_currency ? amount : cur === 'USD' ? amount * usdRate : amount / usdRate);
  const customerLosses = tables.loss_events.map((l) => ({ asset_class: l.asset_class, primary: toReporting(Number(l.primary_amount), l.currency),
    secondary: toReporting(Number(l.secondary_amount), l.currency) }));
  const buckets = computePosteriors({ assets: assetsM, findings: fs, tefEvents: tef, params: P, valueScale: 1, external, customerLosses });
  const seed = fixedSeed ?? newSeed();
  const sim = simulatePortfolio(buckets, 20000, seed)!;
  const risks = assetRisks(buckets, assetsM, fs, P, 1);
  const red = new Map(risks.map((r) => [r.asset_id, r]));
  const open = fs.filter((f) => f.status === 'open');
  const run = {
    id: crypto.randomUUID(), tenant_id: TENANT, trigger, engine_version: ENGINE_VERSION, model_version: MODEL_VERSION, params_version: P.version,
    crosswalk_version: CROSSWALK_VERSION, iterations: sim.iterations, seed, currency: tenant.base_currency,
    p10: sim.p10, p50: sim.p50, p90: sim.p90, mean: sim.mean, confidence: headlineConfidence(buckets), open_findings: open.length, is_demo: true,
    created_by: USER.id, created_at: new Date().toISOString(),
    results: {
      p95: sim.p95, p99: sim.p99, probNoLoss: sim.probNoLoss, exceedance: sim.exceedance, durationMs: sim.durationMs, buckets,
      entities: [...new Set(buckets.map((b) => b.entity_id))].map((eid) => {
        const s2 = simulatePortfolio(buckets.filter((b) => b.entity_id === eid), 10000, seed)!;
        return { entity_id: eid, p10: s2.p10, p50: s2.p50, p90: s2.p90, mean: s2.mean, buckets: buckets.filter((b) => b.entity_id === eid).length };
      }),
      assets: risks.map((r) => ({ ...r, name: byId.get(r.asset_id)?.name ?? '' })),
      findings: open.map((f) => {
        const r = red.get(f.asset_id);
        return { id: f.id, asset_id: f.asset_id, asset_name: byId.get(f.asset_id)?.name ?? '', cve: f.cve, title: f.title, canonical_tier: f.canonical_tier, first_seen_at: f.first_seen_at,
          control_outcome: f.control_outcome, cvss: f.cvss, riskShare: f.control_outcome === 'failed' && r?.failedFindings ? r.reductionIfRemediated / r.failedFindings : 0 };
      }).sort((x, y) => y.riskShare - x.riskShare),
      failedFindings: open.filter((f) => f.control_outcome === 'failed').length,
      externalLoss: { source: VCDB_LOSSES.source, license: VCDB_LOSSES.license, attribution: VCDB_LOSSES.attribution, sourceDate: VCDB_LOSSES.source_date,
        priceYear: VCDB_LOSSES.price_year, used: P.loss.external.maxWeight > 0, usdRate, profile: external.profile,
        bucketsUsing: buckets.filter((b) => b.loss.external).length },
      assetsTotal: assetsM.length, assetsScanned: assetsM.filter((a) => a.scanned).length, tefEvents: tef.length,
    },
  };
  if (store) tables.risk_runs.push(run);
  return run;
}

function previewParamsInForce(): ModelParams {
  const approved = tables.model_parameters.find((r) => r.tenant_id === TENANT && r.status === 'approved');
  return (approved?.params as ModelParams) ?? DEFAULT_MODEL_PARAMS;
}

/** Preview stand-in for the parameter governance API: proposals are stored in memory; approval needs a second person. */
function previewParams(path: string, body: Row) {
  if (path === '/v1/model-parameters') {
    if (tables.model_parameters.some((r) => r.tenant_id === TENANT && r.status === 'proposed')) throw new Error('a proposal is already waiting for a decision');
    const base = previewParamsInForce();
    const count = tables.model_parameters.filter((r) => r.tenant_id === TENANT).length;
    const version = `params-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${count + 1}`;
    const checked = validateProposal({ ...(body.params as Row), version }, base);
    if (!checked.params) throw new Error(`parameter set is not valid: ${checked.problems.slice(0, 3).join('; ')}`);
    const row = { id: crypto.randomUUID(), tenant_id: TENANT, version, params: checked.params, status: 'proposed', notes: body.reason,
      based_on: base.version, created_by: USER.id, created_at: new Date().toISOString(), decided_by: null, decided_at: null, decision_note: null };
    tables.model_parameters.push(row);
    logAudit('model_parameters_proposed', 'model_parameters', row.id, { version, based_on: base.version });
    return row;
  }
  const m = /^\/v1\/model-parameters\/([^/]+)\/(preview|decide)$/.exec(path);
  const row = m && tables.model_parameters.find((r) => r.id === m[1]);
  if (!m || !row) throw new Error('Preview: not available');
  if (m[2] === 'decide') throw new Error('a proposal must be decided by someone other than its author (in this preview you are the author)');
  const seed = newSeed();
  const pick = (r: Row) => ({ params_version: r.params_version, currency: r.currency, p10: r.p10, p50: r.p50, p90: r.p90, mean: r.mean, confidence: r.confidence });
  return { current: pick(previewRisk('manual', undefined, seed, false)), proposed: pick(previewRisk('manual', row.params as ModelParams, seed, false)) };
}

function previewIngest(body: unknown) {
  const parsed = IngestRequest.parse(body);
  if (parsed.kind === 'inventory') throw new Error('Preview: inventory imports need the deployed server');
  if (parsed.kind === 'loss') {
    let n = 0;
    for (const r of parsed.records) {
      const a = r.asset_ref ? tables.assets.find((x) => x.external_ref === r.asset_ref) : undefined;
      const cls = a?.asset_class ?? r.asset_class;
      if (!cls) continue;
      const row = { tenant_id: TENANT, entity_id: parsed.entity_id, asset_id: a?.id ?? null, asset_class: cls, source_system: parsed.source_system,
        loss_ref: r.loss_id, title: r.title ?? null, occurred_at: r.occurred_at.slice(0, 10), primary_amount: r.primary_amount,
        secondary_amount: r.secondary_amount ?? 0, currency: r.currency, is_demo: true, created_at: new Date().toISOString() };
      const i = tables.loss_events.findIndex((x) => x.source_system === row.source_system && x.loss_ref === row.loss_ref);
      if (i >= 0) Object.assign(tables.loss_events[i], row); else tables.loss_events.push({ id: crypto.randomUUID(), ...row });
      n++;
    }
    logAudit('ingest', 'loss_batch', parsed.entity_id, { losses: n });
    const run = previewRisk('ingest');
    return { kind: 'loss', records: parsed.records.length, losses: n, events: 0, duplicates: 0, assets_created: 0,
      risk: { p50: run.p50, p90: run.p90, mean: run.mean, currency: run.currency } };
  }
  const req = parsed;
  let created = 0; let events = 0; let duplicates = 0;
  for (const r of req.records) {
    let a = tables.assets.find((x) => x.entity_id === req.entity_id && x.external_ref === r.asset_ref);
    if (!a) {
      a = { id: crypto.randomUUID(), tenant_id: TENANT, entity_id: req.entity_id, name: r.asset_name ?? r.asset_ref, external_ref: r.asset_ref,
        asset_class: r.asset_class ?? 'INT_SERVER', secondary_class: null, control_tags: r.control_tags ?? [], primary_control: weakest(r.control_tags ?? []),
        criticality: 'medium', value_estimate: null, confidence_flag: 'low', assignment_source: 'default', last_seen_at: new Date().toISOString(), created_at: new Date().toISOString() };
      tables.assets.push(a); created++;
    }
    const { tier } = toCanonicalTier(r);
    const sref = 'finding_id' in r ? r.finding_id : r.alert_id;
    if (tables.canonical_events.some((e) => e.source_system === req.source_system && e.source_ref === sref)) { duplicates++; continue; }
    events++;
    if ('finding_id' in r) {
      a.last_scanned_at = new Date().toISOString();
      const exploit = !!r.exploit_available;
      const existing = tables.findings.find((f) => f.source_system === req.source_system && f.finding_ref === r.finding_id);
      const row = { tenant_id: TENANT, entity_id: req.entity_id, asset_id: a.id, source_system: req.source_system, finding_ref: r.finding_id,
        cve: r.cve ?? null, title: r.title ?? null, cvss: r.cvss ?? null, canonical_tier: tier, control_outcome: controlOutcome(tier, exploit),
        status: r.status === 'open' ? 'open' : 'resolved', is_demo: true };
      if (existing) Object.assign(existing, row); else tables.findings.push({ id: crypto.randomUUID(), ...row });
    }
    tables.canonical_events.unshift({ id: crypto.randomUUID(), tenant_id: TENANT, entity_id: req.entity_id, asset_id: a.id,
      event_type: 'finding_id' in r ? 'Vulnerability' : 'TEF', bucket_key: `${a.asset_class}:${a.primary_control}`, canonical_tier: tier,
      payload: { summary: 'threat_signature' in r ? r.threat_signature : (r.title ?? r.cve ?? '') }, confidence_flag: 'medium', source_system: req.source_system,
      source_ref: sref, occurred_at: 'observed_at' in r ? r.observed_at : r.detected_at, is_demo: true });
  }
  const run = previewRisk('ingest');
  return { kind: req.kind, records: req.records.length, events, duplicates, assets_created: created, monitoring_only: 0, unrecognised_severity: 0, resolved: 0,
    risk: { p50: run.p50, p90: run.p90, mean: run.mean, currency: run.currency } };
}

export async function previewApi(path: string, body: unknown): Promise<unknown> {
  if (path.startsWith('/v1/model-parameters')) return previewParams(path, body as Row);
  if (path === '/v1/cost-runs') return previewCostRun(body as Row);
  if (path === '/v1/risk-runs') return previewRisk('manual');
  if (path === '/v1/ingest') return previewIngest(body);
  if (path === '/v1/invitations') throw new Error('Preview only: invitations need the real service');
  if (path === '/v1/me/delete') throw new Error('Preview only: account deletion needs the real service');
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
  const actuals = tables.cost_actuals.filter((a) => lines.some((l) => l.id === a.cost_line_id)) as any[];
  const fx = [...new Set([...lines, ...actuals].map((l) => l.currency))].filter((c) => c !== to)
    .map((c) => ({ from: c, to, rate: c === 'EUR' ? 1.08 : 1 / 1.08, date: new Date().toISOString().slice(0, 10), source: 'preview illustrative rate (not ECB)' }));
  const { row } = buildCostRunRecord({
    tenantId: TENANT, estimateId: est.id, userId: USER.id, items, lines, reporting: to, fx: fx as any, actuals,
    iterations: Number(body.iterations ?? 10000), seed: newSeed(), isDemo: true,
  });
  const saved = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
  tables.cost_estimate_runs.push(saved);
  return saved;
}

// The demo organisation starts with a computed risk register, as a connected customer would.
previewRisk('schedule');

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
    signInWithSSO: async () => ({ data: null, error: { message: 'Preview only' } }),
    // The preview has no second factor: it reports a one-factor session with no authenticators.
    mfa: {
      getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1', currentAuthenticationMethods: [] }, error: null }),
      listFactors: async () => ({ data: { all: [], totp: [], phone: [] }, error: null }),
      enroll: async () => ({ data: null, error: { message: 'Preview only: two-factor sign-in needs the real service' } }),
      challenge: async () => ({ data: null, error: { message: 'Preview only' } }),
      verify: async () => ({ data: null, error: { message: 'Preview only' } }),
      unenroll: async () => ({ data: null, error: { message: 'Preview only' } }),
    },
    updateUser: async () => ({ data: { user: USER }, error: null }),
  },
};
