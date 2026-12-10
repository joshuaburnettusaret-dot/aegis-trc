import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Play, Plus, Save } from 'lucide-react';
import { useAuth, hasRole } from '@/components/AuthProvider';
import { useAssets, useEntities } from '@/hooks/useCrqData';
import {
  useCreateScenario, useRunSimulation, useSaveScenarioInputs, useScenarioRuns, useScenarios, Scenario,
} from '@/hooks/useRiskModel';
import { FairInputsSchema, type FairInputs, type Currency } from '@/engine/scenario';
import type { BucketInput } from '@/engine/fair';
import { starterBucketInput } from '@/engine/starterPriors';
import { EmptyState } from './SampleDataNotice';
import { RunResults } from './RunResults';

const panel = 'bg-slate-800/50 border-slate-700';

/** Sum of asset values per bucket for one entity, used to size starter loss ranges. */
function useEntityBuckets(entityId: string | null) {
  const assets = useAssets();
  return useMemo(() => {
    const m = new Map<string, { count: number; value: number }>();
    for (const a of assets.data ?? []) {
      if (a.entity_id !== entityId) continue;
      const key = `${a.asset_class}:${a.primary_control}`;
      const cur = m.get(key) ?? { count: 0, value: 0 };
      m.set(key, { count: cur.count + 1, value: cur.value + (a.value_estimate ?? 0) });
    }
    return [...m.entries()].map(([bucket, v]) => ({ bucket, ...v })).sort((a, b) => b.value - a.value);
  }, [assets.data, entityId]);
}

