/**
 * Costing engine (Phase 3): P10/P50/P90 cost interval for an estimate made of cost lines.
 *
 * Each item = unit cost x quantity. Unit cost is lognormal from the cost line's 90% range
 * (vendor quote / list price), matching Model B's log-normal cost structure; quantity is lognormal
 * from its 90% range, or fixed when low = high. Amounts are converted to the reporting currency
 * with recorded FX rates. Model B (Phase 5) will replace the quote range with a posterior from actuals.
 */
import { z } from 'zod';
import { Rng } from './random';
import { exceedanceCurve, lognormalFrom90, logHistogram, quantile } from './fair';

export const COST_ENGINE_VERSION = 'cost-mc-1.0.0';
export const CostComponentSchema = z.enum(['labor', 'hardware', 'facilities', 'licensing']);
export type CostComponent = z.infer<typeof CostComponentSchema>;

const Range = z.object({ low: z.number().positive(), high: z.number().positive() })
  .refine((r) => r.high >= r.low, 'high must be at least low');

/** What an estimate stores per item (cost_estimates.items). */
export const EstimateItemSchema = z.object({
  cost_line_id: z.string().uuid(),
  quantity_low: z.number().positive().max(1e9),
  quantity_high: z.number().positive().max(1e9),
}).refine((i) => i.quantity_high >= i.quantity_low, 'quantity high must be at least low');
export const EstimateItemsSchema = z.array(EstimateItemSchema).min(1).max(200);
export type EstimateItem = z.infer<typeof EstimateItemSchema>;

/** One engine item, already in the reporting currency. */
export const CostItemInputSchema = z.object({
  id: z.string(),
  label: z.string(),
  component: CostComponentSchema,
  unitCost: Range,
  quantity: Range,
});
export const CostEstimateInputSchema = z.object({
  items: z.array(CostItemInputSchema).min(1).max(200),
  iterations: z.number().int().min(1000).max(200000).default(10000),
  seed: z.number().int().min(0).max(0xffffffff),
});
export type CostItemInput = z.infer<typeof CostItemInputSchema>;
export type CostEstimateInput = z.infer<typeof CostEstimateInputSchema>;

export interface CostItemResult { id: string; label: string; component: CostComponent; mean: number; p10: number; p90: number; shareOfMean: number }
export interface CostResult {
  engineVersion: string; iterations: number; seed: number;
  p10: number; p50: number; p90: number; p95: number; mean: number;
  byComponent: Record<CostComponent, number>;
  items: CostItemResult[];
  exceedance: Array<{ loss: number; probability: number }>;
  histogram: Array<{ from: number; to: number; count: number }>;
  durationMs: number;
}

const lnMean = (r: { low: number; high: number }) => {
  if (r.low === r.high) return r.low;
  const { mu, sigma } = lognormalFrom90(r.low, r.high);
  return Math.exp(mu + (sigma * sigma) / 2);
};

/** Expected total implied by the inputs (no sampling); used to check the simulation. */
export function analyticCostMean(items: CostItemInput[]) {
  return items.reduce((s, i) => s + lnMean(i.unitCost) * lnMean(i.quantity), 0);
}

