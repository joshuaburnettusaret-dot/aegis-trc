import { simulateCost, analyticCostMean, buildCostRunRecord, EstimateItemsSchema, CostItemInput } from '../../src/engine/costing';

const items: CostItemInput[] = [
  { id: 'a', label: 'Engineer (hour)', component: 'labor', unitCost: { low: 40, high: 90 }, quantity: { low: 200, high: 400 } },
  { id: 'b', label: 'Firewall (device)', component: 'hardware', unitCost: { low: 8000, high: 12000 }, quantity: { low: 2, high: 2 } },
  { id: 'c', label: 'EDR seat (seat-year)', component: 'licensing', unitCost: { low: 30, high: 45 }, quantity: { low: 500, high: 500 } },
];

describe('costing engine', () => {
  const r = simulateCost({ items, iterations: 50000, seed: 11 });

  it('mean matches the analytic expectation within 1%', () => {
    const expected = analyticCostMean(items);
    expect(Math.abs(r.mean - expected) / expected).toBeLessThan(0.01);
  });
  it('orders the interval P10 <= P50 <= P90 <= P95', () => {
    expect(r.p10).toBeLessThanOrEqual(r.p50);
    expect(r.p50).toBeLessThanOrEqual(r.p90);
    expect(r.p90).toBeLessThanOrEqual(r.p95);
  });
  it('is reproducible for the same seed and differs for another', () => {
    expect(simulateCost({ items, iterations: 5000, seed: 3 }).p50).toBe(simulateCost({ items, iterations: 5000, seed: 3 }).p50);
    expect(simulateCost({ items, iterations: 5000, seed: 4 }).p50).not.toBe(simulateCost({ items, iterations: 5000, seed: 3 }).p50);
  });
  it('item shares sum to 1 and components add up to the mean', () => {
    expect(r.items.reduce((s, i) => s + i.shareOfMean, 0)).toBeCloseTo(1, 6);
    const comp = Object.values(r.byComponent).reduce((a, b) => a + b, 0);
    expect(comp / r.mean).toBeCloseTo(1, 6);
  });
  it('fixed ranges give a fixed total', () => {
    const f = simulateCost({ items: [{ ...items[1] , unitCost: { low: 10000, high: 10000 } }], iterations: 1000, seed: 1 });
    expect(f.p10).toBe(20000);
    expect(f.p90).toBe(20000);
  });
  it('a wider quote range widens the interval (less evidence, less confidence)', () => {
    const wide = simulateCost({ items: [{ ...items[0], unitCost: { low: 20, high: 180 } }], iterations: 20000, seed: 5 });
    const narrow = simulateCost({ items: [items[0]], iterations: 20000, seed: 5 });
    expect(wide.p90 - wide.p10).toBeGreaterThan(narrow.p90 - narrow.p10);
  });
  it('rejects inverted ranges', () => {
    expect(() => simulateCost({ items: [{ ...items[0], unitCost: { low: 90, high: 40 } }], iterations: 1000, seed: 1 })).toThrow();
    expect(EstimateItemsSchema.safeParse([{ cost_line_id: '00000000-0000-4000-8000-000000000001', quantity_low: 5, quantity_high: 2 }]).success).toBe(false);
  });
});

describe('buildCostRunRecord', () => {
  const line = (id: string, currency: 'USD' | 'EUR') => ({
    id, name: 'Engineer', component: 'labor' as const, unit: 'hour', currency, quote_low: '50', quote_high: '50', quote_source: 'quote',
  });
  const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
  const base = {
    tenantId: 't', estimateId: 'e', userId: 'u', reporting: 'EUR' as const, iterations: 1000, seed: 1,
    items: ids.map((id) => ({ cost_line_id: id, quantity_low: 10, quantity_high: 10 })),
    lines: [line(ids[0], 'EUR'), line(ids[1], 'USD')], actuals: [] as Array<{ cost_line_id: string; unit_cost: number; currency: 'USD' | 'EUR' }>,
  };
  it('converts other-currency lines with the recorded rate', () => {
    const { row } = buildCostRunRecord({ ...base, fx: [{ from: 'USD', to: 'EUR', rate: 0.9, date: '2026-12-09', source: 'ECB' }] });
    expect(row.p50).toBe(500 + 450);
    expect(row.fx).toHaveLength(1);
    expect(row.basis).toBe('vendor_quote');
    expect(row.results.evidence.map((e) => [e.actuals, e.basis])).toEqual([[0, 'vendor_quote'], [0, 'vendor_quote']]);
  });
  it('refuses to run without a needed rate', () => {
    expect(() => buildCostRunRecord({ ...base, fx: [] })).toThrow(/USD\/EUR/);
  });
});

describe('Model B calibration from actuals', () => {
  const id = '00000000-0000-4000-8000-000000000003';
  const line = { id, name: 'Engineer', component: 'labor' as const, unit: 'hour', currency: 'EUR' as const, quote_low: '60', quote_high: '140', quote_source: 'rate card' };
  const run = (actuals: Array<{ cost_line_id: string; unit_cost: number; currency: 'USD' | 'EUR' }>) => buildCostRunRecord({
    tenantId: 't', estimateId: 'e', userId: 'u', reporting: 'EUR', iterations: 20000, seed: 7,
    items: [{ cost_line_id: id, quantity_low: 100, quantity_high: 100 }], lines: [line], actuals,
    fx: [{ from: 'USD', to: 'EUR', rate: 0.9, date: '2026-12-09', source: 'ECB' }],
  }).row;
  const inv = (v: number, currency: 'USD' | 'EUR' = 'EUR') => ({ cost_line_id: id, unit_cost: v, currency });

  it('keeps the quote range below 3 actuals', () => {
    const r = run([inv(150), inv(155)]);
    expect(r.basis).toBe('vendor_quote');
    expect(r.results.evidence[0]).toMatchObject({ actuals: 2, basis: 'vendor_quote', posterior: null });
  });
  it('calibrates toward invoices from 3 actuals, converting currency', () => {
    const quoteOnly = run([]);
    const r = run([inv(150), inv(160), inv(170, 'USD'), inv(155)]);
    expect(r.basis).toBe('calibrated');
    const ev = r.results.evidence[0];
    expect(ev).toMatchObject({ actuals: 4, basis: 'calibrated' });
    expect(Math.sqrt(ev.posterior!.low * ev.posterior!.high)).toBeGreaterThan(115); // quote centre 92, invoices ~154, weights 3:4 -> ~123
    expect(r.p50).toBeGreaterThan(quoteOnly.p50 * 1.2);
    expect(r.results.modelB.version).toBe('model-b-1.0');
  });
  it('many consistent invoices narrow the interval', () => {
    const wide = run([]);
    const narrow = run(Array.from({ length: 30 }, (_, i) => inv(98 + (i % 5))));
    expect(narrow.p90 / narrow.p10).toBeLessThan(wide.p90 / wide.p10);
  });
});
