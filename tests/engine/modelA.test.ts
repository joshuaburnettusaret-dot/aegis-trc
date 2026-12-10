import { toCanonicalTier, controlOutcome, countsTowardTef } from '../../src/engine/crosswalk';
import { computePosteriors, assetRisks, dedupDetections, headlineConfidence, simulatePortfolio, DEFAULT_MODEL_PARAMS as P, ModelAsset, ModelFinding } from '../../src/engine/modelA';

const asset = (id: string, cls = 'INT_SERVER', ctl = 'LEGACY_UNSUPPORTED', value: number | null = 1_000_000, entity = 'e1'): ModelAsset =>
  ({ id, entity_id: entity, name: id, asset_class: cls, primary_control: ctl, criticality: 'high', value, scanned: true });
const finding = (id: string, asset_id: string, outcome: 'failed' | 'held', status: 'open' | 'resolved' = 'open'): ModelFinding =>
  ({ id, asset_id, cve: 'CVE-2026-0001', title: null, canonical_tier: outcome === 'failed' ? 'Critical' : 'Medium', control_outcome: outcome, status, cvss: 9.8 });

describe('severity crosswalk v1', () => {
  it('maps CVSS by outcome-based tiers', () => {
    expect(toCanonicalTier({ cvss: 9.8, exploit_available: true }).tier).toBe('Critical');
    expect(toCanonicalTier({ cvss: 9.8, exploit_available: false }).tier).toBe('High');
    expect(toCanonicalTier({ cvss: 7.5 }).tier).toBe('High');
    expect(toCanonicalTier({ cvss: 5 }).tier).toBe('Medium');
    expect(toCanonicalTier({ cvss: 2 }).tier).toBe('Low');
  });
  it('maps vendor-native labels and flags unknown ones', () => {
    expect(toCanonicalTier({ native_severity: 'Sev 1' }).tier).toBe('Critical');
    expect(toCanonicalTier({ native_severity: 'High' }).tier).toBe('High');
    expect(toCanonicalTier({ native_severity: 'Informational' }).tier).toBe('Low');
    expect(toCanonicalTier({ native_severity: 'weird' })).toEqual({ tier: 'Medium', recognised: false });
  });
  it('applies GRL 1 and GRL 2', () => {
    expect(controlOutcome('Critical', true)).toBe('failed');
    expect(controlOutcome('High', false)).toBe('held');
    expect(controlOutcome('Medium', true)).toBe('held');
    expect(countsTowardTef('High')).toBe(true);
    expect(countsTowardTef('Medium')).toBe(false);
  });
});

describe('Model A posteriors', () => {
  const assets = [asset('a1'), asset('a2'), asset('a3'), asset('w1', 'EXT_WEB', 'PATCH_MANAGED', 500_000)];
  it('open exploitable findings raise the bucket vulnerability above the prior', () => {
    const none = computePosteriors({ assets, findings: [], tefEvents: [], params: P, valueScale: 1 });
    const some = computePosteriors({ assets, findings: [finding('f1', 'a1', 'failed'), finding('f2', 'a2', 'failed')], tefEvents: [], params: P, valueScale: 1 });
    const k = 'INT_SERVER:LEGACY_UNSUPPORTED@e1';
    const p0 = none.find((b) => b.key === k)!.vuln.mean;
    const p1 = some.find((b) => b.key === k)!.vuln.mean;
    expect(p1).toBeGreaterThan(p0);
    expect(some.find((b) => b.key === k)!.ale).toBeGreaterThan(none.find((b) => b.key === k)!.ale);
  });
  it('resolved findings and held outcomes do not count as failed', () => {
    const b = computePosteriors({ assets, findings: [finding('f1', 'a1', 'failed', 'resolved'), finding('f2', 'a2', 'held')], tefEvents: [], params: P, valueScale: 1 });
    expect(b.find((x) => x.key.startsWith('INT_SERVER'))!.vuln.failed).toBe(0);
  });
  it('detections raise TEF and thin buckets report global tier source', () => {
    const ev = Array.from({ length: 30 }, (_, i) => ({ entity_id: 'e1', asset_class: 'EXT_WEB', primary_control: 'PATCH_MANAGED', occurred_at: new Date(Date.now() - i * 86_400_000).toISOString() }));
    const b = computePosteriors({ assets, findings: [], tefEvents: ev, params: P, valueScale: 1 }).find((x) => x.asset_class === 'EXT_WEB')!;
    expect(b.tef.mean).toBeGreaterThan(P.tier1.tefPerAssetYear.EXT_WEB);
    expect(b.tef.tierSource).toBe('bucket');
    expect(b.vuln.tierSource).toBe('global');
  });
  it('remediating a failed asset reduces risk; clean assets show no reduction', () => {
    const fs = [finding('f1', 'a1', 'failed'), finding('f1b', 'a1', 'failed')];
    const b = computePosteriors({ assets, findings: fs, tefEvents: [], params: P, valueScale: 1 });
    const r = assetRisks(b, assets, fs, P, 1);
    expect(r[0].asset_id).toBe('a1');
    expect(r[0].reductionIfRemediated).toBeGreaterThan(0);
    expect(r[0].failedFindings).toBe(2);
    expect(r.find((x) => x.asset_id === 'a2')!.reductionIfRemediated).toBe(0);
    const bucketAle = b.find((x) => x.key.startsWith('INT_SERVER'))!.ale;
    const sumAssets = r.filter((x) => x.bucket.startsWith('INT_SERVER')).reduce((s, x) => s + x.ale, 0);
    expect(sumAssets).toBeCloseTo(bucketAle, 6);
  });
  it('uses default values by criticality when value is missing, and simulates the portfolio', () => {
    const b = computePosteriors({ assets: [asset('x', 'INT_SERVER', 'UNMANAGED', null)], findings: [], tefEvents: [], params: P, valueScale: 0.9 });
    expect(b[0].loss.valuesEstimated).toBe(1);
    expect(b[0].loss.meanValue).toBeCloseTo(400_000 * 0.9); // scale argument kept for callers that convert
    const sim = simulatePortfolio(b, 20000, 1)!;
    expect(Math.abs(sim.mean - b[0].ale) / b[0].ale).toBeLessThan(0.1);
    expect(['low', 'medium', 'high']).toContain(headlineConfidence(b));
  });
  it('dedups multi-source detections within the window (GRL 4)', () => {
    const t = '2026-12-01T10:00:00Z';
    const ev = [
      { entity_id: 'e', asset_class: 'EXT_WEB', signature: 's', occurred_at: t },
      { entity_id: 'e', asset_class: 'EXT_WEB', signature: 's', occurred_at: '2026-12-01T10:10:00Z' },
      { entity_id: 'e', asset_class: 'EXT_WEB', signature: 's', occurred_at: '2026-12-01T10:30:00Z' },
      { entity_id: 'e', asset_class: 'EXT_WEB', signature: 'other', occurred_at: t },
    ];
    expect(dedupDetections(ev, 15)).toHaveLength(3);
  });
});
