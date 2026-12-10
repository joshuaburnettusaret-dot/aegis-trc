/**
 * Board report: a one-glance summary of cyber risk in money, built only from the organisation's
 * latest risk run and its history. buildBoardReport is pure (tested); renderBoardReportPdf draws it.
 */
import type { RiskRun, RiskRunSummary } from '@/hooks/useRiskRegister';

export interface DebtSummary { total: number; overdue: number; overdueReduction: number }

export interface BoardReport {
  organisation: string;
  isDemo: boolean;
  generatedAt: string;
  runAt: string;
  currency: 'USD' | 'EUR';
  headline: { mean: number; p50: number; p90: number; p95: number | null; p99: number | null; probNoLoss: number | null; confidence: string };
  change: { since: string; meanBefore: number; meanNow: number; pct: number } | null;
  topAssets: Array<{ name: string; ale: number; openFindings: number; reduction: number }>;
  topFixes: Array<{ asset: string; finding: string; tier: string; reduction: number; kev: boolean }>;
  debt: DebtSummary | null;
  basis: string[];
  sources: string[];
}

export function money(v: number | null | undefined, currency: 'USD' | 'EUR') {
  if (v == null || !Number.isFinite(v)) return '—';
  // Fixed locale and plain spaces: the PDF's built-in fonts have no narrow no-break space.
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 0 }).format(v).replace(/[\u00a0\u202f]/g, ' ');
}
const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;

export function buildBoardReport(input: {
  organisation: string; isDemo: boolean; run: RiskRun; history: RiskRunSummary[]; debt: DebtSummary | null; now?: Date;
}): BoardReport {
  const { run } = input;
  const r = run.results ?? {};
  const cur = run.currency;
  const now = input.now ?? new Date();

  // Change against the latest run at least 28 days older than this one, in the same currency.
  const cutoff = new Date(run.created_at).getTime() - 28 * 86_400_000;
  const before = [...input.history].filter((h) => h.currency === cur && new Date(h.created_at).getTime() <= cutoff).at(-1);
  const change = before && Number(before.mean) > 0
    ? { since: before.created_at, meanBefore: Number(before.mean), meanNow: Number(run.mean), pct: Number(run.mean) / Number(before.mean) - 1 }
    : null;

  const topAssets = [...(r.assets ?? [])].sort((a, b) => b.ale - a.ale).slice(0, 10)
    .map((a) => ({ name: a.name || 'Unnamed asset', ale: a.ale, openFindings: a.openFindings, reduction: a.reductionIfRemediated }));
  const topFixes = (r.findings ?? []).filter((f) => f.riskShare > 0).slice(0, 10)
    .map((f) => ({ asset: f.asset_name || 'Unnamed asset', finding: f.cve ?? f.title ?? 'Finding', tier: f.canonical_tier, reduction: f.riskShare, kev: !!f.kev }));

  const basis = [
    `${run.open_findings.toLocaleString('en-GB')} open findings` +
      (r.assetsTotal != null ? ` on ${r.assetsTotal.toLocaleString('en-GB')} assets` : '') +
      (r.failedFindings != null ? `, ${r.failedFindings.toLocaleString('en-GB')} of them exploitable` : '') + '.',
    `${run.iterations.toLocaleString('en-GB')} Monte Carlo simulated years (FAIR model; engine ${run.engine_version}, model ${run.model_version}).`,
    `Model parameters ${run.params_version}${/working-default/.test(run.params_version) ? ': working defaults, not yet calibrated to this organisation' : ''}.`,
    `Confidence in this estimate: ${run.confidence}.`,
  ];
  if (r.customerLoss?.incidents) basis.push(`Calibrated with ${r.customerLoss.incidents} of the organisation's own recorded incident losses.`);
  const sources: string[] = [];
  if (r.exploitIntel?.kevCatalog) sources.push(`Known exploited vulnerabilities: CISA KEV catalogue ${r.exploitIntel.kevCatalog}.`);
  if (r.exploitIntel?.epssDate) sources.push(`Exploit likelihood: FIRST EPSS scores of ${r.exploitIntel.epssDate}.`);
  if (r.externalLoss?.used) sources.push(`Public breach losses: ${r.externalLoss.attribution} (${r.externalLoss.license}).`);

  return {
    organisation: input.organisation,
    isDemo: input.isDemo || run.is_demo,
    generatedAt: now.toISOString(),
    runAt: run.created_at,
    currency: cur,
    headline: {
      mean: Number(run.mean), p50: Number(run.p50), p90: Number(run.p90),
      p95: r.p95 ?? null, p99: r.p99 ?? null, probNoLoss: r.probNoLoss ?? null, confidence: run.confidence,
    },
    change,
    topAssets,
    topFixes,
    debt: input.debt,
    basis,
    sources,
  };
}

