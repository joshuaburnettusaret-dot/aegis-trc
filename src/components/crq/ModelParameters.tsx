import { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { useAuth, hasRole } from '@/components/AuthProvider';
import { formatMoney } from '@/hooks/useCrqData';
import {
  useBaseParamSet, useCancelParams, useDecideParams, useParamSet, useParamSets, usePendingParamProposals, usePreviewParams,
  useProposeParams, type ParamSetRow, type RiskSummary,
} from '@/hooks/useModelParameters';
import { applyEdits, diffParams, flattenParams, GROUP_LABEL, validateProposal, type ParamChange, type ParamGroup } from '@/engine/paramGovernance';
import type { ModelParams } from '@/engine/modelA';
import { EmptyState } from './SampleDataNotice';

const panel = 'bg-slate-800/50 border-slate-700';
const outline = 'border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white';
const fail = (e: unknown) => {
  const err = e as Error & { details?: unknown };
  const details = Array.isArray(err.details) ? `: ${(err.details as string[]).slice(0, 3).join('; ')}` : '';
  toast.error(`${err.message}${details}`);
};
const STATUS_STYLE: Record<string, string> = {
  working_default: 'border-amber-500 text-amber-300', proposed: 'border-blue-500 text-blue-300',
  approved: 'border-green-500 text-green-300', rejected: 'border-red-500 text-red-300',
  cancelled: 'border-slate-500 text-slate-300', superseded: 'border-slate-500 text-slate-400',
};
const STATUS_LABEL: Record<string, string> = {
  working_default: 'Working default (not yet reviewed)', proposed: 'Waiting for approval', approved: 'Approved',
  rejected: 'Rejected', cancelled: 'Withdrawn', superseded: 'Replaced',
};
type Cur = 'USD' | 'EUR';
const fmt = (v: number | null, unit: string, cur: Cur) => {
  if (v == null) return '—';
  if (unit === 'reporting currency') return formatMoney(v, cur);
  if (unit === 'probability' || unit === 'share of asset value') return `${+(v * 100).toPrecision(4)}%`;
  return String(+v.toPrecision(6));
};
const GROUPS: ParamGroup[] = ['frequency', 'vulnerability', 'loss', 'learning'];

/** Inputs show percentages for shares and probabilities; this converts back to the stored fraction. */
const isPct = (unit: string) => unit === 'probability' || unit === 'share of asset value';

function ChangesTable({ changes, cur }: { changes: ParamChange[]; cur: Cur }) {
  if (changes.length === 0) return <p className="text-sm text-slate-400">No values differ from the set in force.</p>;
  return (
    <Table>
      <TableHeader><TableRow>
        <TableHead className="text-slate-300">Parameter</TableHead><TableHead className="text-slate-300">In force</TableHead>
        <TableHead className="text-slate-300">Proposed</TableHead>
      </TableRow></TableHeader>
      <TableBody>
        {changes.map((c) => (
          <TableRow key={c.path}>
            <TableCell className="text-slate-200">{c.label}<div className="text-xs text-slate-500">{GROUP_LABEL[c.group]}</div></TableCell>
            <TableCell className="text-slate-300">{fmt(c.from, c.unit, cur)}</TableCell>
            <TableCell className="text-white font-medium">{fmt(c.to, c.unit, cur)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function ImpactPreview({ id }: { id: string }) {
  const preview = usePreviewParams();
  const d = preview.data;
  const row = (label: string, k: keyof Pick<RiskSummary, 'mean' | 'p50' | 'p90'>) => {
    if (!d) return null;
    const a = d.current[k]; const b = d.proposed[k];
    const pct = a > 0 ? ((b - a) / a) * 100 : null;
    return (
      <TableRow key={k}>
        <TableCell className="text-slate-300">{label}</TableCell>
        <TableCell className="text-slate-300">{formatMoney(a, d.current.currency)}</TableCell>
        <TableCell className="text-white">{formatMoney(b, d.proposed.currency)}</TableCell>
        <TableCell className={pct == null ? 'text-slate-400' : pct > 0 ? 'text-amber-300' : 'text-green-300'}>
          {pct == null ? '—' : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`}
        </TableCell>
      </TableRow>
    );
  };
  return (
    <div className="space-y-2">
      <Button size="sm" variant="outline" className={outline} disabled={preview.isLoading}
        onClick={() => preview.mutateAsync(id).catch(fail)}>
        {preview.isLoading ? 'Calculating…' : d ? 'Recalculate impact' : 'Show impact on current risk'}
      </Button>
      {d && (
        <>
          <Table>
            <TableHeader><TableRow>
              <TableHead className="text-slate-300">Annual loss</TableHead><TableHead className="text-slate-300">In force</TableHead>
              <TableHead className="text-slate-300">With proposal</TableHead><TableHead className="text-slate-300">Change</TableHead>
            </TableRow></TableHeader>
            <TableBody>{[row('Expected (mean)', 'mean'), row('Typical year (P50)', 'p50'), row('Bad year (P90)', 'p90')]}</TableBody>
          </Table>
          <p className="text-xs text-slate-500">
            Both figures use today's telemetry and the same random seed, so the difference comes from the parameters. Nothing is saved.
          </p>
        </>
      )}
    </div>
  );
}

function ProposalEditor({ base, cur, onDone }: { base: ModelParams; cur: Cur; onDone: () => void }) {
  const leaves = useMemo(() => flattenParams(base), [base]);
  const [text, setText] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const propose = useProposeParams();

  const edits: Record<string, number> = {};
  const bad: string[] = [];
  for (const l of leaves) {
    const raw = text[l.path];
    if (raw === undefined || raw.trim() === '') continue;
    const n = Number(raw);
    if (!Number.isFinite(n)) { bad.push(l.label); continue; }
    const v = isPct(l.unit) ? n / 100 : n;
    if (v !== l.value) edits[l.path] = v;
  }
  const next = applyEdits(base, edits);
  const check = validateProposal(next, base);
  const changes = diffParams(base, next);
  const problems = [...bad.map((b) => `${b}: not a number`), ...check.problems];

  return (
    <div className="space-y-4 rounded-md border border-slate-700 p-4">
      <p className="text-sm text-slate-300">
        Change only the values you want to revise; blank fields keep the value in force. Shares and probabilities are entered as
        percentages. A different owner, or the Aegis team, must approve before the change affects any risk figure.
      </p>
      {GROUPS.map((g) => (
        <div key={g}>
          <h4 className="text-sm font-medium text-slate-200 mb-2">{GROUP_LABEL[g]}</h4>
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {leaves.filter((l) => l.group === g).map((l) => (
              <div key={l.path} className="flex items-center gap-2">
                <Label htmlFor={`p-${l.path}`} className="flex-1 text-xs text-slate-300">
                  {l.label}<span className="block text-slate-500">{isPct(l.unit) ? '%' : l.unit} · now {fmt(l.value, l.unit, cur)}</span>
                </Label>
                <Input id={`p-${l.path}`} inputMode="decimal" className="w-28 bg-slate-800 border-slate-600 text-white h-8"
                  placeholder={isPct(l.unit) ? String(+(l.value * 100).toPrecision(4)) : String(l.value)}
                  value={text[l.path] ?? ''} onChange={(e) => setText((t) => ({ ...t, [l.path]: e.target.value }))} />
              </div>
            ))}
          </div>
        </div>
      ))}
      <div>
        <h4 className="text-sm font-medium text-slate-200 mb-2">Your changes ({changes.length})</h4>
        <ChangesTable changes={changes} cur={cur} />
      </div>
      {problems.length > 0 && (
        <ul className="text-sm text-red-300 list-disc pl-5">{problems.slice(0, 6).map((p) => <li key={p}>{p}</li>)}</ul>
      )}
      <div className="space-y-1 max-w-xl">
        <Label className="text-slate-300">Reason and evidence</Label>
        <Textarea className="bg-slate-800 border-slate-600 text-white" value={reason} onChange={(e) => setReason(e.target.value)}
          placeholder="Why these values (e.g. internal incident history, insurer data, CISO judgement). At least 10 characters." />
      </div>
      <div className="flex gap-2">
        <Button className="bg-blue-600 hover:bg-blue-700"
          disabled={changes.length === 0 || problems.length > 0 || reason.trim().length < 10 || propose.isLoading}
          onClick={() => {
            const { version: _v, ...params } = next;
            propose.mutateAsync({ params, reason: reason.trim() })
              .then(() => { toast.success('Proposal submitted for approval'); onDone(); }).catch(fail);
          }}>
          Submit for approval
        </Button>
        <Button variant="outline" className={outline} onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}

function DecisionButtons({ id, note, onNote }: { id: string; note: string; onNote: (v: string) => void }) {
  const decide = useDecideParams();
  return (
    <div className="space-y-2 max-w-xl">
      <Textarea rows={2} className="bg-slate-800 border-slate-600 text-white text-sm" placeholder="Decision note (optional)"
        value={note} onChange={(e) => onNote(e.target.value)} />
      <div className="flex gap-2">
        <Button size="sm" className="bg-green-700 hover:bg-green-800" disabled={decide.isLoading}
          onClick={() => decide.mutateAsync({ id, approve: true, note })
            .then((r) => toast.success(r.risk ? `Approved. Risk recalculated: ${formatMoney(r.risk.mean, r.risk.currency)} expected annual loss` : 'Approved'))
            .catch(fail)}>Approve</Button>
        <Button size="sm" variant="outline" className={outline} disabled={decide.isLoading}
          onClick={() => decide.mutateAsync({ id, approve: false, note }).then(() => toast.success('Rejected')).catch(fail)}>Reject</Button>
      </div>
    </div>
  );
}

export function ModelParametersPanel() {
  const { currentTenant, user } = useAuth();
  const t = currentTenant!;
  const cur = t.base_currency;
  const isAdmin = hasRole(t.role, 'admin');
  const isOwner = t.role === 'owner';
  const sets = useParamSets();
  const cancel = useCancelParams();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [showAll, setShowAll] = useState(false);

  const active = sets.data?.active ?? null;
  const proposed = sets.data?.proposed ?? null;
  const leaves = active ? flattenParams(active.params) : [];

  return (
    <Card className={panel}>
      <CardHeader>
        <CardTitle className="text-white">Risk model parameters</CardTitle>
        <CardDescription className="text-slate-400">
          The starting estimates Model A uses before your own telemetry builds up, and how quickly telemetry takes over. Every
          change is a new version: an owner or admin proposes it, a different owner or the Aegis team approves it, and each risk
          result records the version it used.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {!active ? <EmptyState title="Loading parameters" body="The parameter set in force will appear here." /> : (
          <>
            <div className="flex flex-wrap gap-6 text-sm">
              <div><span className="text-slate-400">Version in force</span>
                <div className="text-lg font-semibold text-white font-mono">{active.version}</div></div>
              <div><span className="text-slate-400">Status</span>
                <div className="mt-1"><Badge variant="outline" className={STATUS_STYLE[active.status]}>{STATUS_LABEL[active.status]}</Badge></div></div>
              {active.decided_at && (
                <div><span className="text-slate-400">Approved</span>
                  <div className="text-slate-200 mt-1">{new Date(active.decided_at).toLocaleDateString()}</div></div>
              )}
            </div>
            {active.status === 'working_default' && (
              <p className="text-sm text-amber-200/90 rounded-md border border-amber-600/40 bg-amber-950/20 p-3">
                These are the platform's working defaults from the design package. They are not calibrated to your organisation;
                review them with your CISO and propose your own values where you have evidence.
              </p>
            )}

            {proposed ? (
              <div className="rounded-md border border-blue-600/50 bg-blue-950/20 p-4 space-y-3">
                <p className="text-sm text-blue-100">
                  Proposal <span className="font-mono">{proposed.version}</span>, submitted{' '}
                  {proposed.created_by === user?.id ? 'by you' : 'by another member'} on {new Date(proposed.created_at).toLocaleDateString()}.
                </p>
                {proposed.notes && <p className="text-sm text-slate-300">Reason: {proposed.notes}</p>}
                <ChangesTable changes={diffParams(active.params, proposed.params)} cur={cur} />
                <ImpactPreview id={proposed.id} />
                {proposed.created_by === user?.id ? (
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-slate-400">Waiting for another owner or the Aegis team to decide.</span>
                    <Button size="sm" variant="outline" className={outline} disabled={cancel.isLoading}
                      onClick={() => cancel.mutateAsync(proposed.id).then(() => toast.success('Proposal withdrawn')).catch(fail)}>
                      Withdraw proposal
                    </Button>
                  </div>
                ) : isOwner ? <DecisionButtons id={proposed.id} note={note} onNote={setNote} />
                  : <span className="text-xs text-slate-400">Waiting for an owner or the Aegis team to decide.</span>}
              </div>
            ) : editing ? (
              <ProposalEditor base={active.params} cur={cur} onDone={() => setEditing(false)} />
            ) : isAdmin ? (
              <Button className="bg-blue-600 hover:bg-blue-700" onClick={() => setEditing(true)}>Propose changes…</Button>
            ) : <p className="text-sm text-slate-400">Owners and admins can propose parameter changes.</p>}

            {!editing && (
              <div>
                <button type="button" className="text-sm text-blue-300 hover:underline" onClick={() => setShowAll((s) => !s)}>
                  {showAll ? 'Hide' : 'Show'} all {leaves.length} values in force
                </button>
                {showAll && GROUPS.map((g) => (
                  <div key={g} className="mt-3">
                    <h4 className="text-sm font-medium text-slate-200 mb-1">{GROUP_LABEL[g]}</h4>
                    <Table>
                      <TableBody>
                        {leaves.filter((l) => l.group === g).map((l) => (
                          <TableRow key={l.path}>
                            <TableCell className="text-slate-300 py-1.5">{l.label}</TableCell>
                            <TableCell className="text-white py-1.5 text-right">{fmt(l.value, l.unit, cur)}</TableCell>
                            <TableCell className="text-slate-500 text-xs py-1.5">{l.unit}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ))}
              </div>
            )}

            <History rows={sets.data?.history ?? []} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

function History({ rows }: { rows: ParamSetRow[] }) {
  return (
    <div>
      <h4 className="text-sm font-medium text-slate-300 mb-2">Version history</h4>
      {rows.length === 0 ? <p className="text-sm text-slate-500">No organisation-specific versions yet: the platform working default is in force.</p> : (
        <Table>
          <TableHeader><TableRow>
            <TableHead className="text-slate-300">Version</TableHead><TableHead className="text-slate-300">Proposed</TableHead>
            <TableHead className="text-slate-300">Replaces</TableHead><TableHead className="text-slate-300">Reason</TableHead>
            <TableHead className="text-slate-300">Status</TableHead><TableHead className="text-slate-300">Decision note</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="text-white font-mono text-xs">{r.version}</TableCell>
                <TableCell className="text-slate-300">{new Date(r.created_at).toLocaleDateString()}</TableCell>
                <TableCell className="text-slate-400 font-mono text-xs">{r.based_on ?? ''}</TableCell>
                <TableCell className="text-slate-300 max-w-xs truncate">{r.notes ?? ''}</TableCell>
                <TableCell><Badge variant="outline" className={STATUS_STYLE[r.status]}>{STATUS_LABEL[r.status]}</Badge></TableCell>
                <TableCell className="text-slate-400">{r.decision_note ?? ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

/** Aegis platform admins: parameter proposals waiting across all customer organisations. */
export function ParameterApprovals() {
  const { user } = useAuth();
  const pending = usePendingParamProposals(!!user?.isPlatformAdmin);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  if (!user?.isPlatformAdmin) return null;
  return (
    <Card className={panel}>
      <CardHeader>
        <CardTitle className="text-white">Aegis platform: model parameter approvals</CardTitle>
        <CardDescription className="text-slate-400">
          Parameter changes proposed by customer organisations. Review the evidence with the customer before deciding.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {(pending.data ?? []).length === 0 ? <EmptyState title="Nothing waiting" body="No organisation has a pending parameter proposal." /> : (
          (pending.data ?? []).map((p) => (
            <div key={p.id} className="rounded-md border border-slate-700 p-3 space-y-2">
              <div className="text-sm text-white">{p.tenant_name} · <span className="font-mono">{p.version}</span>
                <span className="text-slate-400"> replaces {p.based_on ?? 'platform default'}</span></div>
              <div className="text-xs text-slate-400">{p.proposed_by_email} · {new Date(p.created_at).toLocaleString()}</div>
              {p.notes && <p className="text-sm text-slate-300">Reason: {p.notes}</p>}
              {open === p.id ? <ProposalReview id={p.id} cur={p.base_currency} note={note} onNote={setNote} />
                : <Button size="sm" variant="outline" className={outline} onClick={() => { setOpen(p.id); setNote(''); }}>Review</Button>}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function ProposalReview({ id, cur, note, onNote }: { id: string; cur: Cur; note: string; onNote: (v: string) => void }) {
  const set = useParamSet(id);
  const base = useBaseParamSet(set.data ?? null);
  if (!set.data || !base.data) return <p className="text-sm text-slate-400">Loading…</p>;
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">Compared with the set in force for this organisation (<span className="font-mono">{base.data.version}</span>).</p>
      <ChangesTable changes={diffParams(base.data.params, set.data.params)} cur={cur} />
      <ImpactPreview id={id} />
      <DecisionButtons id={id} note={note} onNote={onNote} />
    </div>
  );
}
