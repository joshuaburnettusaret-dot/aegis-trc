/**
 * Model A parameter governance helpers, shared by the API (validation) and the Configuration screen (editing, diffs).
 * A parameter set is edited as a flat list of numeric leaves addressed by dotted path; the version is assigned by the server.
 */
import { ModelParamsSchema, type ModelParams } from './modelA';

export interface ParamLeaf { path: string; group: ParamGroup; label: string; value: number; unit: string }
export type ParamGroup = 'frequency' | 'vulnerability' | 'loss' | 'learning';

export const GROUP_LABEL: Record<ParamGroup, string> = {
  frequency: 'Threat event frequency (starting estimate per asset class)',
  vulnerability: 'Chance a threat becomes a loss (starting estimate per control)',
  loss: 'Loss size',
  learning: 'How fast telemetry overrides the starting estimates',
};

const NAMES: Record<string, string> = {
  EXT_WEB: 'Internet-facing web apps', EXT_NET: 'Internet-facing network', IDENTITY_INFRA: 'Identity infrastructure',
  DATA_STORE: 'Data stores', OT_ICS: 'OT / industrial control', CLOUD_WORKLOAD: 'Cloud workloads', INT_SERVER: 'Internal servers',
  INT_ENDPOINT: 'Workstations and laptops', EDR_COVERED: 'EDR/XDR covered', SEGMENTED: 'Network-segmented',
  PATCH_MANAGED: 'Patch-managed', COMPENSATING_CONTROL: 'Compensating control only', UNMANAGED: 'Unmanaged',
  LEGACY_UNSUPPORTED: 'Legacy / unsupported',
};
const pretty = (k: string) => NAMES[k] ?? k.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

const FIXED: Record<string, { group: ParamGroup; label: string; unit: string }> = {
  'tier1.tefStrength': { group: 'frequency', label: 'Weight of the starting estimate', unit: 'asset-years' },
  'tier1.vulnStrength': { group: 'vulnerability', label: 'Weight of the starting estimate', unit: 'observations' },
  'loss.primaryShareOfValue.low': { group: 'loss', label: 'Direct loss, low end (90% range)', unit: 'share of asset value' },
  'loss.primaryShareOfValue.high': { group: 'loss', label: 'Direct loss, high end (90% range)', unit: 'share of asset value' },
  'loss.secondaryShareOfValue.low': { group: 'loss', label: 'Secondary loss, low end (90% range)', unit: 'share of asset value' },
  'loss.secondaryShareOfValue.high': { group: 'loss', label: 'Secondary loss, high end (90% range)', unit: 'share of asset value' },
  'loss.defaultValue.critical': { group: 'loss', label: 'Asset value when unknown: critical', unit: 'reporting currency' },
  'loss.defaultValue.high': { group: 'loss', label: 'Asset value when unknown: high', unit: 'reporting currency' },
  'loss.defaultValue.medium': { group: 'loss', label: 'Asset value when unknown: medium', unit: 'reporting currency' },
  'loss.defaultValue.low': { group: 'loss', label: 'Asset value when unknown: low', unit: 'reporting currency' },
  'exploitIntel.epssThreshold': { group: 'vulnerability', label: 'Counts as likely exploited at EPSS of', unit: 'probability' },
  'loss.external.credibilityK': { group: 'loss', label: 'Public breach data: credibility constant (k)', unit: 'incidents' },
  'loss.external.maxWeight': { group: 'loss', label: 'Public breach data: maximum weight (0 = off)', unit: 'probability' },
  'loss.external.minEvents': { group: 'loss', label: 'Public breach data: fewest matching incidents', unit: 'incidents' },
  'loss.customer.priorStrength': { group: 'loss', label: 'Own incident losses: starting range counts as', unit: 'incidents' },
  'nFull.tef': { group: 'learning', label: 'Full confidence after (threat events)', unit: 'pseudo-observations' },
  'nFull.vuln': { group: 'learning', label: 'Full confidence after (findings)', unit: 'pseudo-observations' },
  'nFull.loss': { group: 'learning', label: 'Full confidence after (loss events)', unit: 'pseudo-observations' },
  dedupWindowMinutes: { group: 'learning', label: 'Merge duplicate detections within', unit: 'minutes' },
  tefWindowDays: { group: 'learning', label: 'Threat history window', unit: 'days' },
};

