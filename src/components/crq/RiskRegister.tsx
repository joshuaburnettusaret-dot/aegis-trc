import { Fragment, useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { RefreshCw, ChevronDown, ChevronRight } from 'lucide-react';
import { useAuth, hasRole } from '@/components/AuthProvider';
import { useEntities, formatMoney } from '@/hooks/useCrqData';
import { useLatestRiskRun, useRecomputeRisk, RiskRun } from '@/hooks/useRiskRegister';
import { EmptyState } from './SampleDataNotice';
import { ImportTelemetryDialog } from './ImportTelemetryDialog';

const panel = 'bg-slate-800/50 border-slate-700';
const CONFIDENCE: Record<RiskRun['confidence'], { label: string; style: string; note: string }> = {
  high: { label: 'High confidence', style: 'border-green-500 text-green-300', note: 'Most of the expected loss rests on this organisation’s own telemetry.' },
  medium: { label: 'Medium confidence', style: 'border-amber-500 text-amber-300', note: 'Part of the expected loss still rests on pooled or default parameters.' },
  low: { label: 'Low confidence', style: 'border-slate-400 text-slate-300', note: 'Telemetry is still thin, so results lean on working-default parameters and ranges are wide.' },
};
const TIER_STYLE: Record<string, string> = {
  Critical: 'border-red-500 text-red-300', High: 'border-orange-500 text-orange-300', Medium: 'border-yellow-500 text-yellow-300', Low: 'border-slate-500 text-slate-300',
};
const TRIGGER: Record<RiskRun['trigger'], string> = { ingest: 'after new telemetry', manual: 'on request', schedule: 'scheduled' };

const EXPLOIT_BASIS: Record<string, string> = {
  kev: 'CISA KEV', scanner: 'scanner reports an exploit', epss: 'EPSS above threshold',
};

export function RiskRegister() {
  const { currentTenant } = useAuth();
  const canAnalyse = hasRole(currentTenant?.role, 'analyst');
  const run = useLatestRiskRun();
  const recompute = useRecomputeRisk();
  const entities = useEntities();
  const entityName = useMemo(() => new Map((entities.data ?? []).map((e) => [e.id, e.name])), [entities.data]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const r = run.data;
  const cur = r?.currency ?? currentTenant?.base_currency ?? 'USD';

  const actions = canAnalyse && (
    <div className="flex gap-2">
      <ImportTelemetryDialog />
      <Button variant="outline" className="border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white"
        disabled={recompute.isLoading}
        onClick={() => recompute.mutateAsync().then(() => toast.success('Risk recalculated')).catch((e) => toast.error((e as Error).message))}>
        <RefreshCw className={`h-4 w-4 mr-1 ${recompute.isLoading ? 'animate-spin' : ''}`} />Recalculate
      </Button>
    </div>
  );

  if (run.isLoading) return <p className="text-slate-400">Loading…</p>;
  if (!r) {
    return (
      <Card className={panel}>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="text-white">Business risk register</CardTitle>
            <CardDescription className="text-slate-400">Cyber risk in {cur}, computed automatically from your security tools.</CardDescription>
          </div>
          {actions}
        </CardHeader>
        <CardContent>
          <EmptyState title="No risk computed yet"
            body={canAnalyse ? 'Connect a security tool or import scanner findings and EDR detections; risk is calculated automatically.' : 'Risk appears here once telemetry has been connected.'} />
        </CardContent>
      </Card>
    );
  }

  const res = r.results ?? {};
  const conf = CONFIDENCE[r.confidence];
  const assets = (res.assets ?? []).filter((a) => a.openFindings > 0 || a.reductionIfRemediated > 0).slice(0, 15);
  const findingsFor = (assetId: string) => (res.findings ?? []).filter((f) => f.asset_id === assetId);
  const totalReduction = (res.assets ?? []).reduce((s, a) => s + a.reductionIfRemediated, 0);
  const estimatedValues = (res.buckets ?? []).reduce((s, b) => s + b.loss.valuesEstimated, 0);

  return (
    <div className="space-y-6">
      <Card className={panel}>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="text-white">Business risk register</CardTitle>
            <CardDescription className="text-slate-400">
              Expected annual loss from cyber events for {currentTenant?.name}, calculated automatically from scanner findings and
              EDR/SIEM detections. Updated {new Date(r.created_at).toLocaleString()} ({TRIGGER[r.trigger]}).
            </CardDescription>
          </div>
          {actions}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Stat label="Expected annual loss" value={formatMoney(Number(r.mean), cur)} note="average year" strong />
            <Stat label="Typical year (P50)" value={formatMoney(Number(r.p50), cur)} note="half of years are below this" />
            <Stat label="Bad year (P90)" value={formatMoney(Number(r.p90), cur)} note="1 year in 10 exceeds this" />
            <Stat label="Severe year (P99)" value={formatMoney(res.p99 ?? null, cur)} note="1 year in 100 exceeds this" />
            <Stat label="Reducible now" value={formatMoney(totalReduction, cur)} note={`by fixing ${res.failedFindings ?? 0} exploitable finding${res.failedFindings === 1 ? '' : 's'}`} />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Badge variant="outline" className={conf.style}>{conf.label}</Badge>
            <span className="text-slate-400">{conf.note}</span>
          </div>
        </CardContent>
      </Card>

      <Card className={panel}>
        <CardHeader>
          <CardTitle className="text-white">Where fixing reduces risk most</CardTitle>
          <CardDescription className="text-slate-400">
            Assets ranked by how much expected annual loss falls if their exploitable findings are remediated. Technical detail (CVE, severity) is listed under each asset.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {assets.length === 0 ? <EmptyState title="No open findings" body="No asset currently has an open finding from a connected scanner." /> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead />
                <TableHead className="text-slate-300">Asset</TableHead>
                <TableHead className="text-slate-300">Entity</TableHead>
                <TableHead className="text-slate-300 text-right">Risk reduction if fixed</TableHead>
                <TableHead className="text-slate-300 text-right">Asset expected loss</TableHead>
                <TableHead className="text-slate-300">Open findings</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {assets.map((a) => (
                  <Fragment key={a.asset_id}>
                    <TableRow className="cursor-pointer hover:bg-slate-700/40" onClick={() => setExpanded(expanded === a.asset_id ? null : a.asset_id)}>
                      <TableCell className="w-6 text-slate-400">{expanded === a.asset_id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</TableCell>
                      <TableCell className="text-white">{a.name}<div className="text-xs text-slate-500">{a.bucket.split('@')[0]}</div></TableCell>
                      <TableCell className="text-slate-300">{entityName.get(a.entity_id) ?? '—'}</TableCell>
                      <TableCell className="text-right text-white font-medium">{a.reductionIfRemediated > 0 ? formatMoney(a.reductionIfRemediated, cur) : '—'}</TableCell>
                      <TableCell className="text-right text-slate-300">{formatMoney(a.ale, cur)}</TableCell>
                      <TableCell className="text-slate-300">{a.openFindings}{a.failedFindings > 0 && <span className="text-red-300"> ({a.failedFindings} exploitable)</span>}</TableCell>
                    </TableRow>
                    {expanded === a.asset_id && (
                      <TableRow>
                        <TableCell />
                        <TableCell colSpan={5}>
                          <div className="space-y-1">
                            {findingsFor(a.asset_id).map((f) => (
                              <div key={f.id} className="flex flex-wrap items-center gap-2 text-sm">
                                <Badge variant="outline" className={TIER_STYLE[f.canonical_tier]}>{f.canonical_tier}</Badge>
                                <span className="text-slate-200">{f.cve ?? 'No CVE'}</span>
                                <span className="text-slate-400">{f.title}</span>
                                {f.cvss != null && <span className="text-slate-500">CVSS {f.cvss}</span>}
                                {f.kev && <Badge variant="outline" className="border-red-500 text-red-300" title="Listed in CISA's Known Exploited Vulnerabilities catalogue">Exploited in the wild (CISA KEV)</Badge>}
                                {f.kev_ransomware && <Badge variant="outline" className="border-red-500 text-red-300">Used by ransomware</Badge>}
                                {f.epss != null && <span className="text-slate-500" title="FIRST EPSS: probability of exploitation in the next 30 days">EPSS {(f.epss * 100).toFixed(1)}%</span>}
                                <span className="text-slate-500">{f.control_outcome === 'failed'
                                  ? `exploitable (${EXPLOIT_BASIS[f.exploit_basis ?? 'scanner']}) · ${formatMoney(f.riskShare, cur)} share of reduction`
                                  : 'not counted as a control failure (no exploit evidence or lower tier)'}</span>
                              </div>
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className={panel}>
          <CardHeader><CardTitle className="text-white">Risk by entity</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow>
                <TableHead className="text-slate-300">Entity</TableHead><TableHead className="text-slate-300 text-right">Expected</TableHead>
                <TableHead className="text-slate-300 text-right">P50</TableHead><TableHead className="text-slate-300 text-right">P90</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {[...(res.entities ?? [])].sort((x, y) => y.mean - x.mean).map((e) => (
                  <TableRow key={e.entity_id}>
                    <TableCell className="text-white">{entityName.get(e.entity_id) ?? '—'}</TableCell>
                    <TableCell className="text-right text-slate-200">{formatMoney(e.mean, cur)}</TableCell>
                    <TableCell className="text-right text-slate-300">{formatMoney(e.p50, cur)}</TableCell>
                    <TableCell className="text-right text-slate-300">{formatMoney(e.p90, cur)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card className={panel}>
          <CardHeader><CardTitle className="text-white">Data behind these figures</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-300">
            <p>{res.assetsScanned ?? 0} of {res.assetsTotal ?? 0} assets have scanner coverage; {r.open_findings} open findings, {res.failedFindings ?? 0} exploitable (Critical/High with a known exploit).</p>
            <p>{res.tefEvents ?? 0} Critical/High detections in the last year feed threat frequency; lower-severity alerts are kept for monitoring only.</p>
            {estimatedValues > 0 && <p className="text-amber-300">{estimatedValues} asset{estimatedValues === 1 ? ' has' : 's have'} no value estimate; default values by criticality are used until one is entered.</p>}
            {res.exploitIntel && (
              <p>
                Exploit evidence: {res.exploitIntel.kevFindings} open finding{res.exploitIntel.kevFindings === 1 ? ' is' : 's are'} on CISA's Known Exploited
                Vulnerabilities list{res.exploitIntel.kevCatalog ? ` (catalogue ${res.exploitIntel.kevCatalog})` : ' (catalogue not loaded yet)'};{' '}
                {res.exploitIntel.epssFindings} more count as likely exploited because their FIRST EPSS score is at least {(res.exploitIntel.epssThreshold * 100).toFixed(0)}%
                {res.exploitIntel.epssDate ? ` (scores of ${res.exploitIntel.epssDate})` : ' (scores not loaded yet)'}.
              </p>
            )}
            <p className="text-slate-400">
              {r.params_version.includes('working-default')
                ? 'Model parameters are the design package working defaults, pending CIO/CISO review (Configuration tab).'
                : `Model parameters: approved set ${r.params_version} (Configuration tab).`}{' '}
              {(res.customerLoss?.incidents ?? 0) > 0
                ? `Loss size uses ${res.customerLoss!.incidents === 1 ? 'the incident loss' : `the ${res.customerLoss!.incidents} incident losses`} you recorded (affecting ${res.customerLoss!.bucketsUsing} asset group${res.customerLoss!.bucketsUsing === 1 ? '' : 's'}), on top of asset values${res.externalLoss?.used && (res.externalLoss.bucketsUsing ?? 0) > 0 ? ' and public breach losses' : ''}.`
                : res.externalLoss?.used && (res.externalLoss.bucketsUsing ?? 0) > 0
                  ? 'Loss size blends a share of each asset\'s value with public breach losses at similar organisations (below); your own incident costs take precedence once recorded.'
                  : 'Loss size is a default share of asset value until public breach evidence or your own incident costs are available.'}
            </p>
            {res.externalLoss?.used && (res.externalLoss.bucketsUsing ?? 0) > 0 && (
              <p className="text-xs text-slate-400">
                Public breach evidence: {res.externalLoss.bucketsUsing} of {res.buckets?.length ?? 0} asset groups use reported losses from comparable
                incidents ({res.externalLoss.profile?.industry ? `industry ${res.externalLoss.profile.industry.slice(0, 2)}` : 'all industries'},{' '}
                {res.externalLoss.profile?.size ?? 'all sizes'}), restated in {res.externalLoss.priceYear} US dollars{res.externalLoss.usdRate != null && res.externalLoss.usdRate !== 1 ? ' and converted at the latest ECB rate' : ''}.{' '}
                <a className="underline" href="https://github.com/vz-risk/VCDB" target="_blank" rel="noreferrer">{res.externalLoss.source}</a>,{' '}
                <a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">{res.externalLoss.license}</a>
                {res.externalLoss.sourceDate ? ` (data of ${res.externalLoss.sourceDate})` : ''}.
              </p>
            )}
            <p className="text-xs text-slate-500">
              {r.model_version} · {r.params_version} · crosswalk {r.crosswalk_version} · engine {r.engine_version} · {r.iterations.toLocaleString()} iterations · seed {r.seed}
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, note, strong }: { label: string; value: string; note: string; strong?: boolean }) {
  return (
    <div className={`rounded-md border p-3 ${strong ? 'border-blue-500/60 bg-blue-950/30' : 'border-slate-700 bg-slate-900/50'}`}>
      <div className="text-xs text-slate-400">{label}</div>
      <div className="text-xl font-semibold text-white">{value}</div>
      <div className="text-[11px] text-slate-500">{note}</div>
    </div>
  );
}
