import { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { useAuth, hasRole } from '@/components/AuthProvider';
import { useAssets, useCreateAsset, useCreateEntity, useEntities, useTaxonomies, formatMoney, Asset } from '@/hooks/useCrqData';
import { EmptyState } from './SampleDataNotice';

const CRIT_COLOR: Record<Asset['criticality'], string> = {
  critical: 'border-red-500 text-red-400', high: 'border-orange-500 text-orange-400',
  medium: 'border-yellow-500 text-yellow-400', low: 'border-slate-500 text-slate-300',
};

export function AssetInventory() {
  const { currentTenant } = useAuth();
  const canEdit = hasRole(currentTenant?.role, 'analyst');
  const assets = useAssets();
  const entities = useEntities();
  const entityName = useMemo(() => new Map((entities.data ?? []).map((e) => [e.id, e.name])), [entities.data]);

  const buckets = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of assets.data ?? []) m.set(`${a.asset_class}:${a.primary_control}`, (m.get(`${a.asset_class}:${a.primary_control}`) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [assets.data]);

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader className="flex flex-row items-start justify-between">
          <div>
            <CardTitle className="text-white">Asset inventory</CardTitle>
            <CardDescription className="text-slate-400">
              Assets by entity, classified into asset class and primary (weakest) control class.
            </CardDescription>
          </div>
          {canEdit && (
            <div className="flex gap-2">
              <AddEntityDialog />
              <AddAssetDialog />
            </div>
          )}
        </CardHeader>
        <CardContent>
          {assets.isLoading ? (
            <p className="text-slate-400">Loading…</p>
          ) : assets.error ? (
            <p className="text-red-400">Could not load assets: {(assets.error as Error).message}</p>
          ) : (assets.data ?? []).length === 0 ? (
            <EmptyState title="No assets yet" body={canEdit ? 'Add an entity, then add assets, or connect a data source.' : 'Ask an analyst to add assets.'} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-slate-300">Asset</TableHead>
                  <TableHead className="text-slate-300">Entity</TableHead>
                  <TableHead className="text-slate-300">Asset class</TableHead>
                  <TableHead className="text-slate-300">Primary control</TableHead>
                  <TableHead className="text-slate-300">Criticality</TableHead>
                  <TableHead className="text-slate-300 text-right">Value</TableHead>
                  <TableHead className="text-slate-300">Confidence</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(assets.data ?? []).map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="text-white">{a.name}</TableCell>
                    <TableCell className="text-slate-300">{entityName.get(a.entity_id) ?? '—'}</TableCell>
                    <TableCell><code className="text-blue-300">{a.asset_class}</code></TableCell>
                    <TableCell><code className="text-purple-300">{a.primary_control}</code></TableCell>
                    <TableCell><Badge variant="outline" className={CRIT_COLOR[a.criticality]}>{a.criticality}</Badge></TableCell>
                    <TableCell className="text-right text-slate-200">{formatMoney(a.value_estimate, currentTenant?.base_currency)}</TableCell>
                    <TableCell className="text-slate-300">{a.confidence_flag}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {buckets.length > 0 && (
        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader>
            <CardTitle className="text-white">Populated buckets</CardTitle>
            <CardDescription className="text-slate-400">
              Asset class × control class pairs that will feed the simulation. Partial population is expected.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {buckets.map(([k, n]) => (
              <Badge key={k} variant="outline" className="border-slate-500 text-slate-200">{k} · {n}</Badge>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function AddEntityDialog() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const create = useCreateEntity();
  const submit = async () => {
    if (!name.trim()) return toast.error('Name is required');
    try {
      await create.mutateAsync({ name: name.trim(), country: country.trim().toUpperCase() || null });
      toast.success('Entity added');
      setOpen(false); setName(''); setCountry('');
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" size="sm">Add entity</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Add entity</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ministry of Finance" /></div>
          <div><Label>Country (ISO 2-letter)</Label><Input value={country} maxLength={2} onChange={(e) => setCountry(e.target.value)} placeholder="ME" /></div>
          <Button onClick={submit} disabled={create.isLoading}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AddAssetDialog() {
  const [open, setOpen] = useState(false);
  const entities = useEntities();
  const tax = useTaxonomies();
  const create = useCreateAsset();
  const [form, setForm] = useState({ entity_id: '', name: '', asset_class: 'INT_SERVER', control: 'UNMANAGED', criticality: 'medium' as Asset['criticality'], value: '' });
  const submit = async () => {
    if (!form.entity_id || !form.name.trim()) return toast.error('Entity and name are required');
    try {
      await create.mutateAsync({
        entity_id: form.entity_id, name: form.name.trim(), asset_class: form.asset_class,
        control_tags: [form.control], criticality: form.criticality,
        value_estimate: form.value ? Number(form.value) : null,
      });
      toast.success('Asset added');
      setOpen(false);
      setForm((f) => ({ ...f, name: '', value: '' }));
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" className="bg-blue-600 hover:bg-blue-700">Add asset</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Add asset</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Entity</Label>
            <Select value={form.entity_id} onValueChange={(v) => setForm({ ...form, entity_id: v })}>
              <SelectTrigger><SelectValue placeholder="Choose entity" /></SelectTrigger>
              <SelectContent>{(entities.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div>
            <Label>Asset class</Label>
            <Select value={form.asset_class} onValueChange={(v) => setForm({ ...form, asset_class: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{(tax.data?.assetClasses ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.id}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label>Control</Label>
            <Select value={form.control} onValueChange={(v) => setForm({ ...form, control: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{(tax.data?.controlClasses ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.id}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label>Criticality</Label>
            <Select value={form.criticality} onValueChange={(v) => setForm({ ...form, criticality: v as Asset['criticality'] })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{['critical', 'high', 'medium', 'low'].map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div><Label>Value estimate</Label><Input type="number" min={0} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></div>
          <Button onClick={submit} disabled={create.isLoading}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
