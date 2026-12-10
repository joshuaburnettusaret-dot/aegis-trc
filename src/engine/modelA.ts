/**
 * Model A v1: FAIR node posteriors from customer telemetry (design package section 3; Governance Log items 1-18, 24).
 *
 * Tier 3 buckets (entity x asset class x control class) feed the Monte Carlo simulator. Each bucket's prior is the
 * posterior of its parent tier (Tier 2: same entity, same asset class for TEF / same control class for Vulnerability,
 * excluding the bucket's own data), whose strength is capped at N_full_confidence pseudo-observations; the parent's
 * prior is Tier 1 (platform working defaults). All updates are closed-form conjugate (Gamma-Poisson, Beta-Binomial).
 *
 * Loss magnitude in v1 is a working-default share of the assets' value; the Normal-Inverse-Gamma update from ITSM loss
 * events is a later step. Every default here is a working default pending SME / CIO-CISO review.
 */
import { z } from 'zod';
import { simulate, type BucketInput, type SimulationResult } from './fair';
import type { CanonicalTier } from './crosswalk';
import { blendRange, credibility, externalEvidence, type ExternalLossLibrary, type MatchLevel, type OrgProfile } from './externalLoss';

export const MODEL_VERSION = 'model-a-1.0';

export const ModelParamsSchema = z.object({
  version: z.string(),
  nFull: z.object({ tef: z.number().positive(), vuln: z.number().positive(), loss: z.number().positive() }),
  dedupWindowMinutes: z.number().positive(),
  tefWindowDays: z.number().positive(),
  tier1: z.object({
    /** Critical/High threat events per asset per year, by asset class. */
    tefPerAssetYear: z.record(z.string(), z.number().nonnegative()),
    /** Prior strength in asset-years of observation. */
    tefStrength: z.number().positive(),
    /** Chance a threat event becomes a loss event, by primary control class. */
    vulnByControl: z.record(z.string(), z.number().min(0).max(1)),
    vulnStrength: z.number().positive(),
  }),
  loss: z.object({
    /** 90% range of a single loss event, as a share of the affected asset's value. */
    primaryShareOfValue: z.object({ low: z.number().positive(), high: z.number().positive() }),
    secondaryProbabilityByClass: z.record(z.string(), z.number().min(0).max(1)),
    secondaryShareOfValue: z.object({ low: z.number().positive(), high: z.number().positive() }),
    /** Value used when an asset has no estimate, by criticality, in the reporting currency (working default). */
    defaultValue: z.object({ critical: z.number(), high: z.number(), medium: z.number(), low: z.number() }),
    /** Public breach-loss evidence (src/engine/externalLoss.ts). Sets stored before v1.2 get the working default. */
    external: z.object({
      /** Credibility constant k: public evidence weight is n / (n + k). */
      credibilityK: z.number().positive(),
      /** Upper bound on that weight; 0 switches public evidence off. */
      maxWeight: z.number().min(0).max(1),
      /** Fewest matching public incidents before a match level is used. */
      minEvents: z.number().min(2),
    }).default({ credibilityK: 20, maxWeight: 0.5, minEvents: 5 }),
    /** The organisation's own incident losses (loss_events). Sets stored before v1.3 get the working default. */
    customer: z.object({
      /** Weight of the prior range (value and public evidence) in incidents: 3 means three own incidents count as much. */
      priorStrength: z.number().positive(),
    }).default({ priorStrength: 3 }),
  }),
  /** Public exploitation evidence (src/engine/exploitIntel.ts). Sets stored before v1.1 get the working default. */
  exploitIntel: z.object({
    /** EPSS probability (next 30 days) at or above which a CVE counts as likely exploited. */
    epssThreshold: z.number().min(0).max(1),
  }).default({ epssThreshold: 0.1 }),
});
export type ModelParams = z.infer<typeof ModelParamsSchema>;

