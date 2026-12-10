import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Database, Download, Trash2, UserX } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getSupabase } from '@/lib/supabase';
import { apiDownload, apiPost, ApiError } from '@/lib/api';
import { useAuth, hasRole } from '@/components/AuthProvider';

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const DEFAULT_DAYS = 730;
const OUTLINE = 'border-slate-600 bg-transparent text-slate-200 hover:bg-slate-700 hover:text-white';
const MIN_DAYS = 90;
const MAX_DAYS = 3650;

/** Shown on every tab while the organisation is scheduled for deletion. */
export function DeletionBanner() {
  const { currentTenant } = useAuth();
  if (!currentTenant?.deletion_due_at) return null;
  return (
    <div role="alert" className="mb-4 flex items-start gap-2 rounded border border-red-500/50 bg-red-950/40 px-4 py-3 text-sm text-red-100">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden />
      <span>
        {currentTenant.name} and all its data will be permanently deleted on {fmtDate(currentTenant.deletion_due_at)}.
        {' '}An owner can cancel this under Configuration, Data &amp; privacy.
      </span>
    </div>
  );
}

function DaysInput({ id, label, value, onChange, disabled }: {
  id: string; label: string; value: number; onChange: (v: number) => void; disabled: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-slate-300">{label}</Label>
      <Input id={id} type="number" min={MIN_DAYS} max={MAX_DAYS} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))} className="bg-slate-900 border-slate-600 w-32" />
    </div>
  );
}

