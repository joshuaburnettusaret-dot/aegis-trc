import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Upload } from 'lucide-react';
import { useEntities, formatMoney } from '@/hooks/useCrqData';
import { useIngest } from '@/hooks/useRiskRegister';
import { IngestRequest } from '@/engine/ingestSchema';

const field = 'bg-slate-800 border-slate-600 text-white';
const COLUMNS = {
  vulnerability: 'finding_id, asset_ref, asset_name, cve, title, cvss, native_severity, exploit_available, status, observed_at',
  detection: 'alert_id, asset_ref, asset_name, threat_signature, native_severity, detected_at',
};

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, commas and newlines inside quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  const [header, ...data] = rows;
  if (!header) return [];
  const keys = header.map((h) => h.trim().toLowerCase());
  return data.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

function coerce(rec: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (v === '' || v == null) continue;
    if (k === 'cvss') out[k] = Number(v);
    else if (k === 'exploit_available') out[k] = typeof v === 'boolean' ? v : /^(true|yes|1|y)$/i.test(String(v));
    else if (k === 'control_tags') out[k] = Array.isArray(v) ? v : String(v).split(/[;|]/).map((x) => x.trim()).filter(Boolean);
    else if ((k === 'observed_at' || k === 'detected_at') && !Number.isNaN(Date.parse(String(v)))) out[k] = new Date(String(v)).toISOString();
    else out[k] = v;
  }
  return out;
}

export function ImportTelemetryDialog() {
  const entities = useEntities();
  const ingest = useIngest();
  const [open, setOpen] = useState(false);
  const [entityId, setEntityId] = useState<string | null>(null);
  const [kind, setKind] = useState<'vulnerability' | 'detection'>('vulnerability');
  const [source, setSource] = useState('');
  const [text, setText] = useState('');

  const parse = () => {
    const t = text.trim();
    const raw: Record<string, unknown>[] = t.startsWith('[') || t.startsWith('{')
      ? (() => { const j = JSON.parse(t); return Array.isArray(j) ? j : j.records ?? []; })()
      : parseCsv(t);
    return IngestRequest.safeParse({ kind, entity_id: entityId, source_system: source.trim(), records: raw.map(coerce) });
  };

  const submit = async () => {
    let parsed;
    try { parsed = parse(); } catch { toast.error('Could not read the data: paste CSV with a header row, or a JSON array'); return; }
    if (!parsed.success) {
      const i = parsed.error.issues[0];
      toast.error(`Row problem at ${i.path.join('.')}: ${i.message}`);
      return;
    }
    try {
      const s = await ingest.mutateAsync(parsed.data);
      toast.success(`${s.events} new event${s.events === 1 ? '' : 's'}, ${s.duplicates} duplicate${s.duplicates === 1 ? '' : 's'} skipped`
        + (s.assets_created ? `, ${s.assets_created} new asset${s.assets_created === 1 ? '' : 's'} registered` : '')
        + (s.risk ? `. Expected annual loss now ${formatMoney(s.risk.mean, s.risk.currency as 'USD' | 'EUR')}` : ''));
      setOpen(false);
      setText('');
    } catch (e) { toast.error((e as Error).message); }
  };

  const onFile = async (f: File | undefined) => { if (f) setText(await f.text()); };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button className="bg-blue-600 hover:bg-blue-700"><Upload className="h-4 w-4 mr-1" />Import telemetry</Button></DialogTrigger>
      <DialogContent className="bg-slate-900 border-slate-700 text-white max-w-2xl">
        <DialogHeader><DialogTitle>Import scanner findings or EDR/SIEM detections</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-slate-400">
            For tools that are not connected yet: paste or upload an export. Connected tools send the same records automatically.
            Re-importing the same records is safe; duplicates are skipped.
          </p>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1"><Label>Entity</Label>
              <Select value={entityId ?? undefined} onValueChange={setEntityId}>
                <SelectTrigger className={field}><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{(entities.data ?? []).map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-1"><Label>Type</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
                <SelectTrigger className={field}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="vulnerability">Scanner findings</SelectItem>
                  <SelectItem value="detection">EDR / SIEM detections</SelectItem>
                </SelectContent>
              </Select></div>
            <div className="space-y-1"><Label>Source tool</Label>
              <Input className={field} value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. Tenable, Defender" /></div>
          </div>
          <div className="space-y-1">
            <Label>CSV (with header row) or JSON array</Label>
            <Textarea rows={8} className={`${field} font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)}
              placeholder={COLUMNS[kind]} />
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">Columns: {COLUMNS[kind]}</span>
              <input type="file" accept=".csv,.json,text/csv,application/json" className="text-xs text-slate-400"
                onChange={(e) => onFile(e.target.files?.[0])} />
            </div>
          </div>
          <Button className="w-full bg-blue-600 hover:bg-blue-700" disabled={!entityId || source.trim().length < 2 || !text.trim() || ingest.isLoading} onClick={submit}>
            {ingest.isLoading ? 'Importing and recalculating…' : 'Import and recalculate risk'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
