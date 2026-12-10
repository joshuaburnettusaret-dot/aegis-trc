import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { useAuth, hasRole, TenantRole } from '@/components/AuthProvider';
import { useInviteMember, useRemoveMember, useRoster, useUpdateMemberRole } from '@/hooks/useCrqData';
import { Badge } from '@/components/ui/badge';
import { Copy } from 'lucide-react';

const ROLES: TenantRole[] = ['owner', 'admin', 'analyst', 'viewer'];

export function MembersPanel() {
  const { currentTenant, user } = useAuth();
  const isAdmin = hasRole(currentTenant?.role, 'admin');
  const isOwner = currentTenant?.role === 'owner';
  const roster = useRoster();
  const add = useInviteMember();
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const update = useUpdateMemberRole();
  const remove = useRemoveMember();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TenantRole>('viewer');
  const grantable = ROLES.filter((r) => r !== 'owner' || isOwner);

  const onAdd = async () => {
    if (!email.trim()) return;
    const address = email.trim().toLowerCase();
    try {
      const r = await add.mutateAsync({ email: address, role });
      if (r.outcome === 'emailed') toast.success(`Invitation emailed to ${address}`);
      else if (r.outcome === 'link' && r.link) { setLink({ email: address, url: r.link }); toast.success('Invitation created'); }
      else toast.success(`${address} already had an account and was added`);
      setEmail('');
    } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader>
        <CardTitle className="text-white">Members of {currentTenant?.name}</CardTitle>
        <CardDescription className="text-slate-400">
          Invite people by email. Roles are enforced by the database: viewers read, analysts edit data, admins manage members and delete, owners grant ownership.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-xs bg-slate-700/50 border-slate-600 text-white" placeholder="name@organisation.org"
              type="email" aria-label="Email address to invite"
              value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void onAdd()} />
            <Select value={role} onValueChange={(v) => setRole(v as TenantRole)}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>{grantable.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
            </Select>
            <Button onClick={onAdd} disabled={add.isLoading}>{add.isLoading ? 'Inviting…' : 'Invite'}</Button>
          </div>
        )}
        {link && (
          <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-sm space-y-2">
            <p className="text-amber-200">
              No mail server is set up, so send {link.email} this invitation link yourself (it works once and expires in 24 hours).
              Anyone with the link can set the password, so send it only to that person.
            </p>
            <div className="flex gap-2">
              <Input readOnly value={link.url} className="bg-slate-900 border-slate-600 text-slate-100 text-xs" aria-label="Invitation link" />
              <Button variant="outline" size="sm" onClick={() => { void navigator.clipboard?.writeText(link.url); toast.success('Link copied'); }}>
                <Copy className="h-4 w-4 mr-1" />Copy
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setLink(null)}>Done</Button>
            </div>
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
                    <TableCell className="text-white">
                      {m.email}{self && ' (you)'}
                      <span className="ml-2 inline-flex gap-1 align-middle">
                        {m.invite_pending && <Badge variant="outline" className="border-amber-500 text-amber-300">invited</Badge>}
                        {m.is_sso && <Badge variant="outline" className="border-sky-500 text-sky-300">SSO</Badge>}
                        {m.mfa_enabled && <Badge variant="outline" className="border-emerald-500 text-emerald-300">2FA</Badge>}
                      </span>
                    </TableCell>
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
