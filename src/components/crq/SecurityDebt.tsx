import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { formatMoney } from '@/hooks/useCrqData';
import { useLatestRiskRun } from '@/hooks/useRiskRegister';
import { EmptyState } from '@/components/crq/SampleDataNotice';

/**
 * Remediation deadlines by canonical tier. Working defaults in line with common practice
 * (CISA BOD 22-01 gives two weeks for known-exploited CVEs); not yet configurable per organisation.
 */
export const REMEDIATION_DAYS: Record<string, number> = { Critical: 15, High: 30, Medium: 90, Low: 180 };
const BANDS = [
  { label: '0–30 days', max: 30 },
  { label: '31–90 days', max: 90 },
  { label: '91–180 days', max: 180 },
  { label: 'Over 180 days', max: Infinity },
];

interface DebtCounts { total: number; age_30: number; age_90: number; age_180: number; age_over: number; overdue: number }

/** Open-finding counts computed in the database, so they stay exact at any size. */
export function useDebtCounts() {
  const tenantId = useAuth().currentTenant?.tenant_id;
  return useQuery(['debt-counts', tenantId], async () => {
    const { data, error } = await getSupabase().rpc('security_debt_counts', {
      p_tenant: tenantId, p_critical: REMEDIATION_DAYS.Critical, p_high: REMEDIATION_DAYS.High,
      p_medium: REMEDIATION_DAYS.Medium, p_low: REMEDIATION_DAYS.Low,
    });
    if (error) throw new Error(error.message);
    const r = ((data ?? []) as Array<Record<keyof DebtCounts, number | string>>)[0];
    const n = (k: keyof DebtCounts) => Number(r?.[k] ?? 0);
    return { total: n('total'), age_30: n('age_30'), age_90: n('age_90'), age_180: n('age_180'), age_over: n('age_over'), overdue: n('overdue') };
  }, { enabled: !!tenantId });
}

/**
 * Counts come from the database; money comes from the latest risk run, which values the open findings
 * that carry risk (up to 2,000, highest first). Findings it leaves out add nothing to the money figures.
 */
export function useSecurityDebt() {
  const counts = useDebtCounts();
  const run = useLatestRiskRun();
  return useMemo(() => {
    const now = Date.now();
    const valued = (run.data?.results.findings ?? []).filter((f) => f.first_seen_at).map((f) => {
      const age = Math.max(0, Math.floor((now - new Date(f.first_seen_at!).getTime()) / 86_400_000));
      const due = REMEDIATION_DAYS[f.canonical_tier] ?? 180;
      return { ...f, age, overdueBy: age - due, reduction: f.riskShare ?? 0, kev: !!f.kev };
    });
    const c = counts.data;
    const bandCounts = [c?.age_30 ?? 0, c?.age_90 ?? 0, c?.age_180 ?? 0, c?.age_over ?? 0];
    const bands = BANDS.map((b, i) => {
      const lo = i === 0 ? -1 : BANDS[i - 1].max;
      const inBand = valued.filter((r) => r.age > lo && r.age <= b.max);
      return { label: b.label, count: bandCounts[i], reduction: inBand.reduce((s, r) => s + r.reduction, 0) };
    });
    const overdue = valued.filter((r) => r.overdueBy > 0).sort((a, b) => b.reduction - a.reduction || b.overdueBy - a.overdueBy);
    return {
      loading: counts.isLoading || run.isLoading,
      currency: (run.data?.currency ?? 'USD') as 'USD' | 'EUR',
      runDate: run.data?.created_at ?? null,
      total: c?.total ?? 0,
      bands,
      overdue,
      overdueCount: c?.overdue ?? 0,
      overdueReduction: overdue.reduce((s, r) => s + r.reduction, 0),
    };
  }, [counts.data, counts.isLoading, run.data, run.isLoading]);
}

/** Tech Debt tab: open findings by age, and those past their remediation deadline, valued in money. */
export function SecurityDebt() {
  const d = useSecurityDebt();
  if (d.loading) return <p className="text-slate-400">Loading…</p>;
  if (d.total === 0) {
    return <EmptyState title="No open findings" body="Security debt appears once scanners or EDR tools report open vulnerabilities." />;
  }
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Stat title="Open findings" value={d.total.toLocaleString()} note="Vulnerabilities and exposures not yet fixed" />
        <Stat title="Past remediation deadline" value={d.overdueCount.toLocaleString()}
          note={`Critical ${REMEDIATION_DAYS.Critical} d, High ${REMEDIATION_DAYS.High} d, Medium ${REMEDIATION_DAYS.Medium} d, Low ${REMEDIATION_DAYS.Low} d (working defaults)`} />
        <Stat title="Loss avoidable by fixing overdue items" value={formatMoney(d.overdueReduction, d.currency)}
          note={d.runDate ? `Reduction in expected annual loss · risk run ${new Date(d.runDate).toLocaleDateString()}` : 'Calculate risk to value these'} />
      </div>

      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white">Open findings by age</CardTitle>
          <CardDescription className="text-slate-400">Days since the finding was first reported, and the expected annual loss removed by fixing them.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-slate-300">Age</TableHead>
                <TableHead className="text-slate-300 text-right">Findings</TableHead>
                <TableHead className="text-slate-300 text-right">Avoidable annual loss</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.bands.map((b) => (
                <TableRow key={b.label}>
                  <TableCell className="text-white">{b.label}</TableCell>
                  <TableCell className="text-slate-200 text-right tabular-nums">{b.count.toLocaleString()}</TableCell>
                  <TableCell className="text-slate-200 text-right tabular-nums">{formatMoney(b.reduction, d.currency)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white">Overdue findings, highest value first</CardTitle>
          <CardDescription className="text-slate-400">The 50 overdue findings whose fix removes the most expected annual loss.</CardDescription>
        </CardHeader>
        <CardContent>
          {d.overdueCount === 0 ? <p className="text-slate-300 text-sm">Nothing is past its remediation deadline.</p> : d.overdue.length === 0 ? <p className="text-slate-300 text-sm">Calculate risk to value the overdue findings.</p> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-slate-300">Asset</TableHead>
                  <TableHead className="text-slate-300">Finding</TableHead>
                  <TableHead className="text-slate-300">Severity</TableHead>
                  <TableHead className="text-slate-300 text-right">Days overdue</TableHead>
                  <TableHead className="text-slate-300 text-right">Avoidable annual loss</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.overdue.slice(0, 50).map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="text-white">{f.asset_name || '—'}</TableCell>
                    <TableCell className="text-slate-200">
                      {f.cve ?? f.title ?? 'Finding'}
                      {f.kev && <Badge variant="outline" className="ml-2 border-red-500 text-red-300">Known exploited</Badge>}
                    </TableCell>
                    <TableCell className="text-slate-200">{f.canonical_tier}</TableCell>
                    <TableCell className="text-slate-200 text-right tabular-nums">{f.overdueBy}</TableCell>
                    <TableCell className="text-slate-200 text-right tabular-nums">{f.reduction > 0 ? formatMoney(f.reduction, d.currency) : '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-slate-300">{title}</CardTitle></CardHeader>
      <CardContent>
        <div className="text-2xl font-bold text-white">{value}</div>
        <p className="text-xs text-slate-400 mt-1">{note}</p>
      </CardContent>
    </Card>
  );
}
