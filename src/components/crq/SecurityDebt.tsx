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

interface OpenFinding { id: string; first_seen_at: string; canonical_tier: string; cve: string | null; title: string | null; asset_id: string }

export function useOpenFindings() {
  const tenantId = useAuth().currentTenant?.tenant_id;
  return useQuery(['open-findings', tenantId], async () => {
    const { data, error } = await getSupabase().from('findings')
      .select('id,first_seen_at,canonical_tier,cve,title,asset_id')
      .eq('tenant_id', tenantId).eq('status', 'open').limit(20000);
    if (error) throw new Error(error.message);
    return (data ?? []) as OpenFinding[];
  }, { enabled: !!tenantId });
}

export function useSecurityDebt() {
  const findings = useOpenFindings();
  const run = useLatestRiskRun();
  return useMemo(() => {
    const now = Date.now();
    const fromRun = new Map((run.data?.results.findings ?? []).map((f) => [f.id, f]));
    const rows = (findings.data ?? []).map((f) => {
      const age = Math.max(0, Math.floor((now - new Date(f.first_seen_at).getTime()) / 86_400_000));
      const due = REMEDIATION_DAYS[f.canonical_tier] ?? 180;
      const r = fromRun.get(f.id);
      return { ...f, age, overdueBy: age - due, reduction: r?.riskShare ?? 0, asset_name: r?.asset_name ?? '', kev: !!r?.kev };
    });
    const bands = BANDS.map((b, i) => {
      const lo = i === 0 ? -1 : BANDS[i - 1].max;
      const inBand = rows.filter((r) => r.age > lo && r.age <= b.max);
      return { label: b.label, count: inBand.length, reduction: inBand.reduce((s, r) => s + r.reduction, 0) };
    });
    const overdue = rows.filter((r) => r.overdueBy > 0).sort((a, b) => b.reduction - a.reduction || b.overdueBy - a.overdueBy);
    return {
      loading: findings.isLoading || run.isLoading,
      currency: (run.data?.currency ?? 'USD') as 'USD' | 'EUR',
      runDate: run.data?.created_at ?? null,
      total: rows.length,
      bands,
      overdue,
      overdueReduction: overdue.reduce((s, r) => s + r.reduction, 0),
    };
  }, [findings.data, findings.isLoading, run.data, run.isLoading]);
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
        <Stat title="Past remediation deadline" value={d.overdue.length.toLocaleString()}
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
          {d.overdue.length === 0 ? <p className="text-slate-300 text-sm">Nothing is past its remediation deadline.</p> : (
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
