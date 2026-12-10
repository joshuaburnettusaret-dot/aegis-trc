import { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Play, Plus, Receipt, Save, Trash2 } from 'lucide-react';
import { useAuth, hasRole } from '@/components/AuthProvider';
import { useEntities, formatMoney } from '@/hooks/useCrqData';
import {
  useCostActuals, useCostEstimates, useCostLines, useCostRuns, useCreateCostLine, useCreateEstimate, useRecordActual,
  useRunCostEstimate, useSaveEstimateItems, CostEstimate, CostLine, CostRun,
} from '@/hooks/useCosting';
import { EstimateItemsSchema, MIN_ACTUALS, type CostComponent, type EstimateItem } from '@/engine/costing';
import { EmptyState } from './SampleDataNotice';

const panel = 'bg-slate-800/50 border-slate-700';
const outline = 'border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white';
const field = 'bg-slate-800 border-slate-600 text-white';
const COMPONENTS: Array<[CostComponent, string]> = [['labor', 'Labor'], ['hardware', 'Hardware'], ['facilities', 'Facilities'], ['licensing', 'Licensing']];
const componentLabel = (c: CostComponent) => COMPONENTS.find(([k]) => k === c)?.[1] ?? c;
const fail = (e: unknown) => toast.error((e as Error).message);

export function CostingWorkspace() {
  return (
    <div className="space-y-6">
      <CostLinesPanel />
      <EstimatesPanel />
    </div>
  );
}

// ---- Cost lines -------------------------------------------------------------------------------

