/**
 * FAIR-aligned Monte Carlo engine (Phase 2).
 *
 * For each scenario bucket (asset class x control class) and each iteration:
 *   lambda ~ Gamma(alpha, beta)          threat event frequency per year (parameter uncertainty)
 *   events ~ Poisson(lambda * years)
 *   p      ~ Beta(a, b)                  vulnerability: probability a threat event becomes a loss event
 *   losses ~ Binomial(events, p)
 *   each loss: primary ~ Lognormal(mu, sigma); with probability q a secondary loss ~ Lognormal(mu2, sigma2)
 * Buckets are drawn independently (design package GRL items 16-17: known tail understatement for correlated events).
 *
 * The prior parameterisation is the conjugate one that the Bayesian layer (Phase 5) will update:
 *   TEF Gamma(alpha = mean * strength, beta = strength), strength in "years of evidence".
 *   Vulnerability Beta(a = p * strength, b = (1 - p) * strength), strength in "observations".
 * Loss magnitude is entered as a 90% interval in the tenant's base currency.
 */
import { z } from 'zod';
import { Rng } from './random';

export const ENGINE_VERSION = 'fair-mc-1.0.0';
export const Z90 = 1.6448536269514722; // standard normal 95th percentile

export const LossRangeSchema = z
  .object({
    low: z.number().positive(),
    high: z.number().positive(),
  })
  .refine((r) => r.high > r.low, { message: 'high must be greater than low' });

export const BucketInputSchema = z.object({
  bucket: z.string().regex(/^[A-Z_]+:[A-Z_]+(@[\w-]+)?$/, 'bucket must look like ASSET_CLASS:CONTROL_CLASS'),
  /** Expected threat events per year that reach this bucket. */
  tefMean: z.number().min(0).max(100000),
  /** Strength of the TEF estimate, in equivalent years of observation (higher = narrower). */
  tefStrength: z.number().positive().max(1000),
  /** Probability that a threat event becomes a loss event (0-1). */
  vulnMean: z.number().min(0).max(1),
  /** Strength of the vulnerability estimate, in equivalent observations. */
  vulnStrength: z.number().positive().max(100000),
  /** 90% interval for the primary loss of one loss event. */
  primaryLoss: LossRangeSchema,
  /** Probability that a loss event also causes secondary loss (fines, notification, reputation). */
  secondaryProbability: z.number().min(0).max(1).default(0),
  /** 90% interval for secondary loss when it occurs. */
  secondaryLoss: LossRangeSchema.optional(),
});

export const ScenarioInputSchema = z.object({
  buckets: z.array(BucketInputSchema).min(1).max(5000),
  iterations: z.number().int().min(1000).max(200000).default(10000),
  /** Simulation horizon in years. */
  years: z.number().positive().max(10).default(1),
  seed: z.number().int().min(0).max(0xffffffff),
});

export type BucketInput = z.infer<typeof BucketInputSchema>;
export type ScenarioInput = z.infer<typeof ScenarioInputSchema>;

export interface BucketResult {
  bucket: string;
  meanLoss: number;
  p90: number;
  meanEvents: number;
  meanLossEvents: number;
  shareOfMean: number;
}

export interface SimulationResult {
  engineVersion: string;
  iterations: number;
  years: number;
  seed: number;
  p10: number;
  p50: number;
  p90: number;
  p95: number;
  p99: number;
  mean: number;
  /** Probability that annual loss is zero. */
  probNoLoss: number;
  /** Loss exceedance curve: probability that loss exceeds each threshold. */
  exceedance: Array<{ loss: number; probability: number }>;
  /** Histogram of non-zero losses on a log scale. */
  histogram: Array<{ from: number; to: number; count: number }>;
  buckets: BucketResult[];
  durationMs: number;
}

/** Lognormal (mu, sigma) whose 5th and 95th percentiles are low and high. */
export function lognormalFrom90(low: number, high: number) {
  const mu = (Math.log(low) + Math.log(high)) / 2;
  const sigma = (Math.log(high) - Math.log(low)) / (2 * Z90);
  return { mu, sigma };
}

export function tefGamma(mean: number, strength: number) {
  // A zero mean is allowed: the bucket never produces events.
  return { alpha: Math.max(mean * strength, 1e-9), beta: strength };
}

export function vulnBeta(mean: number, strength: number) {
  const p = Math.min(Math.max(mean, 1e-6), 1 - 1e-6);
  return { a: p * strength, b: (1 - p) * strength };
}

/** Expected annual loss implied by the inputs (no sampling); used to check the simulation. */
export function analyticMean(input: Pick<ScenarioInput, 'buckets' | 'years'>): number {
  return input.buckets.reduce((sum, b) => {
    const pl = lognormalFrom90(b.primaryLoss.low, b.primaryLoss.high);
    const primary = Math.exp(pl.mu + (pl.sigma * pl.sigma) / 2);
    let secondary = 0;
    if (b.secondaryProbability > 0 && b.secondaryLoss) {
      const sl = lognormalFrom90(b.secondaryLoss.low, b.secondaryLoss.high);
      secondary = b.secondaryProbability * Math.exp(sl.mu + (sl.sigma * sl.sigma) / 2);
    }
    return sum + b.tefMean * input.years * b.vulnMean * (primary + secondary);
  }, 0);
}

