import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatMoney } from '@/hooks/useCrqData';
import type { RunDetail } from '@/hooks/useRiskModel';

const MARK = '#60a5fa'; // one series: a single hue, text stays in text colours
const compact = (v: number, currency: string) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(v);

export function RunResults({ run }: { run: RunDetail }) {
  const cur = run.currency;
  const r = run.results ?? {};
  const lossYear = r.probNoLoss != null ? 1 - r.probNoLoss : null;
  const curve = (r.exceedance ?? []).filter((p) => p.loss > 0).map((p) => ({ loss: p.loss, pct: p.probability * 100 }));
  const fx = run.inputs_snapshot?.fx;

  const stats: Array<[string, string, string]> = [
    ['P10', formatMoney(run.p10, cur), '1 year in 10 is below this'],
    ['P50 (median)', formatMoney(run.p50, cur), 'half of years are below this'],
    ['Mean (ALE)', formatMoney(run.mean, cur), 'average annual loss'],
    ['P90', formatMoney(run.p90, cur), '1 year in 10 exceeds this'],
    ['P99', formatMoney(r.p99 ?? null, cur), '1 year in 100 exceeds this'],
    ['Chance of any loss', lossYear == null ? '—' : `${(lossYear * 100).toFixed(1)}%`, 'in a given year'],
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {stats.map(([label, value, note]) => (
          <div key={label} className="rounded-md border border-slate-700 bg-slate-900/50 p-3">
            <div className="text-xs text-slate-400">{label}</div>
            <div className="text-lg font-semibold text-white">{value}</div>
            <div className="text-[11px] text-slate-500">{note}</div>
          </div>
        ))}
      </div>
      {run.p50 === 0 && lossYear != null && lossYear < 0.5 && (
        <p className="text-xs text-slate-400">
          P10 and P50 are zero because most simulated years have no loss event; P90, P99 and the curve below show the tail.
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div>
          <h4 className="text-sm font-medium text-slate-200">Chance that annual loss exceeds each amount ({cur})</h4>
          <div className="h-64">
            {curve.length === 0 ? <p className="text-sm text-slate-400 pt-8">No loss in any simulated year.</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={curve} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
                  <CartesianGrid stroke="#334155" strokeDasharray="2 4" vertical={false} />
                  <XAxis dataKey="loss" type="number" scale="log" domain={['dataMin', 'dataMax']} tick={{ fill: '#94a3b8', fontSize: 11 }}
                    tickFormatter={(v) => compact(v, cur)} stroke="#475569" />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} tickFormatter={(v) => `${v}%`} stroke="#475569" width={44} />
                  <Tooltip
                    contentStyle={{ background: '#0f172a', border: '1px solid #334155', color: '#e2e8f0', fontSize: 12 }}
                    labelFormatter={(v) => `Loss above ${formatMoney(Number(v), cur)}`}
                    formatter={(v: number) => [`${v.toFixed(1)}% of years`, 'Chance']} />
                  <Line type="monotone" dataKey="pct" stroke={MARK} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div>
          <h4 className="text-sm font-medium text-slate-200 mb-2">Share of average annual loss by bucket</h4>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-slate-300">Bucket</TableHead>
                <TableHead className="text-slate-300">Share</TableHead>
                <TableHead className="text-slate-300 text-right">Mean loss</TableHead>
                <TableHead className="text-slate-300 text-right">Loss events / yr</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(r.buckets ?? []).map((b) => (
                <TableRow key={b.bucket}>
                  <TableCell><code className="text-blue-300 text-xs">{b.bucket}</code></TableCell>
                  <TableCell className="w-40">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 rounded bg-slate-700">
                        <div className="h-2 rounded" style={{ width: `${Math.max(b.shareOfMean * 100, 1)}%`, background: MARK }} />
                      </div>
                      <span className="text-xs text-slate-300 w-10 text-right">{(b.shareOfMean * 100).toFixed(0)}%</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-slate-200">{formatMoney(b.meanLoss, cur)}</TableCell>
                  <TableCell className="text-right text-slate-300">{b.meanLossEvents.toFixed(2)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      <div className="rounded-md border border-slate-700 bg-slate-900/40 p-3 text-xs text-slate-400 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1">
        <span>Engine: <span className="text-slate-200">{run.engine_version}</span></span>
        <span>Iterations: <span className="text-slate-200">{run.iterations.toLocaleString()}</span> · seed <span className="text-slate-200">{run.seed ?? '—'}</span></span>
        <span>Input source: <span className="text-slate-200">{run.tier_source === 'analyst_prior' ? 'analyst estimates (not yet calibrated)' : run.tier_source}</span></span>
        <span>Currency: <span className="text-slate-200">
          {fx && fx.from !== fx.to ? `${fx.from} inputs converted to ${fx.to} at ${fx.rate.toFixed(4)} (${run.fx_source})` : `${cur}, no conversion`}
        </span></span>
        <span>Run at: <span className="text-slate-200">{new Date(run.created_at).toLocaleString()}</span>{run.is_demo && ' · demo tenant'}</span>
        {r.durationMs != null && <span>Compute time: <span className="text-slate-200">{Math.round(r.durationMs)} ms</span></span>}
      </div>
    </div>
  );
}