export function ScenarioWorkspace() {
  const { currentTenant } = useAuth();
  const scenarios = useScenarios();
  const entities = useEntities();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const list = scenarios.data ?? [];
  const selected = list.find((s) => s.id === selectedId) ?? list[0] ?? null;
  const canEdit = hasRole(currentTenant?.role, 'analyst');
  const entityName = useMemo(() => new Map((entities.data ?? []).map((e) => [e.id, e.name])), [entities.data]);

  return (
    <Card className={panel}>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="text-white">Risk scenarios (FAIR Monte Carlo)</CardTitle>
          <CardDescription className="text-slate-400">
            Annualised loss for each scenario, simulated on the server and reported in {currentTenant?.base_currency}.
            Every run stores its inputs, seed, engine version and exchange rate so it can be reproduced.
          </CardDescription>
        </div>
        {canEdit && <NewScenarioDialog onCreated={setSelectedId} />}
      </CardHeader>
      <CardContent className="space-y-6">
        {scenarios.isLoading ? (
          <p className="text-slate-400">Loading…</p>
        ) : scenarios.error ? (
          <p className="text-red-400">Could not load scenarios: {(scenarios.error as Error).message}</p>
        ) : list.length === 0 ? (
          <EmptyState title="No scenarios yet"
            body={canEdit ? 'Create a scenario for an entity to estimate its annual loss.' : 'Ask an analyst to create a scenario.'} />
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {list.map((s) => (
                <Button key={s.id} size="sm" variant={s.id === selected?.id ? 'default' : 'outline'}
                  className={s.id === selected?.id ? 'bg-blue-600' : 'border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white'}
                  onClick={() => setSelectedId(s.id)}>
                  {s.name}
                  <span className="ml-2 text-xs opacity-70">{entityName.get(s.entity_id)}</span>
                </Button>
              ))}
            </div>
            {selected && <ScenarioDetail key={selected.id} scenario={selected} canEdit={canEdit} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function NewScenarioDialog({ onCreated }: { onCreated: (id: string) => void }) {
  const { currentTenant } = useAuth();
  const entities = useEntities();
  const create = useCreateScenario();
  const [open, setOpen] = useState(false);
  const [entityId, setEntityId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const buckets = useEntityBuckets(entityId);

  useEffect(() => setPicked(buckets.slice(0, 3).map((b) => b.bucket)), [buckets]);

  const submit = async () => {
    const currency = (currentTenant?.base_currency ?? 'USD') as Currency;
    const fair_inputs: FairInputs = {
      currency, years: 1,
      buckets: buckets.filter((b) => picked.includes(b.bucket)).map((b) => starterBucketInput(b.bucket, b.value)),
    };
    try {
      const s = await create.mutateAsync({ entity_id: entityId!, name: name.trim(), buckets: picked, fair_inputs });
      toast.success('Scenario created with starter inputs: review them before relying on results');
      onCreated(s.id);
      setOpen(false);
      setName('');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="bg-blue-600 hover:bg-blue-700"><Plus className="h-4 w-4 mr-1" />New scenario</Button>
      </DialogTrigger>
      <DialogContent className="bg-slate-900 border-slate-700 text-white">
        <DialogHeader><DialogTitle>New risk scenario</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label>Entity</Label>
            <Select value={entityId ?? undefined} onValueChange={setEntityId}>
              <SelectTrigger className="bg-slate-800 border-slate-600"><SelectValue placeholder="Choose an entity" /></SelectTrigger>
              <SelectContent>
                {(entities.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Scenario name</Label>
            <Input className="bg-slate-800 border-slate-600" value={name} onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Ransomware on claims processing" />
          </div>
          {entityId && (
            <div className="space-y-2">
              <Label>Asset buckets in scope</Label>
              {buckets.length === 0 ? (
                <p className="text-sm text-slate-400">This entity has no assets yet. Add assets first.</p>
              ) : buckets.map((b) => (
                <label key={b.bucket} className="flex items-center gap-2 text-sm text-slate-200">
                  <Checkbox checked={picked.includes(b.bucket)}
                    onCheckedChange={(c) => setPicked((p) => (c ? [...p, b.bucket] : p.filter((x) => x !== b.bucket)))} />
                  <code className="text-blue-300">{b.bucket}</code>
                  <span className="text-slate-400">({b.count} asset{b.count === 1 ? '' : 's'})</span>
                </label>
              ))}
              <p className="text-xs text-amber-300">
                Inputs start from uncalibrated starter values. They are placeholders to edit, not benchmarks.
              </p>
            </div>
          )}
          <Button className="w-full bg-blue-600 hover:bg-blue-700" onClick={submit}
            disabled={!entityId || name.trim().length < 2 || picked.length === 0 || create.isLoading}>
            Create scenario
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type NumField = 'tefMean' | 'tefStrength' | 'vulnMean' | 'vulnStrength' | 'secondaryProbability';

function ScenarioDetail({ scenario, canEdit }: { scenario: Scenario; canEdit: boolean }) {
  const { currentTenant } = useAuth();
  const save = useSaveScenarioInputs();
  const runSim = useRunSimulation();
  const runs = useScenarioRuns(scenario.id);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [iterations, setIterations] = useState('20000');
  const initial: FairInputs = {
    currency: (scenario.fair_inputs.currency ?? currentTenant?.base_currency ?? 'USD') as Currency,
    years: scenario.fair_inputs.years ?? 1,
    buckets: (scenario.fair_inputs.buckets ?? []) as BucketInput[],
  };
  const [draft, setDraft] = useState<FairInputs>(initial);
  const [dirty, setDirty] = useState(false);
  const entityBuckets = useEntityBuckets(scenario.entity_id);

  // A scenario saved without FAIR inputs (e.g. created before Phase 2) starts from starter values for its buckets.
  useEffect(() => {
    if (draft.buckets.length > 0 || scenario.buckets.length === 0 || entityBuckets.length === 0) return;
    const value = new Map(entityBuckets.map((b) => [b.bucket, b.value]));
    setDraft((d) => ({ ...d, buckets: scenario.buckets.map((k) => starterBucketInput(k, value.get(k) ?? 0)) }));
    setDirty(true);
  }, [draft.buckets.length, scenario.buckets, entityBuckets]);

  const validation = FairInputsSchema.safeParse(draft);

  const setBucket = (i: number, patch: Partial<BucketInput>) => {
    setDraft((d) => ({ ...d, buckets: d.buckets.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));
    setDirty(true);
  };
  const num = (v: string) => (v === '' ? NaN : Number(v));

  const persist = async () => {
    if (!validation.success) {
      toast.error(`Check the inputs: ${validation.error.issues[0]?.path.join('.')} ${validation.error.issues[0]?.message}`);
      return false;
    }
    await save.mutateAsync({ id: scenario.id, fair_inputs: validation.data });
    setDirty(false);
    return true;
  };

  const run = async () => {
    try {
      if (dirty && !(await persist())) return;
      const r = await runSim.mutateAsync({ scenario_id: scenario.id, iterations: Number(iterations) });
      setSelectedRunId(r.id);
      toast.success('Simulation complete');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const runList = runs.data ?? [];
  const shown = runList.find((r) => r.id === selectedRunId) ?? runList[0] ?? null;
  const pct = (v: number) => Math.round(v * 1000) / 10;

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-amber-600/50 bg-amber-950/30 p-3 text-sm text-amber-200">
        These inputs are analyst estimates. New scenarios start from <strong>uncalibrated starter values</strong>;
        replace them with your own estimates before using results. Calibration from observed events comes in a later phase.
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1">
          <Label className="text-slate-300">Loss amounts entered in</Label>
          <Select value={draft.currency} disabled={!canEdit}
            onValueChange={(v) => { setDraft((d) => ({ ...d, currency: v as Currency })); setDirty(true); }}>
            <SelectTrigger className="w-28 bg-slate-800 border-slate-600 text-white"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="USD">USD</SelectItem><SelectItem value="EUR">EUR</SelectItem></SelectContent>
          </Select>
        </div>
        <p className="text-xs text-slate-400 max-w-md pb-2">
          Results are reported in the organisation's currency ({currentTenant?.base_currency}).
          {draft.currency !== currentTenant?.base_currency && ' Inputs are converted with the latest ECB reference rate at run time.'}
        </p>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-slate-300">Bucket</TableHead>
              <TableHead className="text-slate-300" title="Threat events per year reaching this bucket">Threat events / yr</TableHead>
              <TableHead className="text-slate-300" title="How sure you are, in equivalent years of observation">Certainty (yrs)</TableHead>
              <TableHead className="text-slate-300" title="Chance a threat event becomes a loss event">Vulnerability %</TableHead>
              <TableHead className="text-slate-300" title="How sure you are, in equivalent observations">Certainty (obs)</TableHead>
              <TableHead className="text-slate-300">Primary loss, 90% range ({draft.currency})</TableHead>
              <TableHead className="text-slate-300">Secondary loss %</TableHead>
              <TableHead className="text-slate-300">Secondary loss, 90% range</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {draft.buckets.map((b, i) => {
              const field = (k: NumField, scale = 1, step = 'any') => (
                <Input type="number" step={step} disabled={!canEdit} className="w-24 bg-slate-800 border-slate-600 text-white"
                  value={Number.isFinite(b[k] as number) ? Math.round((b[k] as number) * scale * 1000) / 1000 : ''}
                  onChange={(e) => setBucket(i, { [k]: num(e.target.value) / scale } as Partial<BucketInput>)} />
              );
              const range = (k: 'primaryLoss' | 'secondaryLoss') => (
                <div className="flex gap-1">
                  {(['low', 'high'] as const).map((side) => (
                    <Input key={side} type="number" disabled={!canEdit} placeholder={side}
                      className="w-28 bg-slate-800 border-slate-600 text-white"
                      value={b[k]?.[side] ?? ''}
                      onChange={(e) => setBucket(i, { [k]: { low: b[k]?.low ?? 0, high: b[k]?.high ?? 0, [side]: num(e.target.value) } })} />
                  ))}
                </div>
              );
              return (
                <TableRow key={b.bucket}>
                  <TableCell><code className="text-blue-300 text-xs">{b.bucket}</code></TableCell>
                  <TableCell>{field('tefMean')}</TableCell>
                  <TableCell>{field('tefStrength')}</TableCell>
                  <TableCell>{field('vulnMean', 100)}</TableCell>
                  <TableCell>{field('vulnStrength')}</TableCell>
                  <TableCell>{range('primaryLoss')}</TableCell>
                  <TableCell>{field('secondaryProbability', 100)}</TableCell>
                  <TableCell>{range('secondaryLoss')}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {!validation.success && (
        <p className="text-sm text-red-400">
          Inputs incomplete: {validation.error.issues.slice(0, 2).map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}
        </p>
      )}

      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" className="border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white" disabled={!dirty || save.isLoading}
            onClick={() => persist().then((ok) => ok && toast.success('Inputs saved')).catch((e) => toast.error(e.message))}>
            <Save className="h-4 w-4 mr-1" />Save inputs
          </Button>
          <Select value={iterations} onValueChange={setIterations}>
            <SelectTrigger className="w-40 bg-slate-800 border-slate-600 text-white"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="10000">10,000 iterations</SelectItem>
              <SelectItem value="20000">20,000 iterations</SelectItem>
              <SelectItem value="50000">50,000 iterations</SelectItem>
              <SelectItem value="100000">100,000 iterations</SelectItem>
            </SelectContent>
          </Select>
          <Button className="bg-blue-600 hover:bg-blue-700" disabled={!validation.success || runSim.isLoading} onClick={run}>
            <Play className="h-4 w-4 mr-1" />{runSim.isLoading ? 'Running…' : 'Run simulation'}
          </Button>
          {dirty && <span className="text-xs text-slate-400">Unsaved changes are saved before the run.</span>}
        </div>
      )}

      {shown ? (
        <div className="space-y-4">
          <RunResults run={shown} />
          {runList.length > 1 && (
            <div>
              <h4 className="text-sm font-medium text-slate-300 mb-2">Run history</h4>
              <div className="flex flex-wrap gap-2">
                {runList.map((r) => (
                  <Badge key={r.id} variant="outline" onClick={() => setSelectedRunId(r.id)}
                    className={`cursor-pointer ${r.id === shown.id ? 'border-blue-400 text-blue-300' : 'border-slate-600 text-slate-300'}`}>
                    {new Date(r.created_at).toLocaleString()} · P90 {Math.round(r.p90).toLocaleString()} {r.currency}
                    {r.results?.probNoLoss != null && ` · ${pct(1 - r.results.probNoLoss)}% loss yr`}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <EmptyState title="No runs yet" body={canEdit ? 'Run the simulation to see the loss distribution.' : 'No simulation has been run for this scenario.'} />
      )}
    </div>
  );
}