/** Plain-language sentences for the top of the report. */
export function keyMessages(rep: BoardReport): string[] {
  const c = rep.currency;
  const out = [
    `Expected annual cyber loss: ${money(rep.headline.mean, c)}. In a typical year losses are about ${money(rep.headline.p50, c)}; in a bad year (1 in 10) they reach ${money(rep.headline.p90, c)}.`,
  ];
  if (rep.headline.p99 != null) out.push(`A severe year (1 in 100) could cost ${money(rep.headline.p99, c)}.`);
  if (rep.headline.probNoLoss != null) out.push(`Chance of no loss at all in a year: ${pct(rep.headline.probNoLoss)}.`);
  if (rep.change) {
    const dir = rep.change.pct >= 0 ? 'up' : 'down';
    out.push(`Expected loss is ${dir} ${pct(Math.abs(rep.change.pct))} since ${new Date(rep.change.since).toLocaleDateString('en-GB')} (was ${money(rep.change.meanBefore, c)}).`);
  }
  const fix = rep.topFixes.slice(0, 5).reduce((s, f) => s + f.reduction, 0);
  if (fix > 0) out.push(`Fixing the five most valuable findings would remove about ${money(fix, c)} of expected annual loss.`);
  if (rep.debt && rep.debt.overdue > 0) {
    out.push(`${rep.debt.overdue.toLocaleString('en-GB')} findings are past their remediation deadline; fixing them removes ${money(rep.debt.overdueReduction, c)} a year.`);
  }
  return out;
}

/** Draws the report as an A4 PDF and returns it (jsPDF loads only when a report is downloaded). */
export async function renderBoardReportPdf(rep: BoardReport) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 16;
  let y = M;
  const c = rep.currency;
  const ensure = (h: number) => { if (y + h > 297 - M - 8) { doc.addPage(); y = M; } };
  const text = (s: string, size = 10, style: 'normal' | 'bold' = 'normal', color = 30) => {
    doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(color);
    const lines = doc.splitTextToSize(s, W - 2 * M) as string[];
    ensure(lines.length * (size * 0.42 + 1));
    doc.text(lines, M, y);
    y += lines.length * (size * 0.42 + 1);
  };
  const heading = (s: string) => { y += 3; ensure(12); text(s, 13, 'bold', 20); y += 1; };
  const table = (head: string[], rows: string[][], widths: number[], alignRight: boolean[]) => {
    const row = (cells: string[], bold: boolean) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(9); doc.setTextColor(bold ? 20 : 40);
      const wrapped = cells.map((cell, i) => doc.splitTextToSize(cell, widths[i] - 2) as string[]);
      const h = Math.max(...wrapped.map((w) => w.length)) * 4.2 + 1.5;
      ensure(h);
      let x = M;
      wrapped.forEach((w, i) => {
        if (alignRight[i]) doc.text(w, x + widths[i] - 1, y + 3.5, { align: 'right' }); else doc.text(w, x + 1, y + 3.5);
        x += widths[i];
      });
      y += h;
      doc.setDrawColor(220); doc.line(M, y, W - M, y);
    };
    row(head, true);
    rows.forEach((r) => row(r, false));
    y += 2;
  };

  // Title block
  doc.setFillColor(15, 23, 42); doc.rect(0, 0, W, 30, 'F');
  doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
  doc.text('Cyber risk in financial terms', M, 14);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text(`${rep.organisation} · risk run of ${new Date(rep.runAt).toLocaleDateString('en-GB')} · figures in ${c}`, M, 22);
  y = 38;
  if (rep.isDemo) { text('DEMO DATA: illustrative organisation, not a real assessment.', 10, 'bold', 160); y += 1; }

  heading('Key messages');
  keyMessages(rep).forEach((m) => { text(`•  ${m}`, 10); y += 0.8; });

  heading('Annual loss exposure');
  table(['Measure', 'Amount'], [
    ['Expected annual loss (average)', money(rep.headline.mean, c)],
    ['Typical year (median, P50)', money(rep.headline.p50, c)],
    ['Bad year (1 in 10, P90)', money(rep.headline.p90, c)],
    ...(rep.headline.p95 != null ? [['Very bad year (1 in 20, P95)', money(rep.headline.p95, c)]] : []),
    ...(rep.headline.p99 != null ? [['Severe year (1 in 100, P99)', money(rep.headline.p99, c)]] : []),
  ], [120, 58], [false, true]);

  if (rep.topAssets.length) {
    heading('Where the risk sits: top assets');
    table(['Asset', 'Expected annual loss', 'Open findings', 'Removed by fixing'],
      rep.topAssets.map((a) => [a.name, money(a.ale, c), a.openFindings.toLocaleString('en-GB'), money(a.reduction, c)]),
      [70, 40, 28, 40], [false, true, true, true]);
  }
  if (rep.topFixes.length) {
    heading('Most valuable fixes');
    table(['Asset', 'Finding', 'Severity', 'Loss removed / year'],
      rep.topFixes.map((f) => [f.asset, f.finding + (f.kev ? ' (known exploited)' : ''), f.tier, money(f.reduction, c)]),
      [55, 63, 22, 38], [false, false, false, true]);
  }
  if (rep.debt) {
    heading('Security debt');
    text(`${rep.debt.total.toLocaleString('en-GB')} open findings; ${rep.debt.overdue.toLocaleString('en-GB')} past their remediation deadline ` +
      `(Critical 15, High 30, Medium 90, Low 180 days: working defaults). Fixing the overdue findings removes ${money(rep.debt.overdueReduction, c)} of expected annual loss.`);
  }

  heading('How these figures were produced');
  rep.basis.forEach((b) => text(`•  ${b}`, 9));
  rep.sources.forEach((s) => text(`•  ${s}`, 9));
  y += 2;
  text('These are model estimates of possible losses from known security issues, not an audit, certification or guarantee. ' +
    'They change as findings are fixed or new telemetry arrives.', 8.5, 'normal', 90);

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(120);
    doc.text(`AEGIS-TRC · generated ${new Date(rep.generatedAt).toLocaleString('en-GB')} · page ${i} of ${pages}`, M, 297 - 8);
  }
  return doc;
}
