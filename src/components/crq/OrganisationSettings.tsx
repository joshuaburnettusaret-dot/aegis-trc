import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { useAuth, hasRole } from '@/components/AuthProvider';
import {
  useCancelCurrencyChange, useCompleteRollout, useCurrencyRequests, useDecideCurrencyChange, useDecidePendingRequest,
  usePendingCurrencyRequests, useRequestCurrencyChange, useSetReportingCurrency,
} from '@/hooks/useRiskModel';
import type { Currency } from '@/engine/scenario';
import { EmptyState } from './SampleDataNotice';

const panel = 'bg-slate-800/50 border-slate-700';
const fail = (e: unknown) => toast.error((e as Error).message);
const STATUS_STYLE: Record<string, string> = {
  pending: 'border-amber-500 text-amber-300', approved: 'border-green-500 text-green-300',
  rejected: 'border-red-500 text-red-300', cancelled: 'border-slate-500 text-slate-300',
};

export function OrganisationSettings() {
  const { currentTenant, user } = useAuth();
  const t = currentTenant!;
  const isAdmin = hasRole(t.role, 'admin');
  const isOwner = t.role === 'owner';
  const onboarding = t.rollout_status === 'onboarding';
  const other: Currency = t.base_currency === 'USD' ? 'EUR' : 'USD';

  const setCurrency = useSetReportingCurrency();
  const completeRollout = useCompleteRollout();
  const requestChange = useRequestCurrencyChange();
  const decide = useDecideCurrencyChange();
  const cancel = useCancelCurrencyChange();
  const requests = useCurrencyRequests();
  const [choice, setChoice] = useState<Currency>(t.base_currency);
  const [reason, setReason] = useState('');
  const [confirmRollout, setConfirmRollout] = useState(false);
  const pending = (requests.data ?? []).find((r) => r.status === 'pending');

  return (
    <Card className={panel}>
      <CardHeader>
        <CardTitle className="text-white">Organisation: reporting currency</CardTitle>
        <CardDescription className="text-slate-400">
          All risk results for {t.name} are reported in one currency. It is chosen at onboarding and can be changed freely
          until rollout is complete. After that, a change needs approval from another owner or from the Aegis team.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-wrap gap-6 text-sm">
          <div><span className="text-slate-400">Reporting currency</span>
            <div className="text-2xl font-semibold text-white">{t.base_currency}</div></div>
          <div><span className="text-slate-400">Status</span>
            <div className="mt-1">
              <Badge variant="outline" className={onboarding ? 'border-amber-500 text-amber-300' : 'border-green-500 text-green-300'}>
                {onboarding ? 'Onboarding (rollout in progress)' : 'Active (rollout complete)'}
              </Badge>
            </div></div>
        </div>

        {onboarding ? (
          isAdmin ? (
            <div className="space-y-4">
              <div className="flex items-end gap-3">
                <div className="space-y-1">
                  <Label className="text-slate-300">Change reporting currency</Label>
                  <Select value={choice} onValueChange={(v) => setChoice(v as Currency)}>
                    <SelectTrigger className="w-32 bg-slate-800 border-slate-600 text-white"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="USD">USD</SelectItem><SelectItem value="EUR">EUR</SelectItem></SelectContent>
                  </Select>
                </div>
                <Button className="bg-blue-600 hover:bg-blue-700" disabled={choice === t.base_currency || setCurrency.isLoading}
                  onClick={() => setCurrency.mutateAsync(choice).then(() => toast.success(`Reporting currency set to ${choice}`)).catch(fail)}>
                  Save
                </Button>
              </div>
              {isOwner && (
                <div className="rounded-md border border-slate-700 p-3 space-y-2">
                  <p className="text-sm text-slate-300">
                    When rollout is complete, the currency is locked and later changes need approval. This cannot be undone from the app.
                  </p>
                  {confirmRollout ? (
                    <div className="flex gap-2">
                      <Button variant="destructive" disabled={completeRollout.isLoading}
                        onClick={() => completeRollout.mutateAsync().then(() => toast.success('Rollout complete')).catch(fail)}>
                        Confirm: lock {t.base_currency} and complete rollout
                      </Button>
                      <Button variant="outline" className="border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white" onClick={() => setConfirmRollout(false)}>Cancel</Button>
                    </div>
                  ) : (
                    <Button variant="outline" className="border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white" onClick={() => setConfirmRollout(true)}>
                      Complete rollout…
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : <p className="text-sm text-slate-400">An admin or owner can set the currency during onboarding.</p>
        ) : pending ? (
          <div className="rounded-md border border-amber-600/50 bg-amber-950/20 p-3 space-y-2">
            <p className="text-sm text-amber-200">
              Pending request: change {pending.from_currency} → {pending.to_currency}, requested{' '}
              {pending.requested_by === user?.id ? 'by you' : 'by another member'} on {new Date(pending.requested_at).toLocaleDateString()}.
            </p>
            <p className="text-sm text-slate-300">Reason: {pending.reason}</p>
            <div className="flex gap-2">
              {pending.requested_by === user?.id ? (
                <>
                  <span className="text-xs text-slate-400 self-center">Waiting for another owner or the Aegis team to approve.</span>
                  <Button size="sm" variant="outline" className="border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white" disabled={cancel.isLoading}
                    onClick={() => cancel.mutateAsync(pending.id).then(() => toast.success('Request cancelled')).catch(fail)}>Cancel request</Button>
                </>
              ) : isOwner ? (
                <>
                  <Button size="sm" className="bg-green-700 hover:bg-green-800" disabled={decide.isLoading}
                    onClick={() => decide.mutateAsync({ id: pending.id, approve: true }).then(() => toast.success('Approved')).catch(fail)}>Approve</Button>
                  <Button size="sm" variant="outline" className="border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white" disabled={decide.isLoading}
                    onClick={() => decide.mutateAsync({ id: pending.id, approve: false }).then(() => toast.success('Rejected')).catch(fail)}>Reject</Button>
                </>
              ) : <span className="text-xs text-slate-400">Waiting for an owner or the Aegis team to decide.</span>}
            </div>
          </div>
        ) : isAdmin ? (
          <div className="space-y-2 max-w-xl">
            <Label className="text-slate-300">Request a change to {other}</Label>
            <Textarea className="bg-slate-800 border-slate-600 text-white" value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="Why the change is needed (at least 10 characters). Past runs keep the currency they were run in." />
            <Button className="bg-blue-600 hover:bg-blue-700" disabled={reason.trim().length < 10 || requestChange.isLoading}
              onClick={() => requestChange.mutateAsync({ currency: other, reason: reason.trim() })
                .then(() => { setReason(''); toast.success('Request submitted for approval'); }).catch(fail)}>
              Submit for approval
            </Button>
          </div>
        ) : <p className="text-sm text-slate-400">Only admins and owners can request a currency change.</p>}

        <div>
          <h4 className="text-sm font-medium text-slate-300 mb-2">Change history</h4>
          {(requests.data ?? []).length === 0 ? <p className="text-sm text-slate-500">No change requests yet.</p> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="text-slate-300">Requested</TableHead><TableHead className="text-slate-300">Change</TableHead>
                <TableHead className="text-slate-300">Reason</TableHead><TableHead className="text-slate-300">Status</TableHead>
                <TableHead className="text-slate-300">Note</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {(requests.data ?? []).map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-slate-300">{new Date(r.requested_at).toLocaleDateString()}</TableCell>
                    <TableCell className="text-white">{r.from_currency} → {r.to_currency}</TableCell>
                    <TableCell className="text-slate-300 max-w-xs truncate">{r.reason}</TableCell>
                    <TableCell><Badge variant="outline" className={STATUS_STYLE[r.status]}>{r.status}</Badge></TableCell>
                    <TableCell className="text-slate-400">{r.decision_note ?? ''}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** Aegis platform admins: currency change requests waiting across all customer organisations. */
export function CurrencyApprovals() {
  const { user } = useAuth();
  const pending = usePendingCurrencyRequests(!!user?.isPlatformAdmin);
  const decide = useDecidePendingRequest();
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (!user?.isPlatformAdmin) return null;

  return (
    <Card className={panel}>
      <CardHeader>
        <CardTitle className="text-white">Aegis platform: currency change approvals</CardTitle>
        <CardDescription className="text-slate-400">
          Requests from customer organisations after rollout. Agree the change with the customer, then approve or reject.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {(pending.data ?? []).length === 0 ? <EmptyState title="Nothing waiting" body="No organisation has a pending currency change." /> : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="text-slate-300">Organisation</TableHead><TableHead className="text-slate-300">Change</TableHead>
              <TableHead className="text-slate-300">Requested by</TableHead><TableHead className="text-slate-300">Reason</TableHead>
              <TableHead className="text-slate-300">Decision</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {(pending.data ?? []).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-white">{r.tenant_name}</TableCell>
                  <TableCell className="text-white">{r.from_currency} → {r.to_currency}</TableCell>
                  <TableCell className="text-slate-300">{r.requested_by_email}<div className="text-xs text-slate-500">{new Date(r.requested_at).toLocaleString()}</div></TableCell>
                  <TableCell className="text-slate-300 max-w-xs">{r.reason}</TableCell>
                  <TableCell className="space-y-2 min-w-56">
                    <Textarea rows={2} className="bg-slate-800 border-slate-600 text-white text-xs" placeholder="Note (optional)"
                      value={notes[r.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} />
                    <div className="flex gap-2">
                      <Button size="sm" className="bg-green-700 hover:bg-green-800" disabled={decide.isLoading}
                        onClick={() => decide.mutateAsync({ id: r.id, approve: true, note: notes[r.id] }).then(() => toast.success('Approved')).catch(fail)}>Approve</Button>
                      <Button size="sm" variant="outline" className="border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white" disabled={decide.isLoading}
                        onClick={() => decide.mutateAsync({ id: r.id, approve: false, note: notes[r.id] }).then(() => toast.success('Rejected')).catch(fail)}>Reject</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
