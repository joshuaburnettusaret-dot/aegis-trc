import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { useAuth, hasRole, TenantRole } from '@/components/AuthProvider';
import { useAddMember, useRemoveMember, useRoster, useUpdateMemberRole } from '@/hooks/useCrqData';

const ROLES: TenantRole[] = ['owner', 'admin', 'analyst', 'viewer'];

export function MembersPanel() {
  const { currentTenant, user } = useAuth();
  const isAdmin = hasRole(currentTenant?.role, 'admin');
  const isOwner = currentTenant?.role === 'owner';
  const roster = useRoster();
  const add = useAddMember();
  const update = useUpdateMemberRole();
  const remove = useRemoveMember();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TenantRole>('viewer');
  const grantable = ROLES.filter((r) => r !== 'owner' || isOwner);

  const onAdd = async () => {
    if (!email.trim()) return;
    try {
      await add.mutateAsync({ email: email.trim(), role });
      toast.success('Member added');
      setEmail('');
    } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white">Members of {currentTenant?.name}</CardTitle>
        <CardDescription className="text-slate-400">
          Roles are enforced by the database: viewers read, analysts edit data, admins manage members and delete, owners grant ownership.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-xs bg-slate-700/50 border-slate-600 text-white" placeholder="existing user's email"
              value={email} onChange={(e) => setEmail(e.target.value)} />
            <Select value={role} onValueChange={(v) => setRole(v as TenantRole)}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>{grantable.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
            </Select>
            <Button onClick={onAdd} disabled={add.isLoading}>Add member</Button>
          </div>
        )}
        {roster.isLoading ? <p className="text-slate-400">Loading…</p> : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-slate-300">Email</TableHead>
                <TableHead className="text-slate-300">Role</TableHead>
                <TableHead className="text-slate-300">Member since</TableHead>
                <TableHead className="text-slate-300">Last sign-in</TableHead>
                {isAdmin && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(roster.data ?? []).map((m) => {
                const self = m.user_id === user?.id;
                const editable = isAdmin && !self && (m.role !== 'owner' || isOwner);
                return (
                  <TableRow key={m.user_id}>
                    <TableCell className="text-white">{m.email}{self && ' (you)'}</TableCell>
                    <TableCell>
                      {editable ? (
                        <Select value={m.role} onValueChange={(v) => update.mutate({ userId: m.user_id, role: v as TenantRole },
                          { onError: (e) => toast.error((e as Error).message) })}>
                          <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                          <SelectContent>{grantable.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                        </Select>
                      ) : <span className="text-slate-200">{m.role}</span>}
                    </TableCell>
                    <TableCell className="text-slate-300">{new Date(m.created_at).toLocaleDateString()}</TableCell>
                    <TableCell className="text-slate-300">{m.last_sign_in_at ? new Date(m.last_sign_in_at).toLocaleString() : 'never'}</TableCell>
                    {isAdmin && (
                      <TableCell>
                        {editable && (
                          <Button variant="outline" size="sm" onClick={() => remove.mutate(m.user_id,
                            { onError: (e) => toast.error((e as Error).message) })}>Remove</Button>
                        )}
                      </TableCell>
                    )}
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
