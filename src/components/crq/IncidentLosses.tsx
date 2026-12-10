import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { getSupabase } from '@/lib/supabase';
import { useAuth, hasRole } from '@/components/AuthProvider';
import { formatMoney, useEntities } from '@/hooks/useCrqData';
import { useIngest } from '@/hooks/useRiskRegister';
import { EmptyState } from './SampleDataNotice';

interface LossRow {
  id: string; entity_id: string; asset_class: string; source_system: string; loss_ref: string; title: string | null; occurred_at: string;
  primary_amount: string; secondary_amount: string; currency: 'USD' | 'EUR'; is_demo: boolean;
}
const CLASSES: Array<[string, string]> = [
  ['EXT_WEB', 'Internet-facing web apps'], ['EXT_NET', 'Internet-facing network / email'], ['IDENTITY_INFRA', 'Identity infrastructure'],
  ['DATA_STORE', 'Data stores'], ['OT_ICS', 'OT / industrial control'], ['CLOUD_WORKLOAD', 'Cloud workloads'],
  ['INT_SERVER', 'Internal servers'], ['INT_ENDPOINT', 'Workstations and laptops'],
];
const className = new Map(CLASSES);
const outline = 'border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white';

function RecordLossDialog() {
  const { currentTenant } = useAuth();
  const entities = useEntities();
  const ingest = useIngest();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ entity: '', cls: 'INT_SERVER', title: '', date: new Date().toISOString().slice(0, 10), primary: '', secondary: '', currency: currentTenant?.base_currency ?? 'EUR' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const primary = Number(f.primary || 0); const secondary = Number(f.secondary || 0);
  const valid = !!f.entity && f.title.trim().length >= 3 && Number.isFinite(primary) && Number.isFinite(secondary) && primary >= 0 && secondary >= 0 && primary + secondary > 0;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" className={outline}><Plus className="h-4 w-4 mr-1" />Record a loss</Button></DialogTrigger>
      <DialogContent className="bg-slate-900 border-slate-700 text-white max-w-xl">
        <DialogHeader><DialogTitle>Record an incident loss</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label>Entity</Label>
              <Select value={f.entity} onValueChange={set('entity')}>
                <SelectTrigger className="bg-slate-800 border-slate-600"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{(entities.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label>Affected asset type</Label>
              <Select value={f.cls} onValueChange={set('cls')}>
                <SelectTrigger className="bg-slate-800 border-slate-600"><SelectValue /></SelectTrigger>
                <SelectContent>{CLASSES.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
              </Select></div>
          </div>
          <div className="space-y-1"><Label>Incident</Label>
            <Input className="bg-slate-800 border-slate-600" placeholder="e.g. SIR0012345 ransomware on file servers" value={f.title} onChange={(e) => set('title')(e.target.value)} /></div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1"><Label>Date</Label>
              <Input type="date" className="bg-slate-800 border-slate-600" value={f.date} onChange={(e) => set('date')(e.target.value)} /></div>
            <div className="space-y-1"><Label>Direct cost</Label>
              <Input inputMode="decimal" className="bg-slate-800 border-slate-600" placeholder="0" value={f.primary} onChange={(e) => set('primary')(e.target.value)} /></div>
            <div className="space-y-1"><Label>Fines, legal, reputation</Label>
              <Input inputMode="decimal" className="bg-slate-800 border-slate-600" placeholder="0" value={f.secondary} onChange={(e) => set('secondary')(e.target.value)} /></div>
          </div>
          <div className="space-y-1 w-32"><Label>Currency</Label>
            <Select value={f.currency} onValueChange={set('currency')}>
              <SelectTrigger className="bg-slate-800 border-slate-600"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="EUR">EUR</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent>
            </Select></div>
          <p className="text-xs text-slate-400">Direct cost covers response, recovery, replacement and lost productivity. Costs from ServiceNow security
            incidents arrive automatically when that connector is added (Integrations tab).</p>
          <Button className="bg-blue-600 hover:bg-blue-700" disabled={!valid || ingest.isLoading}
            onClick={() => ingest.mutateAsync({ kind: 'loss', entity_id: f.entity, source_system: 'Manual entry', records: [{
              loss_id: crypto.randomUUID(), title: f.title.trim(), occurred_at: new Date(`${f.date}T00:00:00Z`).toISOString(), asset_class: f.cls as 'INT_SERVER',
              primary_amount: primary, secondary_amount: secondary, currency: f.currency as 'EUR' }] })
              .then(() => { toast.success('Loss recorded; risk recalculated'); setOpen(false); setF((x) => ({ ...x, title: '', primary: '', secondary: '' })); })
              .catch((e) => toast.error((e as Error).message))}>
            Save loss
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function IncidentLosses() {
  const { currentTenant } = useAuth();
  const t = currentTenant!;
  const qc = useQueryClient();
  const canAnalyse = hasRole(t.role, 'analyst');
  const isAdmin = hasRole(t.role, 'admin');
  const losses = useQuery(['loss-events', t.tenant_id], async () => {
    const { data, error } = await getSupabase().from('loss_events').select('*').eq('tenant_id', t.tenant_id).order('occurred_at', { ascending: false }).limit(200);
    if (error) throw new Error(error.message);
    return data as LossRow[];
  });
  const remove = useMutation(async (id: string) => {
    const { error } = await getSupabase().from('loss_events').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }, { onSuccess: () => { qc.invalidateQueries(['loss-events', t.tenant_id]); qc.invalidateQueries(['audit', t.tenant_id]); } });
  const rows = losses.data ?? [];

  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="text-white">Your incident losses</CardTitle>
          <CardDescription className="text-slate-400">
            What past incidents actually cost. These are the strongest evidence for loss size: after a few incidents of a kind they outweigh
            asset values and public breach data. Recording a loss recalculates risk; a deletion applies at the next recalculation.
          </CardDescription>
        </div>
        {canAnalyse && <RecordLossDialog />}
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? <EmptyState title="No incident losses yet" body="Record one, import them, or connect ServiceNow security incident costs." /> : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="text-slate-300">Date</TableHead><TableHead className="text-slate-300">Incident</TableHead>
              <TableHead className="text-slate-300">Asset type</TableHead><TableHead className="text-slate-300 text-right">Direct</TableHead>
              <TableHead className="text-slate-300 text-right">Fines, legal, reputation</TableHead><TableHead className="text-slate-300">Source</TableHead>
              {isAdmin && <TableHead />}
            </TableRow></TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-slate-300">{r.occurred_at}</TableCell>
                  <TableCell className="text-white">{r.title ?? r.loss_ref}{r.is_demo && <span className="ml-2 text-xs text-amber-300">Demo</span>}</TableCell>
                  <TableCell className="text-slate-300">{className.get(r.asset_class) ?? r.asset_class}</TableCell>
                  <TableCell className="text-right text-white">{formatMoney(Number(r.primary_amount), r.currency)}</TableCell>
                  <TableCell className="text-right text-slate-300">{Number(r.secondary_amount) > 0 ? formatMoney(Number(r.secondary_amount), r.currency) : '—'}</TableCell>
                  <TableCell className="text-slate-400 text-xs">{r.source_system}</TableCell>
                  {isAdmin && (
                    <TableCell>
                      <Button size="sm" variant="ghost" className="text-slate-400 hover:text-red-300" aria-label="Delete loss" disabled={remove.isLoading}
                        onClick={() => remove.mutateAsync(r.id).then(() => toast.success('Loss deleted')).catch((e) => toast.error((e as Error).message))}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