function CostLinesPanel() {
  const { currentTenant } = useAuth();
  const canEdit = hasRole(currentTenant?.role, 'analyst');
  const lines = useCostLines();
  const actuals = useCostActuals();
  const entities = useEntities();
  const entityName = useMemo(() => new Map((entities.data ?? []).map((e) => [e.id, e.name])), [entities.data]);
  const byLine = useMemo(() => {
    const m = new Map<string, { count: number; latest: number; currency: string }>();
    for (const a of actuals.data ?? []) {
      const cur = m.get(a.cost_line_id);
      if (!cur) m.set(a.cost_line_id, { count: 1, latest: Number(a.unit_cost), currency: a.currency });
      else cur.count++;
    }
    return m;
  }, [actuals.data]);

  return (
    <Card className={panel}>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="text-white">Cost lines</CardTitle>
          <CardDescription className="text-slate-400">
            Local unit costs for labor, hardware, facilities and licensing. Each line starts from a vendor-quote or list-price range;
            invoices, SOWs and contracts are recorded as actuals against it.
          </CardDescription>
        </div>
        {canEdit && <AddCostLineDialog />}
      </CardHeader>
      <CardContent>
        {lines.isLoading ? <p className="text-slate-400">Loading…</p>
          : (lines.data ?? []).length === 0 ? (
            <EmptyState title="No cost lines yet" body={canEdit ? 'Add the unit costs your organisation pays, starting from vendor quotes.' : 'Ask an analyst to add cost lines.'} />
          ) : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="text-slate-300">Cost line</TableHead>
                <TableHead className="text-slate-300">Component</TableHead>
                <TableHead className="text-slate-300">Applies to</TableHead>
                <TableHead className="text-slate-300 text-right">Quote range per unit</TableHead>
                <TableHead className="text-slate-300">Quote source</TableHead>
                <TableHead className="text-slate-300">Actuals</TableHead>
                {canEdit && <TableHead />}
              </TableRow></TableHeader>
              <TableBody>
                {(lines.data ?? []).map((l) => {
                  const ev = byLine.get(l.id);
                  return (
                    <TableRow key={l.id}>
                      <TableCell className="text-white">{l.name}<div className="text-xs text-slate-500">per {l.unit}</div></TableCell>
                      <TableCell className="text-slate-300">{componentLabel(l.component)}</TableCell>
                      <TableCell className="text-slate-300">{l.entity_id ? entityName.get(l.entity_id) ?? '—' : 'Whole organisation'}</TableCell>
                      <TableCell className="text-right text-slate-200">
                        {formatMoney(Number(l.quote_low), l.currency)} – {formatMoney(Number(l.quote_high), l.currency)}
                      </TableCell>
                      <TableCell className="text-slate-400 max-w-xs truncate" title={l.quote_source}>{l.quote_source}</TableCell>
                      <TableCell>
                        {ev ? (
                          <span className="text-slate-200">
                            {ev.count} · latest {formatMoney(ev.latest, ev.currency as 'USD' | 'EUR')}
                            {ev.count >= MIN_ACTUALS && <Badge variant="outline" className="ml-2 border-green-600 text-green-300">enough for calibration</Badge>}
                          </span>
                        ) : <span className="text-slate-500">none yet</span>}
                      </TableCell>
                      {canEdit && <TableCell><RecordActualDialog line={l} /></TableCell>}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
      </CardContent>
    </Card>
  );
}

function AddCostLineDialog() {
  const { currentTenant } = useAuth();
  const entities = useEntities();
  const create = useCreateCostLine();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    name: '', unit: 'hour', component: 'labor' as CostComponent, currency: (currentTenant?.base_currency ?? 'USD') as 'USD' | 'EUR',
    quote_low: '', quote_high: '', quote_source: '', entity_id: 'all',
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const low = Number(f.quote_low);
  const high = Number(f.quote_high);
  const valid = f.name.trim().length >= 2 && f.unit.trim() && low > 0 && high >= low && f.quote_source.trim().length >= 2;

  const submit = () => create.mutateAsync({
    name: f.name.trim(), unit: f.unit.trim(), component: f.component, currency: f.currency, quote_low: low, quote_high: high,
    quote_source: f.quote_source.trim(), entity_id: f.entity_id === 'all' ? null : f.entity_id,
  }).then(() => { toast.success('Cost line added'); setOpen(false); }).catch(fail);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" className="bg-blue-600 hover:bg-blue-700"><Plus className="h-4 w-4 mr-1" />Add cost line</Button></DialogTrigger>
      <DialogContent className="bg-slate-900 border-slate-700 text-white">
        <DialogHeader><DialogTitle>Add cost line</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1"><Label>Name</Label>
            <Input className={field} value={f.name} onChange={(e) => set('name')(e.target.value)} placeholder="e.g. Senior security engineer" /></div>
          <div className="space-y-1"><Label>Component</Label>
            <Select value={f.component} onValueChange={set('component')}>
              <SelectTrigger className={field}><SelectValue /></SelectTrigger>
              <SelectContent>{COMPONENTS.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-1"><Label>Unit</Label>
            <Input className={field} value={f.unit} onChange={(e) => set('unit')(e.target.value)} placeholder="hour, device, seat-year…" /></div>
          <div className="space-y-1"><Label>Currency</Label>
            <Select value={f.currency} onValueChange={set('currency')}>
              <SelectTrigger className={field}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="USD">USD</SelectItem><SelectItem value="EUR">EUR</SelectItem></SelectContent>
            </Select></div>
          <div className="space-y-1"><Label>Applies to</Label>
            <Select value={f.entity_id} onValueChange={set('entity_id')}>
              <SelectTrigger className={field}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Whole organisation</SelectItem>
                {(entities.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
              </SelectContent>
            </Select></div>
          <div className="space-y-1"><Label>Lowest plausible unit cost</Label>
            <Input type="number" className={field} value={f.quote_low} onChange={(e) => set('quote_low')(e.target.value)} /></div>
          <div className="space-y-1"><Label>Highest plausible unit cost</Label>
            <Input type="number" className={field} value={f.quote_high} onChange={(e) => set('quote_high')(e.target.value)} /></div>
          <div className="col-span-2 space-y-1"><Label>Quote source</Label>
            <Input className={field} value={f.quote_source} onChange={(e) => set('quote_source')(e.target.value)} placeholder="e.g. Three vendor quotes, Nov 2026" />
            <p className="text-xs text-slate-400">The range is treated as a 90% interval. It is only a starting point: once a line has 3 or more recorded actuals, estimates use a range calibrated from them.</p></div>
          <Button className="col-span-2 bg-blue-600 hover:bg-blue-700" disabled={!valid || create.isLoading} onClick={submit}>Add cost line</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RecordActualDialog({ line }: { line: CostLine }) {
  const record = useRecordActual();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ unit_cost: '', quantity: '1', incurred_on: new Date().toISOString().slice(0, 10), document_type: 'invoice', source_ref: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const valid = Number(f.unit_cost) > 0 && Number(f.quantity) > 0 && f.source_ref.trim() && f.incurred_on;
  const submit = () => record.mutateAsync({
    cost_line_id: line.id, unit_cost: Number(f.unit_cost), quantity: Number(f.quantity), currency: line.currency,
    incurred_on: f.incurred_on, document_type: f.document_type as 'invoice', source_ref: f.source_ref.trim(),
  }).then(() => { toast.success('Actual recorded'); setOpen(false); }).catch(fail);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline" className={outline}><Receipt className="h-4 w-4 mr-1" />Record actual</Button></DialogTrigger>
      <DialogContent className="bg-slate-900 border-slate-700 text-white">
        <DialogHeader><DialogTitle>Record actual: {line.name}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1"><Label>Unit cost ({line.currency} per {line.unit})</Label>
            <Input type="number" className={field} value={f.unit_cost} onChange={(e) => set('unit_cost')(e.target.value)} /></div>
          <div className="space-y-1"><Label>Quantity ({line.unit})</Label>
            <Input type="number" className={field} value={f.quantity} onChange={(e) => set('quantity')(e.target.value)} /></div>
          <div className="space-y-1"><Label>Date incurred</Label>
            <Input type="date" className={field} value={f.incurred_on} onChange={(e) => set('incurred_on')(e.target.value)} /></div>
          <div className="space-y-1"><Label>Document</Label>
            <Select value={f.document_type} onValueChange={set('document_type')}>
              <SelectTrigger className={field}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="invoice">Invoice</SelectItem><SelectItem value="sow">Statement of work</SelectItem>
                <SelectItem value="contract">Contract</SelectItem><SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select></div>
          <div className="col-span-2 space-y-1"><Label>Document reference</Label>
            <Input className={field} value={f.source_ref} onChange={(e) => set('source_ref')(e.target.value)} placeholder="e.g. INV-2026-114" />
            <p className="text-xs text-slate-400">Actuals cannot be edited or deleted once recorded; they are part of the audit trail.</p></div>
          <Button className="col-span-2 bg-blue-600 hover:bg-blue-700" disabled={!valid || record.isLoading} onClick={submit}>Record actual</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---- Estimates --------------------------------------------------------------------------------

function EstimatesPanel() {
  const { currentTenant } = useAuth();
  const canEdit = hasRole(currentTenant?.role, 'analyst');
  const estimates = useCostEstimates();
  const entities = useEntities();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const list = estimates.data ?? [];
  const selected = list.find((e) => e.id === selectedId) ?? list[0] ?? null;
  const entityName = useMemo(() => new Map((entities.data ?? []).map((e) => [e.id, e.name])), [entities.data]);

  return (
    <Card className={panel}>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="text-white">Cost estimates</CardTitle>
          <CardDescription className="text-slate-400">
            P10/P50/P90 cost range for a remediation plan or engagement, simulated on the server in {currentTenant?.base_currency}.
          </CardDescription>
        </div>
        {canEdit && <NewEstimateDialog onCreated={setSelectedId} />}
      </CardHeader>
      <CardContent className="space-y-6">
        {list.length === 0 ? (
          <EmptyState title="No estimates yet" body={canEdit ? 'Create an estimate from your cost lines.' : 'Ask an analyst to create an estimate.'} />
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {list.map((e) => (
                <Button key={e.id} size="sm" variant={e.id === selected?.id ? 'default' : 'outline'}
                  className={e.id === selected?.id ? 'bg-blue-600' : outline} onClick={() => setSelectedId(e.id)}>
                  {e.name}<span className="ml-2 text-xs opacity-70">{entityName.get(e.entity_id)}</span>
                </Button>
              ))}
            </div>
            {selected && <EstimateDetail key={selected.id} estimate={selected} canEdit={canEdit} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function NewEstimateDialog({ onCreated }: { onCreated: (id: string) => void }) {
  const entities = useEntities();
  const create = useCreateEstimate();
  const [open, setOpen] = useState(false);
  const [entityId, setEntityId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const submit = () => create.mutateAsync({ entity_id: entityId!, name: name.trim(), items: [] })
    .then((e) => { onCreated(e.id); setOpen(false); setName(''); toast.success('Estimate created: add cost lines to it'); }).catch(fail);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" className="bg-blue-600 hover:bg-blue-700"><Plus className="h-4 w-4 mr-1" />New estimate</Button></DialogTrigger>
      <DialogContent className="bg-slate-900 border-slate-700 text-white">
        <DialogHeader><DialogTitle>New cost estimate</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label>Entity</Label>
            <Select value={entityId ?? undefined} onValueChange={setEntityId}>
              <SelectTrigger className={field}><SelectValue placeholder="Choose an entity" /></SelectTrigger>
              <SelectContent>{(entities.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-1"><Label>Name</Label>
            <Input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Replace unsupported claims servers" /></div>
          <Button className="w-full bg-blue-600 hover:bg-blue-700" disabled={!entityId || name.trim().length < 2 || create.isLoading} onClick={submit}>Create estimate</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EstimateDetail({ estimate, canEdit }: { estimate: CostEstimate; canEdit: boolean }) {
  const lines = useCostLines();
  const save = useSaveEstimateItems();
  const run = useRunCostEstimate();
  const runs = useCostRuns(estimate.id);
  const [items, setItems] = useState<EstimateItem[]>(estimate.items ?? []);
  const [dirty, setDirty] = useState(false);
  const [iterations, setIterations] = useState('20000');
  const [runId, setRunId] = useState<string | null>(null);
  const lineById = useMemo(() => new Map((lines.data ?? []).map((l) => [l.id, l])), [lines.data]);
  const available = (lines.data ?? []).filter((l) => (l.entity_id === null || l.entity_id === estimate.entity_id) && !items.some((i) => i.cost_line_id === l.id));
  const validation = EstimateItemsSchema.safeParse(items);

  const update = (i: number, patch: Partial<EstimateItem>) => { setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x))); setDirty(true); };
  const persist = async () => {
    if (!validation.success) { toast.error('Each item needs a quantity range with high at least low'); return false; }
    await save.mutateAsync({ id: estimate.id, items: validation.data });
    setDirty(false);
    return true;
  };
  const doRun = async () => {
    try {
      if (dirty && !(await persist())) return;
      const r = await run.mutateAsync({ estimate_id: estimate.id, iterations: Number(iterations) });
      setRunId(r.id);
      toast.success('Estimate complete');
    } catch (e) { fail(e); }
  };
  const runList = runs.data ?? [];
  const shown = runList.find((r) => r.id === runId) ?? runList[0] ?? null;

  return (
    <div className="space-y-5">
      <Table>
        <TableHeader><TableRow>
          <TableHead className="text-slate-300">Cost line</TableHead>
          <TableHead className="text-slate-300">Unit cost range</TableHead>
          <TableHead className="text-slate-300">Quantity, low</TableHead>
          <TableHead className="text-slate-300">Quantity, high</TableHead>
          {canEdit && <TableHead />}
        </TableRow></TableHeader>
        <TableBody>
          {items.map((it, i) => {
            const l = lineById.get(it.cost_line_id);
            return (
              <TableRow key={it.cost_line_id}>
                <TableCell className="text-white">{l?.name ?? 'Removed line'}<div className="text-xs text-slate-500">{l && `${componentLabel(l.component)} · per ${l.unit}`}</div></TableCell>
                <TableCell className="text-slate-300">{l ? `${formatMoney(Number(l.quote_low), l.currency)} – ${formatMoney(Number(l.quote_high), l.currency)}` : '—'}</TableCell>
                <TableCell><Input type="number" disabled={!canEdit} className={`w-28 ${field}`} value={Number.isFinite(it.quantity_low) ? it.quantity_low : ''}
                  onChange={(e) => update(i, { quantity_low: e.target.value === '' ? NaN : Number(e.target.value) })} /></TableCell>
                <TableCell><Input type="number" disabled={!canEdit} className={`w-28 ${field}`} value={Number.isFinite(it.quantity_high) ? it.quantity_high : ''}
                  onChange={(e) => update(i, { quantity_high: e.target.value === '' ? NaN : Number(e.target.value) })} /></TableCell>
                {canEdit && <TableCell><Button size="sm" variant="ghost" className="text-slate-400 hover:text-red-300"
                  onClick={() => { setItems((xs) => xs.filter((_, j) => j !== i)); setDirty(true); }}><Trash2 className="h-4 w-4" /></Button></TableCell>}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {items.length === 0 && <p className="text-sm text-slate-400">No items yet.</p>}

      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <Select value="" onValueChange={(id) => { setItems((xs) => [...xs, { cost_line_id: id, quantity_low: 1, quantity_high: 1 }]); setDirty(true); }}>
            <SelectTrigger className={`w-64 ${field}`}><SelectValue placeholder={available.length ? 'Add a cost line…' : 'No more cost lines to add'} /></SelectTrigger>
            <SelectContent>{available.map((l) => <SelectItem key={l.id} value={l.id}>{l.name} ({l.unit})</SelectItem>)}</SelectContent>
          </Select>
          <Button variant="outline" className={outline} disabled={!dirty || save.isLoading}
            onClick={() => persist().then((ok) => ok && toast.success('Estimate saved')).catch(fail)}><Save className="h-4 w-4 mr-1" />Save</Button>
          <Select value={iterations} onValueChange={setIterations}>
            <SelectTrigger className={`w-40 ${field}`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="10000">10,000 iterations</SelectItem><SelectItem value="20000">20,000 iterations</SelectItem>
              <SelectItem value="50000">50,000 iterations</SelectItem>
            </SelectContent>
          </Select>
          <Button className="bg-blue-600 hover:bg-blue-700" disabled={!validation.success || run.isLoading} onClick={doRun}>
            <Play className="h-4 w-4 mr-1" />{run.isLoading ? 'Running…' : 'Run estimate'}
          </Button>
        </div>
      )}

      {shown ? <CostRunResults run={shown} lineById={lineById} /> : (
        <EmptyState title="No runs yet" body={canEdit ? 'Add cost lines with quantities, then run the estimate.' : 'No estimate has been run yet.'} />
      )}
      {runList.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {runList.map((r) => (
            <Badge key={r.id} variant="outline" onClick={() => setRunId(r.id)}
              className={`cursor-pointer ${r.id === shown?.id ? 'border-blue-400 text-blue-300' : 'border-slate-600 text-slate-300'}`}>
              {new Date(r.created_at).toLocaleString()} · P50 {formatMoney(Number(r.p50), r.currency)}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}

function CostRunResults({ run, lineById }: { run: CostRun; lineById: Map<string, CostLine> }) {
  const cur = run.currency;
  const r = run.results ?? {};
  const evidence = r.evidence ?? [];
  const calibrated = evidence.filter((e) => e.basis === 'calibrated').length;
  const stats: Array<[string, number | null | undefined, string]> = [
    ['P10', run.p10, '1 in 10 chance it costs less'], ['P50 (median)', run.p50, 'equally likely above or below'],
    ['Mean', run.mean, 'expected cost'], ['P90', run.p90, '1 in 10 chance it costs more'],
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map(([label, v, note]) => (
          <div key={label} className="rounded-md border border-slate-700 bg-slate-900/50 p-3">
            <div className="text-xs text-slate-400">{label}</div>
            <div className="text-lg font-semibold text-white">{formatMoney(v == null ? null : Number(v), cur)}</div>
            <div className="text-[11px] text-slate-500">{note}</div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <h4 className="text-sm font-medium text-slate-200 mb-2">Cost by line ({cur})</h4>
          <Table>
            <TableHeader><TableRow>
              <TableHead className="text-slate-300">Line</TableHead><TableHead className="text-slate-300">Share</TableHead>
              <TableHead className="text-slate-300 text-right">P10</TableHead><TableHead className="text-slate-300 text-right">Mean</TableHead>
              <TableHead className="text-slate-300 text-right">P90</TableHead><TableHead className="text-slate-300">Evidence</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {(r.items ?? []).map((it) => {
                const ev = evidence.find((e) => e.cost_line_id === it.id);
                const n = ev?.actuals ?? 0;
                return (
                  <TableRow key={it.id}>
                    <TableCell className="text-white">{lineById.get(it.id)?.name ?? it.label}</TableCell>
                    <TableCell className="w-36"><div className="flex items-center gap-2">
                      <div className="h-2 flex-1 rounded bg-slate-700"><div className="h-2 rounded bg-blue-400" style={{ width: `${Math.max(it.shareOfMean * 100, 1)}%` }} /></div>
                      <span className="text-xs text-slate-300 w-9 text-right">{(it.shareOfMean * 100).toFixed(0)}%</span></div></TableCell>
                    <TableCell className="text-right text-slate-300">{formatMoney(it.p10, cur)}</TableCell>
                    <TableCell className="text-right text-slate-200">{formatMoney(it.mean, cur)}</TableCell>
                    <TableCell className="text-right text-slate-300">{formatMoney(it.p90, cur)}</TableCell>
                    <TableCell className="text-xs text-slate-400">{ev?.basis === 'calibrated' && ev.posterior
                      ? <span className="text-green-300" title={`Quote ${formatMoney(ev.quote?.low, cur)}–${formatMoney(ev.quote?.high, cur)} per unit; calibrated ${formatMoney(ev.posterior.low, cur)}–${formatMoney(ev.posterior.high, cur)}`}>calibrated from {n} actuals</span>
                      : <>quote range · {n} actual{n === 1 ? '' : 's'}{n > 0 ? ` (calibrates at ${MIN_ACTUALS})` : ''}</>}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        <div>
          <h4 className="text-sm font-medium text-slate-200 mb-2">Mean cost by component</h4>
          <div className="space-y-2">
            {COMPONENTS.map(([k, label]) => (
              <div key={k} className="flex justify-between text-sm">
                <span className="text-slate-300">{label}</span><span className="text-white">{formatMoney(r.byComponent?.[k] ?? 0, cur)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="rounded-md border border-slate-700 bg-slate-900/40 p-3 text-xs text-slate-400 space-y-1">
        {r.modelB ? (
          <div>Basis: <span className="text-slate-200">{calibrated === 0 ? 'vendor-quote ranges' : calibrated === evidence.length ? 'calibrated from actuals' : 'partly calibrated from actuals'}</span>.{' '}
            {calibrated} of {evidence.length} line{evidence.length === 1 ? '' : 's'} have {MIN_ACTUALS}+ recorded actuals and use a unit-cost range calibrated from them
            ({r.modelB.version}; the quote counts as {r.modelB.quotePriorStrength} actuals). Other lines keep the quote range, which is deliberately wide.</div>
        ) : (
          <div>Basis: <span className="text-slate-200">vendor-quote ranges</span> (run made before calibration was available).</div>
        )}
        <div>Engine {run.engine_version} · {run.iterations.toLocaleString()} iterations · seed {run.seed ?? '—'} · run {new Date(run.created_at).toLocaleString()}</div>
        <div>Currency: {run.fx?.length ? run.fx.map((f) => `${f.from}→${f.to} ${Number(f.rate).toFixed(4)} (${f.source}, ${f.date})`).join('; ') : `${cur}, no conversion`}</div>
      </div>
    </div>
  );
}
