import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth, hasRole } from '@/components/AuthProvider';
import { useAuditEvents, useRoster } from '@/hooks/useCrqData';
import { EmptyState } from './SampleDataNotice';

export function AuditLogView() {
  const { currentTenant } = useAuth();
  const allowed = hasRole(currentTenant?.role, 'admin');
  const audit = useAuditEvents();
  const roster = useRoster();
  const who = new Map((roster.data ?? []).map((m) => [m.user_id, m.email]));

  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white">Audit trail</CardTitle>
        <CardDescription className="text-slate-400">
          Every change to entities, assets, scenarios, simulation runs and membership, written by the database. Read-only.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!allowed ? <EmptyState title="Admins only" body="Ask a tenant admin for access to the audit trail." />
          : audit.isLoading ? <p className="text-slate-400">Loading…</p>
          : (audit.data ?? []).length === 0 ? <EmptyState title="No audit events yet" />
          : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-slate-300">When</TableHead>
                  <TableHead className="text-slate-300">Who</TableHead>
                  <TableHead className="text-slate-300">Action</TableHead>
                  <TableHead className="text-slate-300">Object</TableHead>
                  <TableHead className="text-slate-300">Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(audit.data ?? []).map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="text-slate-300 whitespace-nowrap">{new Date(a.created_at).toLocaleString()}</TableCell>
                    <TableCell className="text-slate-200">{a.actor_id ? who.get(a.actor_id) ?? a.actor_id.slice(0, 8) : 'system'}</TableCell>
                    <TableCell className="text-white">{a.action}</TableCell>
                    <TableCell className="text-slate-300">{a.target_type}</TableCell>
                    <TableCell className="text-slate-400 text-xs">{String(a.details?.name ?? a.details?.role ?? '')}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </CardContent>
    </Card>
  );
}
