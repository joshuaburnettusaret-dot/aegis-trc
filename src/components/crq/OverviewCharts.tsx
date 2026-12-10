import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, BarChart, LabelList } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { formatMoney } from '@/hooks/useCrqData';
import { useRiskHistory } from '@/hooks/useRiskRegister';
import { EmptyState } from '@/components/crq/SampleDataNotice';

// Dark-surface steps of the reference categorical palette (slots 1 and 2); text stays in slate inks.
const SERIES = { p50: '#338ced', p90: '#e76624' };
const AXIS = '#94a3b8';
const GRID = '#334155';

const compactMoney = (v: number, currency: 'USD' | 'EUR') =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(v);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Expected annual loss over time, one point per day (the day's last risk run). */
export function RiskTrendCard() {
  const history = useRiskHistory(180);
  const data = useMemo(() => {
    const byDay = new Map<string, { date: string; p50: number; p90: number; currency: 'USD' | 'EUR' }>();
    for (const r of history.data ?? []) byDay.set(r.created_at.slice(0, 10), { date: r.created_at, p50: r.p50, p90: r.p90, currency: r.currency });
    return [...byDay.values()];
  }, [history.data]);
  const currency = data.at(-1)?.currency ?? 'USD';
  // A currency change starts a new series; plot only runs in the current reporting currency.
  const points = data.filter((d) => d.currency === currency);
  const last = points.at(-1);

  return (
    <Card className="lg:col-span-2 bg-slate-800/50 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white">Annual loss exposure, last 6 months</CardTitle>
        <CardDescription className="text-slate-400">
          Typical year (P50) and a bad year (P90) from each day's latest risk run, in {currency}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {history.isLoading ? <p className="text-slate-400 text-sm">Loading…</p> : points.length < 2 ? (
          <EmptyState title={points.length ? `${formatMoney(last!.p50, currency)} typical year · ${formatMoney(last!.p90, currency)} bad year` : 'No risk runs yet'}
            body={points.length ? 'The trend appears after risk has been calculated on two different days.' : 'Connect telemetry or import findings to calculate risk.'} />
        ) : (
          <>
            <div className="flex gap-4 text-xs text-slate-300 mb-2" aria-hidden>
              <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-4" style={{ background: SERIES.p50 }} />Typical year (P50)</span>
              <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-4" style={{ background: SERIES.p90 }} />Bad year (P90)</span>
            </div>
            <div className="h-64" role="img" aria-label={`Annual loss exposure: latest typical year ${formatMoney(last!.p50, currency)}, bad year ${formatMoney(last!.p90, currency)}`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={points} margin={{ top: 8, right: 84, bottom: 0, left: 8 }}>
                  <CartesianGrid stroke={GRID} strokeDasharray="2 4" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={day} stroke={AXIS} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis tickFormatter={(v) => compactMoney(v, currency)} stroke={AXIS} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} width={64} />
                  <Tooltip
                    contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 6, color: '#e2e8f0' }} itemStyle={{ color: '#e2e8f0' }}
                    labelFormatter={(v) => new Date(String(v)).toLocaleDateString()}
                    formatter={(v: number, name: string) => [formatMoney(v, currency), name === 'p50' ? 'Typical year (P50)' : 'Bad year (P90)']}
                  />
                  <Line type="monotone" dataKey="p90" stroke={SERIES.p90} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false}>
                    <LabelList dataKey="p90" content={EndLabel(points.length, currency, 'P90')} />
                  </Line>
                  <Line type="monotone" dataKey="p50" stroke={SERIES.p50} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false}>
                    <LabelList dataKey="p50" content={EndLabel(points.length, currency, 'P50')} />
                  </Line>
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Labels only the last point of a line, beside the line's end. */
function EndLabel(count: number, currency: 'USD' | 'EUR', name: string) {
  return function Label(props: { index?: number; x?: number | string; y?: number | string; value?: number | string }) {
    if (props.index !== count - 1) return null;
    return (
      <text x={Number(props.x) + 6} y={Number(props.y)} dy={4} fill="#cbd5e1" fontSize={12}>
        {name} {compactMoney(Number(props.value), currency)}
      </text>
    );
  };
}

const TIERS = ['Critical', 'High', 'Medium', 'Low'] as const;

/** Count of normalised events per canonical tier over the last 30 days. */
export function EventsByTierCard() {
  const tenantId = useAuth().currentTenant?.tenant_id;
  const counts = useQuery(['events-by-tier', tenantId], async () => {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    // Counted in the database: exact at any volume (a row list stops at 1,000).
    const { data, error } = await getSupabase().rpc('events_by_tier', { p_tenant: tenantId, p_since: since });
    if (error) throw new Error(error.message);
    const c: Record<string, number> = {};
    for (const r of (data ?? []) as Array<{ tier: string; events: number | string }>) c[r.tier] = Number(r.events);
    return TIERS.map((tier) => ({ tier, count: c[tier] ?? 0 }));
  }, { enabled: !!tenantId });
  const total = (counts.data ?? []).reduce((s, r) => s + r.count, 0);

  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white">Events by severity, last 30 days</CardTitle>
        <CardDescription className="text-slate-400">{total.toLocaleString()} normalised events from connected tools</CardDescription>
      </CardHeader>
      <CardContent>
        {counts.isLoading ? <p className="text-slate-400 text-sm">Loading…</p> : total === 0 ? (
          <EmptyState title="No events in the last 30 days" body="Events appear once a data source is connected." />
        ) : (
          <div className="h-64" role="img" aria-label={(counts.data ?? []).map((r) => `${r.tier} ${r.count}`).join(', ')}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={counts.data} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 8 }} barCategoryGap={10}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="tier" stroke={AXIS} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} width={64} />
                <Tooltip cursor={{ fill: '#1e293b' }}
                  contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 6, color: '#e2e8f0' }} itemStyle={{ color: '#e2e8f0' }}
                  formatter={(v: number) => [v.toLocaleString(), 'Events']} />
                <Bar dataKey="count" fill={SERIES.p50} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                  <LabelList dataKey="count" position="right" fill="#cbd5e1" fontSize={12} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
