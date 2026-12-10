import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Download, FileText } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/components/AuthProvider';
import { useLatestRiskRun, useRiskHistory } from '@/hooks/useRiskRegister';
import { useSecurityDebt } from '@/components/crq/SecurityDebt';
import { EmptyState } from '@/components/crq/SampleDataNotice';
import { buildBoardReport, keyMessages, money, renderBoardReportPdf } from '@/lib/boardReport';

/** Reports tab: the board summary on screen, and as a PDF to circulate. */
export function BoardReport() {
  const { currentTenant } = useAuth();
  const run = useLatestRiskRun();
  const history = useRiskHistory(365);
  const debt = useSecurityDebt();
  const [busy, setBusy] = useState(false);

  const report = useMemo(() => {
    if (!run.data || !currentTenant) return null;
    return buildBoardReport({
      organisation: currentTenant.name,
      isDemo: currentTenant.is_demo,
      run: run.data,
      history: history.data ?? [],
      debt: debt.loading ? null : { total: debt.total, overdue: debt.overdue.length, overdueReduction: debt.overdueReduction },
    });
  }, [run.data, history.data, debt, currentTenant]);

  if (run.isLoading) return <p className="text-slate-400">Loading…</p>;
  if (!report) {
    return <EmptyState title="No risk results yet" body="The board report appears once risk has been calculated from connected tools or imported findings." />;
  }
  const c = report.currency;

  const download = async () => {
    setBusy(true);
    try {
      const doc = await renderBoardReportPdf(report);
      const slug = (currentTenant?.slug ?? 'organisation').replace(/[^a-z0-9-]/gi, '');
      doc.save(`aegis-trc-board-report-${slug}-${report.runAt.slice(0, 10)}.pdf`);
    } catch (e) {
      toast.error(`Could not create the PDF: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-white flex items-center gap-2"><FileText className="h-5 w-5 text-blue-400" />Board report</CardTitle>
            <CardDescription className="text-slate-400">
              {report.organisation} · risk run of {new Date(report.runAt).toLocaleString()} · figures in {c}
              {report.isDemo && <Badge variant="outline" className="ml-2 border-amber-500 text-amber-300">Demo data</Badge>}
            </CardDescription>
          </div>
          <Button onClick={() => void download()} disabled={busy}>
            <Download className="h-4 w-4 mr-2" />{busy ? 'Preparing…' : 'Download PDF'}
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <h3 className="text-white font-semibold">Key messages</h3>
          <ul className="list-disc pl-5 space-y-1 text-slate-200">
            {keyMessages(report).map((m) => <li key={m}>{m}</li>)}
          </ul>
        </CardContent>
      </Card>

      {report.topFixes.length > 0 && (
        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader>
            <CardTitle className="text-white">Most valuable fixes</CardTitle>
            <CardDescription className="text-slate-400">Fixing each removes this much expected annual loss.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-slate-300">Asset</TableHead>
                  <TableHead className="text-slate-300">Finding</TableHead>
                  <TableHead className="text-slate-300">Severity</TableHead>
                  <TableHead className="text-slate-300 text-right">Loss removed / year</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.topFixes.map((f, i) => (
                  <TableRow key={`${f.asset}-${f.finding}-${i}`}>
                    <TableCell className="text-white">{f.asset}</TableCell>
                    <TableCell className="text-slate-200">{f.finding}{f.kev && <Badge variant="outline" className="ml-2 border-red-500 text-red-300">Known exploited</Badge>}</TableCell>
                    <TableCell className="text-slate-200">{f.tier}</TableCell>
                    <TableCell className="text-slate-200 text-right tabular-nums">{money(f.reduction, c)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader><CardTitle className="text-white">How these figures were produced</CardTitle></CardHeader>
        <CardContent>
          <ul className="list-disc pl-5 space-y-1 text-sm text-slate-300">
            {[...report.basis, ...report.sources].map((b) => <li key={b}>{b}</li>)}
          </ul>
          <p className="mt-3 text-xs text-slate-400">
            Model estimates of possible losses from known security issues: not an audit, certification or guarantee.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
