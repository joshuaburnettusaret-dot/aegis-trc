import { describe, expect, it } from '@jest/globals';
import { Rng } from '../../src/engine/random';
import { analyticMean, lognormalFrom90, simulate, ScenarioInput } from '../../src/engine/fair';
import { starterBucketInput } from '../../src/engine/starterPriors';

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs: number[]) => { const m = mean(xs); return mean(xs.map((x) => (x - m) ** 2)); };
const draw = (n: number, f: () => number) => Array.from({ length: n }, f);

describe('Rng samplers', () => {
  it('is reproducible for a seed', () => {
    const a = new Rng(42), b = new Rng(42), c = new Rng(43);
    const sa = draw(5, () => a.uniform()), sb = draw(5, () => b.uniform()), sc = draw(5, () => c.uniform());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
  });

  it('uniform has mean 1/2 and variance 1/12', () => {
    const r = new Rng(1); const xs = draw(200000, () => r.uniform());
    expect(mean(xs)).toBeCloseTo(0.5, 2);
    expect(variance(xs)).toBeCloseTo(1 / 12, 2);
  });

  it.each([[0.5, 2], [2, 0.5], [9, 3]])('gamma(%p, %p) matches mean and variance', (shape, rate) => {
    const r = new Rng(7); const xs = draw(200000, () => r.gamma(shape, rate));
    expect(mean(xs) / (shape / rate)).toBeCloseTo(1, 1);
    expect(variance(xs) / (shape / rate ** 2)).toBeCloseTo(1, 1);
  });

  it.each([[2, 8], [0.5, 0.5], [30, 3]])('beta(%p, %p) matches mean', (a, b) => {
    const r = new Rng(9); const xs = draw(100000, () => r.beta(a, b));
    expect(mean(xs)).toBeCloseTo(a / (a + b), 2);
  });

  it.each([0.3, 4, 25, 80, 1500])('poisson(%p) matches mean and variance', (lambda) => {
    const r = new Rng(11); const xs = draw(100000, () => r.poisson(lambda));
    expect(mean(xs) / lambda).toBeCloseTo(1, 1);
    expect(variance(xs) / lambda).toBeCloseTo(1, 1);
  });

  it.each([[10, 0.3], [500, 0.02], [5000, 0.4]])('binomial(%p, %p) matches mean', (n, p) => {
    const r = new Rng(13); const xs = draw(50000, () => r.binomial(n, p));
    expect(mean(xs) / (n * p)).toBeCloseTo(1, 1);
  });
});

describe('lognormalFrom90', () => {
  it('puts low and high at the 5th and 95th percentiles', () => {
    const { mu, sigma } = lognormalFrom90(10000, 1000000);
    const r = new Rng(3);
    const xs = draw(200000, () => r.lognormal(mu, sigma)).sort((a, b) => a - b);
    expect(xs[Math.floor(xs.length * 0.05)] / 10000).toBeCloseTo(1, 1);
    expect(xs[Math.floor(xs.length * 0.95)] / 1000000).toBeCloseTo(1, 1);
  });
});

describe('simulate', () => {
  const base: ScenarioInput = {
    iterations: 50000,
    years: 1,
    seed: 2026,
    buckets: [
      { bucket: 'EXT_WEB:PATCH_MANAGED', tefMean: 6, tefStrength: 20, vulnMean: 0.1, vulnStrength: 100,
        primaryLoss: { low: 20000, high: 500000 }, secondaryProbability: 0.2, secondaryLoss: { low: 10000, high: 200000 } },
      { bucket: 'DATA_STORE:UNMANAGED', tefMean: 1, tefStrength: 5, vulnMean: 0.3, vulnStrength: 20,
        primaryLoss: { low: 50000, high: 2000000 }, secondaryProbability: 0 },
    ],
  };

  it('reproduces a run exactly from its seed', () => {
    const a = simulate({ ...base, iterations: 5000 });
    const b = simulate({ ...base, iterations: 5000 });
    expect([a.p10, a.p50, a.p90, a.mean]).toEqual([b.p10, b.p50, b.p90, b.mean]);
  });

  it('mean annual loss matches the analytic expectation within 3%', () => {
    const r = simulate(base);
    expect(Math.abs(r.mean / analyticMean(base) - 1)).toBeLessThan(0.03);
  });

  it('percentiles are ordered and bucket shares sum to 1', () => {
    const r = simulate(base);
    expect(r.p10).toBeLessThanOrEqual(r.p50);
    expect(r.p50).toBeLessThanOrEqual(r.p90);
    expect(r.p90).toBeLessThanOrEqual(r.p99);
    expect(r.buckets.reduce((s, b) => s + b.shareOfMean, 0)).toBeCloseTo(1, 6);
    expect(r.engineVersion).toMatch(/^fair-mc-/);
  });

  it('weaker evidence gives a wider interval for the same expected loss', () => {
    const strong = simulate({ ...base, buckets: [{ ...base.buckets[0], tefStrength: 100 }] });
    const weak = simulate({ ...base, buckets: [{ ...base.buckets[0], tefStrength: 0.5 }] });
    expect(weak.p90 - weak.p10).toBeGreaterThan(strong.p90 - strong.p10);
  });

  it('a zero-frequency bucket produces no loss', () => {
    const r = simulate({ ...base, buckets: [{ ...base.buckets[0], tefMean: 0 }] });
    expect(r.mean).toBe(0);
    expect(r.probNoLoss).toBe(1);
  });

  it('scales with the horizon', () => {
    const one = simulate(base);
    const three = simulate({ ...base, years: 3 });
    expect(three.mean / one.mean).toBeCloseTo(3, 0);
  });

  it('rejects invalid input', () => {
    expect(() => simulate({ ...base, buckets: [] })).toThrow();
    expect(() => simulate({ ...base, buckets: [{ ...base.buckets[0], primaryLoss: { low: 10, high: 5 } }] })).toThrow();
    expect(() => simulate({ ...base, buckets: [{ ...base.buckets[0], vulnMean: 1.5 }] })).toThrow();
  });

  it('starter inputs are valid and weak', () => {
    const b = starterBucketInput('EXT_WEB:UNMANAGED', 900000);
    const r = simulate({ buckets: [b], iterations: 2000, years: 1, seed: 1 });
    expect(r.mean).toBeGreaterThan(0);
    expect(b.tefStrength).toBeLessThanOrEqual(1);
  });
});
