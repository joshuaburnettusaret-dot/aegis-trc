import vcdb from '../../reference/vcdb/losses.json';
import {
  blendRange, credibility, externalEvidence, fitRange, naicsSector, sizeGroup, type ExternalLossEvent, type ExternalLossLibrary,
} from '../../src/engine/externalLoss';
import { computePosteriors, DEFAULT_MODEL_PARAMS as P, type ModelAsset } from '../../src/engine/modelA';

const LIB = vcdb as unknown as ExternalLossLibrary;
const S = P.loss.external;
const ev = (over: Partial<ExternalLossEvent>): ExternalLossEvent => ({
  id: Math.random().toString(36), year: 2020, classes: ['EXT_WEB'], actions: ['hacking'], ransomware: false, industry: '52', size: 'large',
  country: 'US', total_usd: 1_000_000, primary_usd: null, secondary_usd: null, reference: null, ...over,
});
const lib = (events: ExternalLossEvent[]): ExternalLossLibrary => ({ ...LIB, events });

describe('public breach-loss library (VCDB)', () => {
  it('ships with attribution, licence and 2025 USD amounts', () => {
    expect(LIB.license).toBe('CC BY-SA 4.0');
    expect(LIB.attribution).toMatch(/VERIS Community Database/);
    expect(LIB.price_year).toBe(2025);
    expect(LIB.events.length).toBeGreaterThan(200);
    expect(LIB.events.every((e) => e.total_usd > 0 && e.total_usd <= 50e9)).toBe(true);
  });

  it('normalises NAICS sectors and size bands', () => {
    expect(naicsSector('334111')).toBe('31');
    expect(naicsSector('45')).toBe('44');
    expect(naicsSector('522110')).toBe('52');
    expect(naicsSector(null)).toBeNull();
    expect(sizeGroup('101-1000')).toBe('small');
    expect(sizeGroup('100000+')).toBe('large');
  });

  it('fits a 90% range around the log-mean', () => {
    const r = fitRange([1e5, 1e6, 1e7])!;
    expect(Math.sqrt(r.low * r.high)).toBeCloseTo(1e6, -2);
    expect(r.high / r.low).toBeGreaterThan(100);
    expect(fitRange([5])).toBeNull();
  });

  it('matches the narrowest level with enough incidents and ignores insider/error/physical incidents', () => {
    const events = [
      ...Array.from({ length: 6 }, () => ev({ industry: '52', size: 'small', total_usd: 200_000 })),
      ...Array.from({ length: 6 }, () => ev({ industry: '62', size: 'large', total_usd: 9_000_000 })),
      ...Array.from({ length: 20 }, () => ev({ actions: ['misuse'], total_usd: 1e9 })),
    ];
    const bank = externalEvidence(lib(events), 'EXT_WEB', { industry: '522110', size: 'small' }, S);
    expect(bank.primary).toMatchObject({ level: 'class+industry+size', n: 6 });
    expect(bank.primary!.high).toBeLessThan(1e6);
    const retail = externalEvidence(lib(events), 'EXT_WEB', { industry: '44', size: null }, S);
    expect(retail.primary).toMatchObject({ level: 'class', n: 12 });
    expect(externalEvidence(lib(events), 'OT_ICS', { industry: null, size: null }, S).primary).toMatchObject({ level: 'all', n: 12 });
    expect(bank.secondary).toBeNull(); // no itemised secondary losses
  });

  it('caps the public weight and blends in log space', () => {
    expect(credibility(5, S)).toBeCloseTo(0.2);
    expect(credibility(500, S)).toBe(0.5);
    const b = blendRange({ low: 1e4, high: 1e6 }, { low: 1e6, high: 1e8 }, 0.5);
    expect(b.low).toBeCloseTo(1e5);
    expect(b.high).toBeCloseTo(1e7);
  });

  it('Model A blends public evidence into loss ranges and records provenance', () => {
    const assets: ModelAsset[] = [{ id: 'a', entity_id: 'e', name: 'web', asset_class: 'EXT_WEB', primary_control: 'UNMANAGED', criticality: 'high', value: 500_000, scanned: true }];
    const base = computePosteriors({ assets, findings: [], tefEvents: [], params: P, valueScale: 1 })[0];
    const withExt = computePosteriors({ assets, findings: [], tefEvents: [], params: P, valueScale: 1,
      external: { lib: LIB, profile: { industry: null, size: null }, usdRate: 0.9 } })[0];
    expect(base.loss.external).toBeUndefined();
    expect(withExt.loss.external?.primary?.n).toBeGreaterThanOrEqual(5);
    expect(withExt.loss.external?.valueBased.primary).toEqual(base.loss.primary);
    expect(withExt.loss.primary).not.toEqual(base.loss.primary);
    const off = computePosteriors({ assets, findings: [], tefEvents: [], params: { ...P, loss: { ...P.loss, external: { ...S, maxWeight: 0 } } },
      valueScale: 1, external: { lib: LIB, profile: { industry: null, size: null }, usdRate: 1 } })[0];
    expect(off.loss.primary).toEqual(base.loss.primary);
  });
});
