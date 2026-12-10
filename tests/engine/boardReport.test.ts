import { buildBoardReport, keyMessages, money } from '../../src/lib/boardReport';
import type { RiskRun, RiskRunSummary } from '../../src/hooks/useRiskRegister';

const run = {
  id: 'r2', tenant_id: 't', trigger: 'schedule', engine_version: 'fair-mc-1.0.0', model_version: 'model-a-1',
  params_version: 'params-1.3-working-default', crosswalk_version: 'cw-1', iterations: 10000, seed: 1, currency: 'EUR',
  p10: 1000, p50: 50000, p90: 400000, mean: 120000, confidence: 'medium', open_findings: 12, is_demo: false,
  created_at: '2026-12-10T10:00:00Z',
  results: {
    p95: 600000, p99: 1500000, probNoLoss: 0.42,
    assets: [
      { asset_id: 'a1', entity_id: 'e', bucket: 'b', ale: 20000, failed: true, openFindings: 3, failedFindings: 1, reductionIfRemediated: 15000, name: 'web-1' },
      { asset_id: 'a2', entity_id: 'e', bucket: 'b', ale: 90000, failed: true, openFindings: 5, failedFindings: 2, reductionIfRemediated: 60000, name: 'db-1' },
    ],
    findings: [
      { id: 'f1', asset_id: 'a2', asset_name: 'db-1', cve: 'CVE-2024-0001', title: null, canonical_tier: 'Critical', control_outcome: 'failed', cvss: 9.8, riskShare: 30000, kev: true },
      { id: 'f2', asset_id: 'a1', asset_name: 'web-1', cve: null, title: 'Old TLS', canonical_tier: 'Medium', control_outcome: 'held', cvss: 5, riskShare: 0 },
    ],
    assetsTotal: 40, failedFindings: 3,
    externalLoss: { source: 'VCDB', license: 'CC BY-SA 4.0', attribution: 'VERIS Community Database', sourceDate: null, priceYear: 2025, used: true, usdRate: 1.08, profile: null, bucketsUsing: 2 },
  },
} as unknown as RiskRun;

const hist = (created_at: string, mean: number, currency: 'USD' | 'EUR' = 'EUR') =>
  ({ id: created_at, created_at, mean, p50: 0, p90: 0, currency, open_findings: 0, trigger: 'schedule', params_version: 'x' }) as RiskRunSummary;

describe('board report', () => {
  const rep = buildBoardReport({
    organisation: 'Acme', isDemo: false, run,
    history: [hist('2026-10-01T00:00:00Z', 80000), hist('2026-11-05T00:00:00Z', 100000), hist('2026-12-01T00:00:00Z', 110000), hist('2026-11-01T00:00:00Z', 5, 'USD')],
    debt: { total: 12, overdue: 4, overdueReduction: 45000 },
    now: new Date('2026-12-10T12:00:00Z'),
  });

  it('ranks assets by expected loss and keeps only fixes that remove loss', () => {
    expect(rep.topAssets.map((a) => a.name)).toEqual(['db-1', 'web-1']);
    expect(rep.topFixes).toHaveLength(1);
    expect(rep.topFixes[0]).toMatchObject({ finding: 'CVE-2024-0001', kev: true, reduction: 30000 });
  });

  it('compares with the latest run at least four weeks older, same currency', () => {
    expect(rep.change?.since).toBe('2026-11-05T00:00:00Z');
    expect(rep.change?.pct).toBeCloseTo(0.2, 6);
  });

  it('labels working-default parameters and credits public data sources', () => {
    expect(rep.basis.join(' ')).toMatch(/working defaults, not yet calibrated/);
    expect(rep.sources.join(' ')).toMatch(/VERIS Community Database \(CC BY-SA 4.0\)/);
  });

  it('writes key messages in money', () => {
    const text = keyMessages(rep).join(' ');
    expect(text).toContain(money(120000, 'EUR'));
    expect(text).toMatch(/up 20%/);
    expect(text).toMatch(/4 findings are past their remediation deadline/);
    expect(text).toMatch(/Chance of no loss at all in a year: 42%/);
  });

  it('formats money without characters the PDF fonts lack', () => {
    expect(money(1234567, 'EUR')).toBe('€1,234,567');
    expect(money(null, 'USD')).toBe('—');
  });

  it('has no change line when there is no older run', () => {
    expect(buildBoardReport({ organisation: 'A', isDemo: true, run, history: [], debt: null }).change).toBeNull();
  });
});
