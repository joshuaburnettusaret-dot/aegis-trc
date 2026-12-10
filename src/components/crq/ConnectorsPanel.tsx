import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Plug, RefreshCw, ShieldCheck } from 'lucide-react';
import { getSupabase, IS_PREVIEW } from '@/lib/supabase';
import { apiGet, apiPost } from '@/lib/api';
import { useAuth, hasRole } from '@/components/AuthProvider';
import { useEntities } from '@/hooks/useCrqData';
import { EmptyState } from './SampleDataNotice';

const panel = 'bg-slate-800/50 border-slate-700';
const field = 'bg-slate-800 border-slate-600 text-white';

interface ConnectorKind {
  kind: string; vendor: string; product: string; reads: string[]; permissions: string[];
  fields: Array<{ name: string; label: string; secret?: boolean; placeholder?: string; help?: string; optional?: boolean; options?: Array<{ value: string; label: string }> }>;
}
interface Connector {
  id: string; entity_id: string; kind: string; display_name: string; enabled: boolean;
  last_sync_at: string | null; last_status: string | null; last_message: string | null; created_at: string;
}

export function ConnectorsPanel() {
  const { currentTenant } = useAuth();
  const t = currentTenant?.tenant_id;
  const isAdmin = hasRole(currentTenant?.role, 'admin');
  const canSync = hasRole(currentTenant?.role, 'analyst');
  const qc = useQueryClient();
  const entities = useEntities();
  const kinds = useQuery(['connector-kinds'], () => apiGet<ConnectorKind[]>('/v1/connector-kinds'), { staleTime: Infinity });
  const connectors = useQuery(['connectors', t], async () => {
    const { data, error } = await getSupabase().from('connectors').select('*').eq('tenant_id', t).order('created_at');
    if (error) throw new Error(error.message);
    return data as Connector[];
  }, { enabled: !!t });
  const sync = useMutation((id: string) => apiPost<{ message: string }>(`/v1/connectors/${id}/sync`, {}), {
    onSuccess: (r) => { toast.success(r.message); qc.invalidateQueries(['connectors', t]); qc.invalidateQueries(['risk-run', t]); },
    onError: (e) => toast.error((e as Error).message),
  });
  const kindName = (k: string) => { const x = kinds.data?.find((y) => y.kind === k); return x ? `${x.vendor} ${x.product}` : k; };
  const entityName = (id: string) => entities.data?.find((e) => e.id === id)?.name ?? '—';

  return (
    <Card className={panel}>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="text-white">Connected security tools</CardTitle>
          <CardDescription className="text-slate-400">
            Read-only API connections to the customer's existing security stack. Findings and detections sync every 15 minutes and
            the business risk register recalculates automatically. Credentials are encrypted and never shown again.
          </CardDescription>
        </div>
        {isAdmin && <AddConnectorDialog kinds={kinds.data ?? []} />}
      </CardHeader>
      <CardContent>
        {IS_PREVIEW ? <EmptyState title="Not available in the preview" body="Live connectors need the deployed server." />
          : (connectors.data ?? []).length === 0 ? (
            <EmptyState title="No tools connected yet"
              body={(kinds.data ?? []).length ? 'Add a read-only connection to start the automatic risk register.' : 'Connector types are being added; meanwhile, import exports from the Business Risk tab.'} />
          ) : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="text-slate-300">Connection</TableHead><TableHead className="text-slate-300">Product</TableHead>
                <TableHead className="text-slate-300">Entity</TableHead><TableHead className="text-slate-300">Last sync</TableHead>
                <TableHead className="text-slate-300">Status</TableHead>{canSync && <TableHead />}
              </TableRow></TableHeader>
              <TableBody>
                {(connectors.data ?? []).map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="text-white">{c.display_name}</TableCell>
                    <TableCell className="text-slate-300">{kindName(c.kind)}</TableCell>
                    <TableCell className="text-slate-300">{entityName(c.entity_id)}</TableCell>
                    <TableCell className="text-slate-300">{c.last_sync_at ? new Date(c.last_sync_at).toLocaleString() : 'not yet'}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={c.last_status === 'error' ? 'border-red-500 text-red-300' : 'border-green-600 text-green-300'}>
                        {c.enabled ? c.last_status ?? 'connected' : 'paused'}
                      </Badge>
                      <div className="text-xs text-slate-500 max-w-xs truncate" title={c.last_message ?? ''}>{c.last_message}</div>
                    </TableCell>
                    {canSync && <TableCell>
                      <Button size="sm" variant="outline" className="border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white"
                        disabled={sync.isLoading} onClick={() => sync.mutate(c.id)}>
                        <RefreshCw className={`h-4 w-4 mr-1 ${sync.isLoading && sync.variables === c.id ? 'animate-spin' : ''}`} />Sync now
                      </Button>
                    </TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </CardContent>
    </Card>
  );
}

function AddConnectorDialog({ kinds }: { kinds: ConnectorKind[] }) {
  const { currentTenant } = useAuth();
  const entities = useEntities();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<string | null>(null);
  const [entityId, setEntityId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const k = kinds.find((x) => x.kind === kind);
  const missing = k?.fields.some((f) => !f.optional && !values[f.name]?.trim()) ?? true;
  const create = useMutation(() => {
    const config: Record<string, string> = {};
    const secret: Record<string, string> = {};
    for (const f of k!.fields) if (values[f.name]?.trim()) (f.secret ? secret : config)[f.name] = values[f.name].trim();
    return apiPost('/v1/connectors', { entity_id: entityId, kind, display_name: name.trim(), config, secret });
  }, {
    onSuccess: () => {
      toast.success('Connected. The first sync starts within a few minutes.');
      qc.invalidateQueries(['connectors', currentTenant?.tenant_id]);
      setOpen(false); setValues({});
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button className="bg-blue-600 hover:bg-blue-700" disabled={kinds.length === 0}><Plug className="h-4 w-4 mr-1" />Connect a tool</Button></DialogTrigger>
      <DialogContent className="bg-slate-900 border-slate-700 text-white max-w-xl">
        <DialogHeader><DialogTitle>Connect a security tool (read-only)</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label>Product</Label>
              <Select value={kind ?? undefined} onValueChange={(v) => { setKind(v); setValues({}); }}>
                <SelectTrigger className={field}><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{kinds.map((x) => <SelectItem key={x.kind} value={x.kind}>{x.vendor} {x.product}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label>Entity it covers</Label>
              <Select value={entityId ?? undefined} onValueChange={setEntityId}>
                <SelectTrigger className={field}><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{(entities.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}</SelectContent>
              </Select></div>
          </div>
          <div className="space-y-1"><Label>Connection name</Label>
            <Input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ministry Defender tenant" /></div>
          {k && (
            <>
              <div className="rounded-md border border-slate-700 bg-slate-800/60 p-3 text-xs text-slate-300 space-y-1">
                <div className="flex items-center gap-1 text-slate-200"><ShieldCheck className="h-4 w-4 text-green-400" />Read-only access. Grant only these permissions:</div>
                <ul className="list-disc pl-5">{k.permissions.map((p) => <li key={p}>{p}</li>)}</ul>
                <div>Reads: {k.reads.join('; ')}</div>
              </div>
              {k.fields.map((f) => (
                <div key={f.name} className="space-y-1">
                  <Label>{f.label}{f.optional ? ' (optional)' : ''}</Label>
                  {f.options ? (
                    <Select value={values[f.name] || undefined} onValueChange={(val) => setValues((v) => ({ ...v, [f.name]: val }))}>
                      <SelectTrigger className={field}><SelectValue placeholder="Choose" /></SelectTrigger>
                      <SelectContent>{f.options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                    </Select>
                  ) : (
                    <Input className={field} type={f.secret ? 'password' : 'text'} autoComplete="off" placeholder={f.placeholder}
                      value={values[f.name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
                  )}
                  {f.help && <p className="text-xs text-slate-500">{f.help}</p>}
                </div>
              ))}
            </>
          )}
          <Button className="w-full bg-blue-600 hover:bg-blue-700" disabled={!k || !entityId || name.trim().length < 2 || missing || create.isLoading}
            onClick={() => create.mutate()}>{create.isLoading ? 'Verifying credentials…' : 'Verify and connect'}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