function describe(path: string): { group: ParamGroup; label: string; unit: string } {
  if (FIXED[path]) return FIXED[path];
  const key = path.split('.').pop()!;
  if (path.startsWith('tier1.tefPerAssetYear.')) return { group: 'frequency', label: pretty(key), unit: 'events per asset per year' };
  if (path.startsWith('tier1.vulnByControl.')) return { group: 'vulnerability', label: pretty(key), unit: 'probability' };
  if (path.startsWith('loss.secondaryProbabilityByClass.')) {
    return { group: 'loss', label: `Chance of secondary loss: ${key === 'default' ? 'other classes' : pretty(key)}`, unit: 'probability' };
  }
  return { group: 'learning', label: path, unit: '' };
}

/** Every numeric parameter, in a stable display order. */
export function flattenParams(p: ModelParams): ParamLeaf[] {
  const out: ParamLeaf[] = [];
  const walk = (obj: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'number') out.push({ path, value: v, ...describe(path) });
      else if (v && typeof v === 'object') walk(v as Record<string, unknown>, path);
    }
  };
  const { version: _v, ...rest } = p;
  walk(rest, '');
  const order: ParamGroup[] = ['frequency', 'vulnerability', 'loss', 'learning'];
  return out.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}

/** A copy of `base` with the given leaves replaced. Unknown paths are rejected so a proposal cannot add structure. */
export function applyEdits(base: ModelParams, edits: Record<string, number>): ModelParams {
  const known = new Set(flattenParams(base).map((l) => l.path));
  const next = structuredClone(base) as unknown as Record<string, unknown>;
  for (const [path, value] of Object.entries(edits)) {
    if (!known.has(path)) throw new Error(`unknown parameter ${path}`);
    const keys = path.split('.');
    let o = next;
    for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
    o[keys[keys.length - 1]] = value;
  }
  return next as unknown as ModelParams;
}

export interface ParamChange { path: string; label: string; group: ParamGroup; unit: string; from: number | null; to: number | null }

export function diffParams(from: ModelParams, to: ModelParams): ParamChange[] {
  const a = new Map(flattenParams(from).map((l) => [l.path, l]));
  const out: ParamChange[] = [];
  for (const l of flattenParams(to)) {
    const prev = a.get(l.path);
    if (!prev || prev.value !== l.value) out.push({ ...l, from: prev?.value ?? null, to: l.value });
    a.delete(l.path);
  }
  for (const l of a.values()) out.push({ ...l, from: l.value, to: null });
  return out;
}

/**
 * Checks a proposed set beyond the schema: same structure as the set it replaces, ranges that are ordered and plausible.
 * Returns a list of problems (empty when valid).
 */
export function validateProposal(proposed: unknown, base: ModelParams): { params?: ModelParams; problems: string[] } {
  const parsed = ModelParamsSchema.safeParse(proposed);
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) };
  const p = parsed.data;
  const problems: string[] = [];
  const baseKeys = flattenParams(base).map((l) => l.path).sort().join('|');
  if (flattenParams(p).map((l) => l.path).sort().join('|') !== baseKeys) problems.push('parameters must match the current set (no added or removed keys)');
  for (const l of flattenParams(p)) {
    if (!Number.isFinite(l.value) || l.value < 0) problems.push(`${l.label}: must be a non-negative number`);
    if (l.unit === 'probability' && l.value > 1) problems.push(`${l.label}: must be between 0 and 1`);
  }
  for (const k of ['primaryShareOfValue', 'secondaryShareOfValue'] as const) {
    const r = p.loss[k];
    if (!(r.low > 0 && r.low < r.high)) problems.push(`loss.${k}: low must be above 0 and below high`);
    if (r.high > 10) problems.push(`loss.${k}: high above 10x asset value is implausible`);
  }
  const dv = p.loss.defaultValue;
  if (!(dv.critical >= dv.high && dv.high >= dv.medium && dv.medium >= dv.low && dv.low > 0)) {
    problems.push('asset values when unknown must be positive and ordered critical ≥ high ≥ medium ≥ low');
  }
  if (p.tefWindowDays < 30 || p.tefWindowDays > 3650) problems.push('threat history window must be 30 to 3650 days');
  if (p.dedupWindowMinutes > 1440) problems.push('duplicate merge window must be at most 1440 minutes');
  return problems.length ? { problems } : { params: p, problems };
}