export function quantile(sorted: Float64Array, q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function simulate(raw: unknown): SimulationResult {
  const input = ScenarioInputSchema.parse(raw);
  const started = Date.now();
  const rng = new Rng(input.seed);
  const n = input.iterations;
  const totals = new Float64Array(n);

  const prepared = input.buckets.map((b) => ({
    b,
    tef: tefGamma(b.tefMean, b.tefStrength),
    vuln: vulnBeta(b.vulnMean, b.vulnStrength),
    pl: lognormalFrom90(b.primaryLoss.low, b.primaryLoss.high),
    sl: b.secondaryLoss ? lognormalFrom90(b.secondaryLoss.low, b.secondaryLoss.high) : null,
    perIter: new Float64Array(n),
    events: 0,
    lossEvents: 0,
  }));

  for (let i = 0; i < n; i++) {
    let total = 0;
    for (const x of prepared) {
      const lambda = x.b.tefMean === 0 ? 0 : rng.gamma(x.tef.alpha, x.tef.beta);
      const events = rng.poisson(lambda * input.years);
      let loss = 0;
      if (events > 0) {
        const p = rng.beta(x.vuln.a, x.vuln.b);
        const k = rng.binomial(events, p);
        x.lossEvents += k;
        for (let j = 0; j < k; j++) {
          loss += rng.lognormal(x.pl.mu, x.pl.sigma);
          if (x.sl && x.b.secondaryProbability > 0 && rng.uniform() < x.b.secondaryProbability) {
            loss += rng.lognormal(x.sl.mu, x.sl.sigma);
          }
        }
      }
      x.events += events;
      x.perIter[i] = loss;
      total += loss;
    }
    totals[i] = total;
  }

  const sorted = Float64Array.from(totals).sort();
  const mean = totals.reduce((s, v) => s + v, 0) / n;
  let zeros = 0;
  while (zeros < n && sorted[zeros] === 0) zeros++;

  const buckets: BucketResult[] = prepared.map((x) => {
    const s = Float64Array.from(x.perIter).sort();
    const m = x.perIter.reduce((acc, v) => acc + v, 0) / n;
    return {
      bucket: x.b.bucket,
      meanLoss: m,
      p90: quantile(s, 0.9),
      meanEvents: x.events / n,
      meanLossEvents: x.lossEvents / n,
      shareOfMean: mean > 0 ? m / mean : 0,
    };
  });

  return {
    engineVersion: ENGINE_VERSION,
    iterations: n,
    years: input.years,
    seed: input.seed,
    p10: quantile(sorted, 0.1),
    p50: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    p95: quantile(sorted, 0.95),
    p99: quantile(sorted, 0.99),
    mean,
    probNoLoss: zeros / n,
    exceedance: exceedanceCurve(sorted),
    histogram: logHistogram(sorted.subarray(zeros)),
    buckets,
    durationMs: Date.now() - started,
  };
}

export function exceedanceCurve(sorted: Float64Array, points = 40) {
  const n = sorted.length;
  const max = sorted[n - 1];
  if (!(max > 0)) return [{ loss: 0, probability: 0 }];
  const firstPositive = sorted.find((v) => v > 0) ?? max;
  const lo = Math.log10(Math.max(firstPositive, 1));
  const hi = Math.log10(max);
  const out: Array<{ loss: number; probability: number }> = [];
  for (let i = 0; i <= points; i++) {
    const loss = Math.pow(10, lo + ((hi - lo) * i) / points);
    // count of values > loss via binary search
    let a = 0;
    let b = n;
    while (a < b) {
      const mid = (a + b) >>> 1;
      if (sorted[mid] <= loss) a = mid + 1;
      else b = mid;
    }
    out.push({ loss, probability: (n - a) / n });
  }
  return out;
}

export function logHistogram(positive: Float64Array, bins = 30) {
  if (positive.length === 0) return [];
  const lo = Math.log10(Math.max(positive[0], 1));
  const hi = Math.log10(positive[positive.length - 1]);
  const width = (hi - lo) / bins || 1;
  const counts = new Array(bins).fill(0);
  for (const v of positive) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((Math.log10(Math.max(v, 1)) - lo) / width)));
    counts[idx]++;
  }
  return counts.map((count, i) => ({ from: Math.pow(10, lo + i * width), to: Math.pow(10, lo + (i + 1) * width), count }));
}

/** Convert an amount between currencies with a single rate (quote per base). */
export function convert(amount: number, rate: number) {
  return amount * rate;
}