export function simulateCost(raw: unknown): CostResult {
  const input = CostEstimateInputSchema.parse(raw);
  const started = Date.now();
  const rng = new Rng(input.seed);
  const n = input.iterations;
  const k = input.items.length;
  const totals = new Float64Array(n);
  const perItem = input.items.map(() => new Float64Array(n));
  const dist = input.items.map((i) => ({
    cost: i.unitCost.low === i.unitCost.high ? null : lognormalFrom90(i.unitCost.low, i.unitCost.high),
    qty: i.quantity.low === i.quantity.high ? null : lognormalFrom90(i.quantity.low, i.quantity.high),
  }));

  for (let it = 0; it < n; it++) {
    let total = 0;
    for (let j = 0; j < k; j++) {
      const d = dist[j];
      const item = input.items[j];
      const unit = d.cost ? rng.lognormal(d.cost.mu, d.cost.sigma) : item.unitCost.low;
      const qty = d.qty ? rng.lognormal(d.qty.mu, d.qty.sigma) : item.quantity.low;
      const v = unit * qty;
      perItem[j][it] = v;
      total += v;
    }
    totals[it] = total;
  }

  const sorted = totals.slice().sort();
  const mean = totals.reduce((a, b) => a + b, 0) / n;
  const byComponent: Record<CostComponent, number> = { labor: 0, hardware: 0, facilities: 0, licensing: 0 };
  const items = input.items.map((item, j) => {
    const s = perItem[j].slice().sort();
    const m = perItem[j].reduce((a, b) => a + b, 0) / n;
    byComponent[item.component] += m;
    return { id: item.id, label: item.label, component: item.component, mean: m, p10: quantile(s, 0.1), p90: quantile(s, 0.9), shareOfMean: mean > 0 ? m / mean : 0 };
  });

  return {
    engineVersion: COST_ENGINE_VERSION, iterations: n, seed: input.seed,
    p10: quantile(sorted, 0.1), p50: quantile(sorted, 0.5), p90: quantile(sorted, 0.9), p95: quantile(sorted, 0.95), mean,
    byComponent, items,
    exceedance: exceedanceCurve(sorted),
    histogram: logHistogram(sorted),
    durationMs: Date.now() - started,
  };
}

// ---- From stored rows to an engine run --------------------------------------------------------

export interface CostLineRow {
  id: string; name: string; component: CostComponent; unit: string; currency: 'USD' | 'EUR';
  quote_low: number | string; quote_high: number | string; quote_source: string;
}
export interface FxQuoteApplied { from: 'USD' | 'EUR'; to: 'USD' | 'EUR'; rate: number; date: string; source: string }

/**
 * Builds the cost_estimate_runs row. `fx` must hold a quote for every currency the lines use
 * (from = line currency, to = reporting currency). `actualsCount` is shown as evidence only.
 */
export function buildCostRunRecord(args: {
  tenantId: string; estimateId: string; userId: string; items: EstimateItem[]; lines: CostLineRow[];
  reporting: 'USD' | 'EUR'; fx: FxQuoteApplied[]; actualsCount: Record<string, number>;
  iterations: number; seed: number; isDemo?: boolean;
}) {
  const byId = new Map(args.lines.map((l) => [l.id, l]));
  const rate = (cur: string) => {
    if (cur === args.reporting) return 1;
    const q = args.fx.find((f) => f.from === cur && f.to === args.reporting);
    if (!q) throw new Error(`no ${cur}/${args.reporting} rate`);
    return q.rate;
  };
  const engineItems: CostItemInput[] = args.items.map((it) => {
    const line = byId.get(it.cost_line_id);
    if (!line) throw new Error(`cost line ${it.cost_line_id} not found`);
    const r = rate(line.currency);
    return {
      id: line.id, label: `${line.name} (${line.unit})`, component: line.component,
      unitCost: { low: Number(line.quote_low) * r, high: Number(line.quote_high) * r },
      quantity: { low: it.quantity_low, high: it.quantity_high },
    };
  });
  const result = simulateCost({ items: engineItems, iterations: args.iterations, seed: args.seed });
  const round = (v: number) => Math.round(v * 100) / 100;
  const evidence = args.items.map((it) => ({ cost_line_id: it.cost_line_id, actuals: args.actualsCount[it.cost_line_id] ?? 0 }));
  return {
    result,
    row: {
      tenant_id: args.tenantId,
      estimate_id: args.estimateId,
      engine_version: COST_ENGINE_VERSION,
      iterations: result.iterations,
      seed: result.seed,
      inputs_snapshot: { items: args.items, lines: args.lines, engine: engineItems },
      currency: args.reporting,
      fx: args.fx.filter((f) => f.from !== f.to),
      p10: round(result.p10), p50: round(result.p50), p90: round(result.p90), mean: round(result.mean),
      basis: 'vendor_quote',
      results: {
        p95: result.p95, byComponent: result.byComponent, items: result.items, evidence,
        exceedance: result.exceedance, histogram: result.histogram, durationMs: result.durationMs,
      },
      is_demo: args.isDemo ?? false,
      created_by: args.userId,
    },
  };
}