/** Working defaults. GRL 4, 13 values are from the design package; the rest are flagged for SME review. */
export const DEFAULT_MODEL_PARAMS: ModelParams = {
  version: 'params-1.3-working-default',
  nFull: { tef: 50, vuln: 100, loss: 20 },
  dedupWindowMinutes: 15,
  tefWindowDays: 365,
  tier1: {
    tefPerAssetYear: {
      EXT_WEB: 2, EXT_NET: 1.5, IDENTITY_INFRA: 1, DATA_STORE: 0.5, OT_ICS: 0.2, CLOUD_WORKLOAD: 1, INT_SERVER: 0.5, INT_ENDPOINT: 1,
    },
    tefStrength: 2,
    vulnByControl: {
      EDR_COVERED: 0.05, SEGMENTED: 0.04, PATCH_MANAGED: 0.08, COMPENSATING_CONTROL: 0.12, UNMANAGED: 0.25, LEGACY_UNSUPPORTED: 0.35,
    },
    vulnStrength: 10,
  },
  loss: {
    primaryShareOfValue: { low: 0.02, high: 0.4 },
    secondaryProbabilityByClass: { DATA_STORE: 0.3, IDENTITY_INFRA: 0.15, EXT_WEB: 0.1, default: 0.05 },
    secondaryShareOfValue: { low: 0.01, high: 0.5 },
    defaultValue: { critical: 1_000_000, high: 400_000, medium: 100_000, low: 25_000 },
    // Working defaults pending CIO/CISO review: public breaches skew large, so they never outweigh the organisation's own values.
    external: { credibilityK: 20, maxWeight: 0.5, minEvents: 5 },
    // Working default pending review: own incident costs outweigh the starting range after a handful of incidents.
    customer: { priorStrength: 3 },
  },
  // Working default pending CIO/CISO review: a CVE with a 10% or higher chance of exploitation in 30 days counts as likely exploited.
  exploitIntel: { epssThreshold: 0.1 },
};

export interface CustomerLoss { asset_class: string; primary: number; secondary: number }

/**
 * Normal-Inverse-Gamma update of a lognormal loss range with observed amounts (design 3.x, loss magnitude).
 * The prior is the 90% range (value-based, blended with public evidence) worth `strength` observations; the result is the
 * posterior predictive 90% range, so one incident moves the range without collapsing its width.
 */
export function updateLossRange(prior: { low: number; high: number }, amounts: number[], strength: number) {
  const xs = amounts.filter((a) => a > 0).map(Math.log);
  if (xs.length === 0) return prior;
  const z = 1.6448536269514722;
  const mu0 = (Math.log(prior.low) + Math.log(prior.high)) / 2;
  const s0 = Math.max(1e-6, (Math.log(prior.high) - Math.log(prior.low)) / (2 * z));
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const ss = xs.reduce((a, x) => a + (x - mean) ** 2, 0);
  const k = strength + n;
  const mu = (strength * mu0 + n * mean) / k;
  const nu = strength + n;
  const s2 = (strength * s0 * s0 + ss + (strength * n * (mean - mu0) ** 2) / k) / nu;
  const sd = Math.sqrt(s2 * (1 + 1 / k));
  return { low: Math.exp(mu - z * sd), high: Math.exp(mu + z * sd) };
}

export interface ExternalUse { n: number; level: MatchLevel; weight: number; low: number; high: number; sample: string[] }

export type TierSource = 'bucket' | 'entity' | 'global';

export interface ModelAsset {
  id: string; entity_id: string; name: string; asset_class: string; primary_control: string;
  criticality: 'critical' | 'high' | 'medium' | 'low';
  /** In the reporting currency, or null when unknown. */
  value: number | null;
  scanned: boolean;
}
export interface ModelFinding {
  id: string; asset_id: string; cve: string | null; title: string | null; canonical_tier: CanonicalTier;
  control_outcome: 'failed' | 'held'; status: 'open' | 'resolved'; cvss: number | null;
}
export interface ModelTefEvent { entity_id: string; asset_class: string; primary_control: string; occurred_at: string }

export interface BucketPosterior {
  key: string; entity_id: string; asset_class: string; primary_control: string; assets: number;
  tef: { alpha: number; beta: number; mean: number; events: number; tierSource: TierSource };
  vuln: { a: number; b: number; mean: number; failed: number; observed: number; tierSource: TierSource };
  loss: {
    meanValue: number; valuesEstimated: number; primary: { low: number; high: number }; secondaryProbability: number; secondary: { low: number; high: number };
    /** Present when the organisation's own incident losses updated the ranges (Normal-Inverse-Gamma, log space). */
    customer?: { n: number; nSecondary: number; priorStrength: number; prior: { primary: { low: number; high: number }; secondary: { low: number; high: number }; secondaryProbability: number } };
    /** Present when public breach evidence was blended in: ranges are in the reporting currency. */
    external?: {
      primary: ExternalUse | null; secondary: ExternalUse | null;
      valueBased: { primary: { low: number; high: number }; secondary: { low: number; high: number } };
    };
  };
  tierSource: TierSource;
  /** Expected annual loss implied by the posterior means (no sampling). */
  ale: number;
}