/** Configuration tab: export, retention, organisation deletion and the user's own account deletion. */
export function DataPrivacy() {
  const { user, currentTenant, refreshTenants, signOut } = useAuth();
  const isOwner = hasRole(currentTenant?.role, 'owner');
  const isAdmin = hasRole(currentTenant?.role, 'admin');
  const [events, setEvents] = useState(DEFAULT_DAYS);
  const [findings, setFindings] = useState(DEFAULT_DAYS);
  const [runs, setRuns] = useState(DEFAULT_DAYS);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmName, setConfirmName] = useState('');
  const [confirmAccount, setConfirmAccount] = useState('');

  useEffect(() => {
    setEvents(currentTenant?.retention_events_days ?? DEFAULT_DAYS);
    setFindings(currentTenant?.retention_findings_days ?? DEFAULT_DAYS);
    setRuns(currentTenant?.retention_runs_days ?? DEFAULT_DAYS);
    setConfirmName('');
  }, [currentTenant]);

  if (!currentTenant || !user) return null;
  const tenantId = currentTenant.tenant_id;
  const due = currentTenant.deletion_due_at;

  const exportData = async () => {
    setBusy('export');
    try {
      const done = await apiDownload(`/v1/tenants/${tenantId}/export`, 'aegis-trc-export.json');
      if (done) toast.success('Export downloaded');
      else toast.info('Exports are not available in the offline preview');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const saveRetention = async () => {
    const values = [events, findings, runs];
    if (values.some((v) => !Number.isInteger(v) || v < MIN_DAYS || v > MAX_DAYS)) {
      return toast.error(`Enter whole days between ${MIN_DAYS} and ${MAX_DAYS}`);
    }
    setBusy('retention');
    const { error } = await getSupabase().rpc('set_retention', {
      p_tenant: tenantId, p_events: events, p_findings: findings, p_runs: runs,
    });
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success('Retention saved');
    await refreshTenants();
  };

  const requestDeletion = async () => {
    setBusy('delete');
    const { data, error } = await getSupabase().rpc('request_tenant_deletion', { p_tenant: tenantId, p_confirm_name: confirmName });
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success(`Deletion scheduled for ${fmtDate(String(data))}`);
    setConfirmName('');
    await refreshTenants();
  };

  const cancelDeletion = async () => {
    setBusy('cancel');
    const { error } = await getSupabase().rpc('cancel_tenant_deletion', { p_tenant: tenantId });
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success('Deletion cancelled');
    await refreshTenants();
  };

  const deleteAccount = async () => {
    setBusy('account');
    try {
      await apiPost('/v1/me/delete', { confirm: confirmAccount });
      toast.success('Your account has been deleted');
      await signOut();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Account deletion failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="bg-slate-800/50 border-slate-700 text-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Database className="h-5 w-5 text-blue-400" />Data &amp; privacy</CardTitle>
        <CardDescription className="text-slate-400">
          Export, retention and deletion of {currentTenant.name}'s data, and deletion of your own account.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        <section className="space-y-2" aria-labelledby="dp-export">
          <h3 id="dp-export" className="font-medium">Export</h3>
          <p className="text-sm text-slate-400">
            One JSON file with the organisation's assets, findings, events, runs, cost records, connectors (without
            credentials), members and audit log. Owners only; each export is recorded in the audit log.
          </p>
          <Button variant="outline" className={OUTLINE} onClick={() => void exportData()} disabled={!isOwner || busy !== null}>
            <Download className="h-4 w-4 mr-2" />{busy === 'export' ? 'Preparing…' : 'Download export'}
          </Button>
        </section>

        <section className="space-y-3" aria-labelledby="dp-retention">
          <h3 id="dp-retention" className="font-medium">Retention</h3>
          <p className="text-sm text-slate-400">
            Older records are deleted each night. Resolved findings count from when they were resolved; the latest risk
            run is always kept. Audit records are kept while the organisation exists. Backups still hold deleted data until
            they expire, as set by whoever runs the server.
          </p>
          <div className="flex flex-wrap gap-4">
            <DaysInput id="ret-events" label="Telemetry events (days)" value={events} onChange={setEvents} disabled={!isAdmin} />
            <DaysInput id="ret-findings" label="Resolved findings (days)" value={findings} onChange={setFindings} disabled={!isAdmin} />
            <DaysInput id="ret-runs" label="Run history (days)" value={runs} onChange={setRuns} disabled={!isAdmin} />
          </div>
          {isAdmin && (
            <Button variant="outline" className={OUTLINE} onClick={() => void saveRetention()} disabled={busy !== null}>
              {busy === 'retention' ? 'Saving…' : 'Save retention'}
            </Button>
          )}
          {!isAdmin && <p className="text-xs text-slate-500">Admins and owners can change retention.</p>}
        </section>

        <section className="space-y-3" aria-labelledby="dp-delete-org">
          <h3 id="dp-delete-org" className="font-medium text-red-300">Delete organisation</h3>
          {due ? (
            <>
              <p className="text-sm text-slate-300">
                Scheduled for permanent deletion on {fmtDate(due)}. Until then any owner can cancel.
              </p>
              {isOwner && (
                <Button variant="outline" className={OUTLINE} onClick={() => void cancelDeletion()} disabled={busy !== null}>
                  {busy === 'cancel' ? 'Cancelling…' : 'Cancel deletion'}
                </Button>
              )}
            </>
          ) : isOwner ? (
            <>
              <p className="text-sm text-slate-400">
                Deletes every record of {currentTenant.name}, including the audit log, 14 days after you confirm. Download
                an export first if you need one. Type the organisation's name to confirm.
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="confirm-org" className="text-slate-300">Organisation name</Label>
                  <Input id="confirm-org" value={confirmName} onChange={(e) => setConfirmName(e.target.value)}
                    placeholder={currentTenant.name} className="bg-slate-900 border-slate-600 w-64" autoComplete="off" />
                </div>
                <Button variant="destructive" onClick={() => void requestDeletion()}
                  disabled={busy !== null || confirmName !== currentTenant.name}>
                  <Trash2 className="h-4 w-4 mr-2" />{busy === 'delete' ? 'Scheduling…' : 'Delete organisation'}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-400">Only owners can delete the organisation.</p>
          )}
        </section>

        <section className="space-y-3" aria-labelledby="dp-delete-me">
          <h3 id="dp-delete-me" className="font-medium text-red-300">Delete my account</h3>
          <p className="text-sm text-slate-400">
            Removes you from every organisation and deletes your sign-in for {user.email}. Audit records keep your user id
            but no longer show your email. If you are the only owner of an organisation, make someone else an owner or
            delete the organisation first. Type DELETE to confirm.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="confirm-account" className="text-slate-300">Confirmation</Label>
              <Input id="confirm-account" value={confirmAccount} onChange={(e) => setConfirmAccount(e.target.value)}
                placeholder="DELETE" className="bg-slate-900 border-slate-600 w-40" autoComplete="off" />
            </div>
            <Button variant="destructive" onClick={() => void deleteAccount()} disabled={busy !== null || confirmAccount !== 'DELETE'}>
              <UserX className="h-4 w-4 mr-2" />{busy === 'account' ? 'Deleting…' : 'Delete my account'}
            </Button>
          </div>
        </section>
      </CardContent>
    </Card>
  );
}
