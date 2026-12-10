/**
 * Risk recomputation: telemetry in the database -> Model A posteriors -> portfolio Monte Carlo -> risk_runs.
 * Runs with the service role after the caller has been authorised (or on the scheduler).
 */
import type { Postgrest } from './postgrest';
import { latestRate } from './fx';
import {
  assetRisks, computePosteriors, DEFAULT_MODEL_PARAMS, headlineConfidence, MODEL_VERSION, ModelAsset, ModelFinding,
  ModelParams, ModelParamsSchema, ModelTefEvent, simulatePortfolio,
} from '../src/engine/modelA';
import { CROSSWALK_VERSION } from '../src/engine/crosswalk';
import { enrichFinding } from '../src/engine/exploitIntel';
import { sizeGroup, type ExternalLossLibrary } from '../src/engine/externalLoss';
import vcdb from '../reference/vcdb/losses.json';

const VCDB_LOSSES = vcdb as unknown as ExternalLossLibrary;
import { intelProvenance, loadIntel } from './threatIntel';
import { ENGINE_VERSION } from '../src/engine/fair';
import { newSeed } from '../src/engine/random';

type Currency = 'USD' | 'EUR';
const PAGE = 1000;

/** Every row of a (service-role) query: the first page tells the total, the rest load four at a time. Needs a stable `order`. */
async function all<T>(db: Postgrest, path: string): Promise<T[]> {
  const sep = path.includes('?') ? '&' : '?';
  const first = await db.requestCounted<T[]>(`${path}${sep}limit=${PAGE}&offset=0`);
  const out: T[] = [...first.rows];
  if (first.rows.length < PAGE) return out;
  if (first.total == null) {
    for (let offset = PAGE; ; offset += PAGE) {
      const rows = await db.request<T[]>(`${path}${sep}limit=${PAGE}&offset=${offset}`);
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  }
  const offsets: number[] = [];
  for (let o = PAGE; o < first.total; o += PAGE) offsets.push(o);
  for (let i = 0; i < offsets.length; i += 4) {
    const pages = await Promise.all(offsets.slice(i, i + 4).map((o) => db.request<T[]>(`${path}${sep}limit=${PAGE}&offset=${o}`)));
    for (const rows of pages) out.push(...rows);
  }
  return out;
}

/**
 * The parameter set in force for a tenant: its approved set, else the platform working default.
 * Proposals never take effect until a second person approves them (migration 107).
 */
export async function loadParams(db: Postgrest, tenantId: string): Promise<ModelParams> {
  const rows = await db.request<Array<{ params: unknown }>>(
    `/model_parameters?or=(and(tenant_id.eq.${tenantId},status.eq.approved),and(tenant_id.is.null,status.eq.working_default))`
    + '&order=tenant_id.nullslast,created_at.desc&limit=1&select=params');
  const parsed = rows[0] ? ModelParamsSchema.safeParse(rows[0].params) : null;
  return parsed?.success ? parsed.data : DEFAULT_MODEL_PARAMS;
}

/** Makes sure the platform default parameter set is recorded, so runs can cite a stored version. */
export async function ensureDefaultParams(db: Postgrest) {
  await db.request('/model_parameters?on_conflict=tenant_id,version', {
    method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
    body: [{ tenant_id: null, version: DEFAULT_MODEL_PARAMS.version, params: DEFAULT_MODEL_PARAMS, status: 'working_default',
      notes: 'Design package working defaults (GRL 1-4, 11-13); pending CIO/CISO review.' }],
  });
}

export class RiskError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

type StoredRun = NonNullable<Awaited<ReturnType<typeof storeRun>>>;
/**
 * One recalculation per organisation at a time. Callers that arrive while one is running share the next
 * one, which starts when it finishes and so sees all of their data. Under load this turns N concurrent
 * imports into at most two runs instead of N.
 */
const running = new Map<string, Promise<StoredRun | null>>();
const queued = new Map<string, Promise<StoredRun | null>>();

export function recomputeRisk(db: Postgrest, tenantId: string, trigger: 'ingest' | 'manual' | 'schedule', userId: string | null): Promise<StoredRun | null> {
  const waiting = queued.get(tenantId);
  if (waiting) return waiting;
  const current = running.get(tenantId);
  const start = () => {
    queued.delete(tenantId);
    const p = storeRun(db, tenantId, trigger, userId).finally(() => { if (running.get(tenantId) === p) running.delete(tenantId); });
    running.set(tenantId, p);
    return p;
  };
  if (!current) return start();
  const next = current.catch(() => null).then(start);
  queued.set(tenantId, next);
  return next;
}

async function storeRun(db: Postgrest, tenantId: string, trigger: 'ingest' | 'manual' | 'schedule', userId: string | null) {
  const row = await computeRisk(db, tenantId, trigger, userId);
  if (!row) return null;
  const [saved] = await db.request<Array<{ id: string; created_at: string }>>('/risk_runs?select=id,created_at', {
    method: 'POST', prefer: 'return=representation', body: row,
  });
  return { id: saved.id, created_at: saved.created_at, ...row };
}

/** Runs Model A and the simulation for a tenant without storing anything. `override` evaluates a proposed parameter set. */
export async function computeRisk(
  db: Postgrest, tenantId: string, trigger: 'ingest' | 'manual' | 'schedule', userId: string | null, override?: ModelParams, fixedSeed?: number,
) {
  const [tenant] = await db.request<Array<{ base_currency: Currency; is_demo: boolean; industry_naics: string | null; employee_band: string | null }>>(
    `/tenants?id=eq.${tenantId}&select=base_currency,is_demo,industry_naics,employee_band`);
  if (!tenant) throw new RiskError(404, 'organisation not found');
  const reporting = tenant.base_currency;
  const params = override ?? await loadParams(db, tenantId);

  const since = new Date(Date.now() - params.tefWindowDays * 86_400_000).toISOString();
  // The four tenant tables load side by side.
  const findingsP = all<ModelFinding & { cvss: string | null; entity_id: string; source_system: string; first_seen_at: string; exploit_available: boolean }>(
    db, `/findings?tenant_id=eq.${tenantId}&select=id,asset_id,entity_id,cve,title,canonical_tier,control_outcome,status,cvss,exploit_available,source_system,first_seen_at&order=id`);
  const tefP = all<{ entity_id: string; asset_id: string | null; bucket_key: string; occurred_at: string }>(db,
    `/canonical_events?tenant_id=eq.${tenantId}&event_type=eq.TEF&canonical_tier=in.(Critical,High)&occurred_at=gte.${since}&select=entity_id,asset_id,bucket_key,occurred_at&order=id`);
  const lossP = all<{ asset_class: string; primary_amount: string; secondary_amount: string; currency: Currency }>(
    db, `/loss_events?tenant_id=eq.${tenantId}&select=asset_class,primary_amount,secondary_amount,currency&order=id`);
  // Avoid unhandled rejections if the asset load fails first.
  for (const p of [findingsP, tefP, lossP]) p.catch(() => undefined);
  const rawAssets = await all<{
    id: string; entity_id: string; name: string; asset_class: string; primary_control: string; criticality: ModelAsset['criticality'];
    value_estimate: string | null; value_currency: Currency | null; last_scanned_at: string | null;
  }>(db, `/assets?tenant_id=eq.${tenantId}&select=id,entity_id,name,asset_class,primary_control,criticality,value_estimate,value_currency,last_scanned_at&order=id`);
  if (rawAssets.length === 0) return null;

  const rates = new Map<string, number>([[reporting, 1]]);
  for (const cur of new Set(rawAssets.map((a) => a.value_currency ?? reporting))) {
    if (rates.has(cur)) continue;
    const q = await latestRate(db, cur, reporting);
    if (!q) throw new RiskError(503, `no ${cur}/${reporting} exchange rate available yet`);
    rates.set(cur, q.rate);
  }
  const assets: ModelAsset[] = rawAssets.map((a) => ({
    id: a.id, entity_id: a.entity_id, name: a.name, asset_class: a.asset_class, primary_control: a.primary_control, criticality: a.criticality,
    value: a.value_estimate == null ? null : Number(a.value_estimate) * (rates.get(a.value_currency ?? reporting) ?? 1),
    scanned: !!a.last_scanned_at,
  }));
  const assetById = new Map(assets.map((a) => [a.id, a]));

  const findingRows = await findingsP;
  // Public exploitation evidence (CISA KEV, FIRST EPSS) applied at compute time, so catalogue updates take effect without re-ingest.
  const intel = await loadIntel(db, findingRows.filter((f) => f.status === 'open' && f.cve).map((f) => f.cve!));
  const findings = findingRows.map((f) => enrichFinding({ ...f, cvss: f.cvss == null ? null : Number(f.cvss) },
    f.cve ? intel.get(f.cve.toUpperCase()) : undefined, params.exploitIntel.epssThreshold));

  const tefRows = await tefP;
  const tefEvents: ModelTefEvent[] = tefRows.map((e) => {
    const a = e.asset_id ? assetById.get(e.asset_id) : undefined;
    const [cls, ctl] = e.bucket_key.split(':');
    return { entity_id: e.entity_id, asset_class: a?.asset_class ?? cls, primary_control: a?.primary_control ?? ctl, occurred_at: e.occurred_at };
  });

  // Exposure starts when detection telemetry started for each entity.
  const observedSince: Record<string, string> = {};
  await Promise.all([...new Set(assets.map((a) => a.entity_id))].map(async (id) => {
    const first = await db.request<Array<{ occurred_at: string }>>(
      `/canonical_events?tenant_id=eq.${tenantId}&entity_id=eq.${id}&event_type=eq.TEF&select=occurred_at&order=occurred_at.asc&limit=1`);
    if (first[0]) observedSince[id] = first[0].occurred_at;
  }));
  // Public breach-loss evidence (VCDB, 2025 USD) needs a USD rate into the reporting currency; without one it is left out.
  const usd = await latestRate(db, 'USD', reporting);
  const external = usd ? { lib: VCDB_LOSSES, profile: { industry: tenant.industry_naics, size: sizeGroup(tenant.employee_band) }, usdRate: usd.rate } : undefined;
  // The organisation's own incident losses (ITSM / finance), converted to the reporting currency.
  const lossRows = await lossP;
  const customerLosses = [];
  for (const l of lossRows) {
    if (!rates.has(l.currency)) {
      const q = await latestRate(db, l.currency, reporting);
      if (!q) throw new RiskError(503, `no ${l.currency}/${reporting} exchange rate available yet`);
      rates.set(l.currency, q.rate);
    }
    const rate = rates.get(l.currency)!;
    customerLosses.push({ asset_class: l.asset_class, primary: Number(l.primary_amount) * rate, secondary: Number(l.secondary_amount) * rate });
  }
  const buckets = computePosteriors({ assets, findings, tefEvents, params, valueScale: 1, observedSince, external, customerLosses });
  const seed = fixedSeed ?? newSeed();
  const sim = simulatePortfolio(buckets, 20000, seed);
  if (!sim) return null;
  const entityIds = [...new Set(buckets.map((b) => b.entity_id))];
  const entities = entityIds.map((id) => {
    const s = simulatePortfolio(buckets.filter((b) => b.entity_id === id), 10000, seed)!;
    return { entity_id: id, p10: s.p10, p50: s.p50, p90: s.p90, mean: s.mean, buckets: buckets.filter((b) => b.entity_id === id).length };
  });
  const risks = assetRisks(buckets, assets, findings, params, 1);
  const open = findings.filter((f) => f.status === 'open');
  const assetsOut = risks.slice(0, 1000).map((r) => ({ ...r, name: assetById.get(r.asset_id)?.name ?? '' }));
  const reductionByAsset = new Map(risks.map((r) => [r.asset_id, r]));
  const findingsOut = open
    .map((f) => {
      const r = reductionByAsset.get(f.asset_id);
      const share = f.control_outcome === 'failed' && r && r.failedFindings > 0 ? r.reductionIfRemediated / r.failedFindings : 0;
      return { id: f.id, asset_id: f.asset_id, asset_name: assetById.get(f.asset_id)?.name ?? '', cve: f.cve, title: f.title, first_seen_at: f.first_seen_at,
        canonical_tier: f.canonical_tier, control_outcome: f.control_outcome, cvss: f.cvss, riskShare: share,
        exploit_basis: f.exploit_basis, kev: f.kev, kev_ransomware: f.kev_ransomware, epss: f.epss };
    })
    .sort((a, b) => b.riskShare - a.riskShare || (b.cvss ?? 0) - (a.cvss ?? 0))
    .slice(0, 2000);

  const round = (v: number) => Math.round(v * 100) / 100;
  const row = {
    tenant_id: tenantId, trigger, engine_version: ENGINE_VERSION, model_version: MODEL_VERSION, params_version: params.version,
    crosswalk_version: CROSSWALK_VERSION, iterations: sim.iterations, seed, currency: reporting,
    p10: round(sim.p10), p50: round(sim.p50), p90: round(sim.p90), mean: round(sim.mean),
    confidence: headlineConfidence(buckets), open_findings: open.length, is_demo: tenant.is_demo, created_by: userId,
    results: {
      p95: sim.p95, p99: sim.p99, probNoLoss: sim.probNoLoss, exceedance: sim.exceedance, durationMs: sim.durationMs,
      fx: [...rates.entries()].filter(([c]) => c !== reporting).map(([from, rate]) => ({ from, to: reporting, rate })),
      buckets, entities, assets: assetsOut, findings: findingsOut,
      failedFindings: open.filter((f) => f.control_outcome === 'failed').length,
      exploitIntel: { ...(await intelProvenance(db)), epssThreshold: params.exploitIntel.epssThreshold,
        kevFindings: open.filter((f) => f.kev).length, epssFindings: open.filter((f) => f.exploit_basis === 'epss').length },
      customerLoss: { incidents: lossRows.length, bucketsUsing: buckets.filter((b) => b.loss.customer).length },
      externalLoss: {
        source: VCDB_LOSSES.source, license: VCDB_LOSSES.license, attribution: VCDB_LOSSES.attribution, sourceDate: VCDB_LOSSES.source_date,
        priceYear: VCDB_LOSSES.price_year, used: !!external && params.loss.external.maxWeight > 0, usdRate: usd?.rate ?? null,
        profile: external?.profile ?? null,
        bucketsUsing: buckets.filter((b) => b.loss.external).length,
      },
      assetsTotal: assets.length, assetsScanned: assets.filter((a) => a.scanned).length, tefEvents: tefEvents.length,
    },
  };
  return row;
}