const tierFrom = (wBucket: number, wEntity: number): TierSource => (wBucket >= 0.5 ? 'bucket' : wEntity >= 0.5 ? 'entity' : 'global');
const lnMean = (low: number, high: number) => {
  const mu = (Math.log(low) + Math.log(high)) / 2;
  const s = (Math.log(high) - Math.log(low)) / (2 * 1.6448536269514722);
  return Math.exp(mu + (s * s) / 2);
};

/** Collapse multi-source detections of one real event (GRL 4): same entity + asset class + signature within the window. */
export function dedupDetections<T extends { entity_id: string; asset_class: string; signature: string; occurred_at: string }>(
  events: T[], windowMinutes: number,
): T[] {
  const sorted = [...events].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const last = new Map<string, number>();
  const out: T[] = [];
  for (const e of sorted) {
    const key = `${e.entity_id}|${e.asset_class}|${e.signature}`;
    const t = Date.parse(e.occurred_at);
    const prev = last.get(key);
    if (prev !== undefined && t - prev <= windowMinutes * 60_000) continue;
    last.set(key, t);
    out.push(e);
  }
  return out;
}

export function computePosteriors(args: {
  assets: ModelAsset[]; findings: ModelFinding[]; tefEvents: ModelTefEvent[]; params: ModelParams;
  valueScale: number; now?: Date;
  /** When detection telemetry started per entity; exposure counts only observed time (default: whole window). */
  observedSince?: Record<string, string>;
  /** Public breach-loss evidence; usdRate converts its USD amounts to the reporting currency. */
  external?: { lib: ExternalLossLibrary; profile: OrgProfile; usdRate: number };
  /** The organisation's own incident losses, in the reporting currency. */
  customerLosses?: CustomerLoss[];
}): BucketPosterior[] {
  const { assets, findings, tefEvents, params } = args;
  const now = args.now ?? new Date();
  const windowStart = now.getTime() - params.tefWindowDays * 86_400_000;
  const windowYears = params.tefWindowDays / 365;
  const yearsFor = (entity: string) => {
    const since = args.observedSince?.[entity];
    if (!since) return windowYears;
    const observed = (now.getTime() - Math.max(Date.parse(since), windowStart)) / (365 * 86_400_000);
    return Math.min(windowYears, Math.max(observed, 1 / 365));
  };

  const failedAssets = new Set(findings.filter((f) => f.status === 'open' && f.control_outcome === 'failed').map((f) => f.asset_id));
  const key = (e: string, c: string, k: string) => `${c}:${k}@${e}`;

  // Per-bucket raw data
  type Raw = { entity: string; cls: string; ctl: string; assets: ModelAsset[]; events: number; observed: number; failed: number };
  const raw = new Map<string, Raw>();
  for (const a of assets) {
    const k = key(a.entity_id, a.asset_class, a.primary_control);
    const r = raw.get(k) ?? { entity: a.entity_id, cls: a.asset_class, ctl: a.primary_control, assets: [], events: 0, observed: 0, failed: 0 };
    r.assets.push(a);
    if (a.scanned || failedAssets.has(a.id)) {
      r.observed++;
      if (failedAssets.has(a.id)) r.failed++;
    }
    raw.set(k, r);
  }
  for (const e of tefEvents) {
    if (Date.parse(e.occurred_at) < windowStart) continue;
    const r = raw.get(key(e.entity_id, e.asset_class, e.primary_control));
    if (r) r.events++;
  }

  const all = [...raw.values()];
  const ext = args.external;
  const extSettings = params.loss.external;
  const evidenceCache = new Map<string, ReturnType<typeof externalEvidence>>();
  const evidenceFor = (cls: string) => {
    if (!ext || extSettings.maxWeight <= 0) return null;
    if (!evidenceCache.has(cls)) evidenceCache.set(cls, externalEvidence(ext.lib, cls, ext.profile, extSettings));
    return evidenceCache.get(cls)!;
  };
  const use = (e: { low: number; high: number; n: number; level: MatchLevel; sample: string[] } | null): ExternalUse | null =>
    e && ext ? { n: e.n, level: e.level, weight: credibility(e.n, extSettings), low: e.low * ext.usdRate, high: e.high * ext.usdRate, sample: e.sample } : null;
  return all.map((r) => {
    const years = yearsFor(r.entity);
    const exposure = r.assets.length * years;
    // ---- TEF: Tier 1 -> Tier 2 (entity, same asset class, other buckets) -> Tier 3
    const rate1 = params.tier1.tefPerAssetYear[r.cls] ?? 1;
    const a1 = rate1 * params.tier1.tefStrength;
    const b1 = params.tier1.tefStrength;
    const sib = all.filter((x) => x !== r && x.entity === r.entity && x.cls === r.cls);
    const sibEvents = sib.reduce((s, x) => s + x.events, 0);
    const sibExposure = sib.reduce((s, x) => s + x.assets.length * years, 0);
    let a2 = a1 + sibEvents;
    let b2 = b1 + sibExposure;
    const capT = Math.min(1, params.nFull.tef / a2);
    a2 *= capT; b2 *= capT;
    const tefA = a2 + r.events;
    const tefB = b2 + exposure;
    const tefSource = tierFrom(r.events / params.nFull.tef, (r.events + sibEvents) / params.nFull.tef);

    // ---- Vulnerability: Tier 1 by control -> Tier 2 (entity, same control class, other buckets) -> Tier 3
    const p1 = params.tier1.vulnByControl[r.ctl] ?? 0.2;
    const s1 = params.tier1.vulnStrength;
    const vsib = all.filter((x) => x !== r && x.entity === r.entity && x.ctl === r.ctl);
    const sibFailed = vsib.reduce((s, x) => s + x.failed, 0);
    const sibObserved = vsib.reduce((s, x) => s + x.observed, 0);
    let va = p1 * s1 + sibFailed;
    let vb = (1 - p1) * s1 + (sibObserved - sibFailed);
    const capV = Math.min(1, params.nFull.vuln / (va + vb));
    va *= capV; vb *= capV;
    const vA = va + r.failed;
    const vB = vb + (r.observed - r.failed);
    const vulnSource = tierFrom(r.observed / params.nFull.vuln, (r.observed + sibObserved) / params.nFull.vuln);

    // ---- Loss magnitude (working default: share of asset value)
    let estimated = 0;
    const values = r.assets.map((a) => {
      if (a.value != null && a.value > 0) return a.value;
      estimated++;
      return params.loss.defaultValue[a.criticality] * args.valueScale;
    });
    const meanValue = values.reduce((s, v) => s + v, 0) / values.length;
    const prValue = { low: meanValue * params.loss.primaryShareOfValue.low, high: meanValue * params.loss.primaryShareOfValue.high };
    const sp = params.loss.secondaryProbabilityByClass[r.cls] ?? params.loss.secondaryProbabilityByClass.default ?? 0;
    const srValue = { low: meanValue * params.loss.secondaryShareOfValue.low, high: meanValue * params.loss.secondaryShareOfValue.high };
    // Public breach evidence for similar incidents, credibility-weighted against the value-based ranges.
    const evidence = evidenceFor(r.cls);
    const extPrimary = use(evidence?.primary ?? null);
    const extSecondary = use(evidence?.secondary ?? null);
    const prPrior = extPrimary ? blendRange(prValue, extPrimary, extPrimary.weight) : prValue;
    const srPrior = extSecondary ? blendRange(srValue, extSecondary, extSecondary.weight) : srValue;
    // The organisation's own incident losses for this asset class update the ranges (they outrank public evidence).
    const own = (args.customerLosses ?? []).filter((l) => l.asset_class === r.cls);
    const strength = params.loss.customer.priorStrength;
    const pr = updateLossRange(prPrior, own.map((l) => l.primary), strength);
    const ownSecondary = own.filter((l) => l.secondary > 0);
    const sr = updateLossRange(srPrior, ownSecondary.map((l) => l.secondary), strength);
    const spPost = own.length ? (sp * strength + ownSecondary.length) / (strength + own.length) : sp;

    const tefMean = (tefA / tefB) * r.assets.length;
    const vulnMean = vA / (vA + vB);
    const ale = tefMean * vulnMean * (lnMean(pr.low, pr.high) + spPost * lnMean(sr.low, sr.high));
    const rank = { global: 0, entity: 1, bucket: 2 } as const;
    const weakest = rank[tefSource] <= rank[vulnSource] ? tefSource : vulnSource;

    return {
      key: key(r.entity, r.cls, r.ctl), entity_id: r.entity, asset_class: r.cls, primary_control: r.ctl, assets: r.assets.length,
      tef: { alpha: tefA, beta: tefB, mean: tefA / tefB, events: r.events, tierSource: tefSource },
      vuln: { a: vA, b: vB, mean: vulnMean, failed: r.failed, observed: r.observed, tierSource: vulnSource },
      loss: {
        meanValue, valuesEstimated: estimated, primary: pr, secondaryProbability: spPost, secondary: sr,
        ...(own.length ? { customer: { n: own.length, nSecondary: ownSecondary.length, priorStrength: strength,
          prior: { primary: prPrior, secondary: srPrior, secondaryProbability: sp } } } : {}),
        ...(extPrimary || extSecondary
          ? { external: { primary: extPrimary, secondary: extSecondary, valueBased: { primary: prValue, secondary: srValue } } } : {}),
      },
      tierSource: weakest,
      ale,
    };
  });
}

