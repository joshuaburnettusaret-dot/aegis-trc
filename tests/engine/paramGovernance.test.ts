import { DEFAULT_MODEL_PARAMS } from '../../src/engine/modelA';
import { applyEdits, diffParams, flattenParams, validateProposal } from '../../src/engine/paramGovernance';

describe('model parameter governance helpers', () => {
  it('flattens every numeric parameter with a label and group', () => {
    const leaves = flattenParams(DEFAULT_MODEL_PARAMS);
    expect(leaves.find((l) => l.path === 'tier1.tefPerAssetYear.EXT_WEB')).toMatchObject({ group: 'frequency', value: 2, label: 'Internet-facing web apps' });
    expect(leaves.find((l) => l.path === 'tier1.vulnByControl.UNMANAGED')).toMatchObject({ group: 'vulnerability', unit: 'probability' });
    expect(leaves.find((l) => l.path === 'loss.defaultValue.critical')).toMatchObject({ unit: 'reporting currency' });
    expect(leaves.some((l) => l.path === 'version')).toBe(false);
    expect(leaves.length).toBe(38);
  });

  it('applies edits without touching the original and reports the diff', () => {
    const next = applyEdits(DEFAULT_MODEL_PARAMS, { 'tier1.vulnByControl.UNMANAGED': 0.3, tefWindowDays: 180 });
    expect(DEFAULT_MODEL_PARAMS.tier1.vulnByControl.UNMANAGED).toBe(0.25);
    expect(diffParams(DEFAULT_MODEL_PARAMS, next).map((c) => [c.path, c.from, c.to])).toEqual([
      ['tier1.vulnByControl.UNMANAGED', 0.25, 0.3], ['tefWindowDays', 365, 180],
    ]);
  });

  it('rejects unknown paths', () => {
    expect(() => applyEdits(DEFAULT_MODEL_PARAMS, { 'tier1.vulnByControl.NEW_CLASS': 0.1 })).toThrow(/unknown parameter/);
  });

  it('accepts the defaults and rejects implausible or reshaped sets', () => {
    expect(validateProposal(DEFAULT_MODEL_PARAMS, DEFAULT_MODEL_PARAMS).problems).toEqual([]);
    const bad = (edits: Record<string, number>) => validateProposal(applyEdits(DEFAULT_MODEL_PARAMS, edits), DEFAULT_MODEL_PARAMS).problems;
    expect(bad({ 'tier1.vulnByControl.UNMANAGED': 1.5 }).join()).toMatch(/0 and 1|less than or equal|<=1/);
    expect(bad({ 'loss.primaryShareOfValue.low': 0.5 }).join()).toMatch(/low must be above 0 and below high/);
    expect(bad({ 'loss.defaultValue.low': 5_000_000 }).join()).toMatch(/ordered/);
    expect(bad({ tefWindowDays: 5 }).join()).toMatch(/30 to 3650/);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- deliberately adds an unknown key
    const extra = structuredClone(DEFAULT_MODEL_PARAMS) as any;
    extra.tier1.tefPerAssetYear.NEW = 1;
    expect(validateProposal(extra, DEFAULT_MODEL_PARAMS).problems.join()).toMatch(/no added or removed keys/);
    expect(validateProposal({ version: 'x' }, DEFAULT_MODEL_PARAMS).params).toBeUndefined();
  });
});
