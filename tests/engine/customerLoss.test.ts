import { computePosteriors, DEFAULT_MODEL_PARAMS as P, updateLossRange, type ModelAsset } from '../../src/engine/modelA';
import { IngestRequest } from '../../src/engine/ingestSchema';

const gm = (r: { low: number; high: number }) => Math.sqrt(r.low * r.high);

describe("organisation's own incident losses", () => {
  it('leaves the range alone without data', () => {
    expect(updateLossRange({ low: 1e4, high: 1e6 }, [], 3)).toEqual({ low: 1e4, high: 1e6 });
  });
  it('moves the centre toward observed losses in proportion to their count', () => {
    const prior = { low: 1e4, high: 1e6 }; // centre 1e5
    const one = updateLossRange(prior, [1e7], 3);
    const many = updateLossRange(prior, Array(30).fill(1e7), 3);
    expect(Math.log(gm(one))).toBeCloseTo((3 * Math.log(1e5) + Math.log(1e7)) / 4, 6);
    expect(gm(many)).toBeGreaterThan(gm(one));
    expect(gm(many)).toBeLessThan(1e7);
    expect(gm(many) / 1e7).toBeGreaterThan(0.6);
  });
  it('narrows the range when many consistent incidents agree', () => {
    const prior = { low: 1e4, high: 1e6 };
    const tight = updateLossRange(prior, [9e4, 1.1e5, 1e5, 9.5e4, 1.05e5, 1e5, 1e5, 1e5, 1e5, 1e5], 3);
    expect(tight.high / tight.low).toBeLessThan(prior.high / prior.low);
  });
  it('Model A applies own losses per asset class and records the prior', () => {
    const assets: ModelAsset[] = [
      { id: 'a', entity_id: 'e', name: 'srv', asset_class: 'INT_SERVER', primary_control: 'UNMANAGED', criticality: 'high', value: 400_000, scanned: true },
      { id: 'b', entity_id: 'e', name: 'web', asset_class: 'EXT_WEB', primary_control: 'UNMANAGED', criticality: 'high', value: 400_000, scanned: true },
    ];
    const base = computePosteriors({ assets, findings: [], tefEvents: [], params: P, valueScale: 1 });
    const own = computePosteriors({ assets, findings: [], tefEvents: [], params: P, valueScale: 1,
      customerLosses: [{ asset_class: 'INT_SERVER', primary: 2_000_000, secondary: 500_000 }] });
    const srv = own.find((b) => b.asset_class === 'INT_SERVER')!;
    const web = own.find((b) => b.asset_class === 'EXT_WEB')!;
    expect(srv.loss.customer).toMatchObject({ n: 1, nSecondary: 1, priorStrength: 3 });
    expect(gm(srv.loss.primary)).toBeGreaterThan(gm(base.find((b) => b.asset_class === 'INT_SERVER')!.loss.primary));
    expect(srv.loss.secondaryProbability).toBeGreaterThan(P.loss.secondaryProbabilityByClass.default);
    expect(web.loss.customer).toBeUndefined();
    expect(web.loss.primary).toEqual(base.find((b) => b.asset_class === 'EXT_WEB')!.loss.primary);
  });
  it('validates loss records', () => {
    const ok = { kind: 'loss', entity_id: '00000000-0000-4000-8000-000000000000', source_system: 'Manual entry',
      records: [{ loss_id: 'x', occurred_at: '2026-11-01T00:00:00Z', asset_class: 'INT_SERVER', primary_amount: 1000, currency: 'EUR' }] };
    expect(IngestRequest.safeParse(ok).success).toBe(true);
    expect(IngestRequest.safeParse({ ...ok, records: [{ ...ok.records[0], primary_amount: 0 }] }).success).toBe(false);
    expect(IngestRequest.safeParse({ ...ok, records: [{ ...ok.records[0], asset_class: undefined }] }).success).toBe(false);
    expect(IngestRequest.safeParse({ ...ok, records: [{ ...ok.records[0], currency: 'GBP' }] }).success).toBe(false);
  });
});