/** Engine input for one bucket: total TEF for the bucket = N assets x per-asset rate (Gamma scales: beta / N). */
export function bucketToEngine(b: BucketPosterior): BucketInput {
  return {
    bucket: `${b.asset_class}:${b.primary_control}@${b.entity_id}`,
    tefMean: b.tef.mean * b.assets,
    tefStrength: b.tef.beta / b.assets,
    vulnMean: b.vuln.mean,
    vulnStrength: b.vuln.a + b.vuln.b,
    primaryLoss: b.loss.primary,
    secondaryProbability: b.loss.secondaryProbability,
    secondaryLoss: b.loss.secondary,
  };
}

export interface AssetRisk {
  asset_id: string; entity_id: string; bucket: string; ale: number; failed: boolean; openFindings: number; failedFindings: number;
  /** Drop in the bucket's expected annual loss if every failed finding on this asset were remediated. */
  reductionIfRemediated: number;
}

/**
 * Attribution: an asset carries its bucket's expected annual loss in proportion to its value (TEF is shared equally).
 * Remediation: recompute the bucket's vulnerability posterior with this asset counted as "held".
 */
export function assetRisks(buckets: BucketPosterior[], assets: ModelAsset[], findings: ModelFinding[], params: ModelParams, valueScale: number): AssetRisk[] {
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  // Open findings grouped by asset once (a per-asset filter is assets x findings: seconds at enterprise size).
  const openByAsset = new Map<string, ModelFinding[]>();
  for (const f of findings) {
    if (f.status !== 'open') continue;
    const list = openByAsset.get(f.asset_id);
    if (list) list.push(f); else openByAsset.set(f.asset_id, [f]);
  }
  const out: AssetRisk[] = [];
  const valueOf = (a: ModelAsset) => (a.value != null && a.value > 0 ? a.value : params.loss.defaultValue[a.criticality] * valueScale);
  const bucketValue = new Map<string, number>();
  for (const a of assets) {
    const k = `${a.asset_class}:${a.primary_control}@${a.entity_id}`;
    bucketValue.set(k, (bucketValue.get(k) ?? 0) + valueOf(a));
  }
  for (const a of assets) {
    const k = `${a.asset_class}:${a.primary_control}@${a.entity_id}`;
    const b = byKey.get(k);
    if (!b) continue;
    const mine = openByAsset.get(a.id) ?? [];
    const failedFindings = mine.filter((f) => f.control_outcome === 'failed').length;
    const failed = failedFindings > 0;
    let reduction = 0;
    if (failed) {
      const pNew = (b.vuln.a - 1) / (b.vuln.a + b.vuln.b);
      reduction = b.vuln.mean > 0 ? b.ale * (1 - pNew / b.vuln.mean) : 0;
    }
    out.push({
      asset_id: a.id, entity_id: a.entity_id, bucket: k, ale: b.ale * (valueOf(a) / (bucketValue.get(k) || 1)),
      failed, openFindings: mine.length, failedFindings, reductionIfRemediated: Math.max(0, reduction),
    });
  }
  return out.sort((x, y) => y.reductionIfRemediated - x.reductionIfRemediated || y.ale - x.ale);
}

/** GRL 24: headline confidence from how much of the expected loss rests on the bucket's own data. */
export function headlineConfidence(buckets: BucketPosterior[]): 'high' | 'medium' | 'low' {
  const total = buckets.reduce((s, b) => s + b.ale, 0);
  if (total <= 0) return 'low';
  const w = { bucket: 1, entity: 0.5, global: 0 } as const;
  const score = buckets.reduce((s, b) => s + b.ale * w[b.tierSource], 0) / total;
  return score >= 0.66 ? 'high' : score >= 0.33 ? 'medium' : 'low';
}

export function simulatePortfolio(buckets: BucketPosterior[], iterations: number, seed: number): SimulationResult | null {
  if (buckets.length === 0) return null;
  return simulate({ buckets: buckets.map(bucketToEngine), iterations, seed, years: 1 });
}
