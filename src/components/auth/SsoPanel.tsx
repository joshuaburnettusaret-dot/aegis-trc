import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Building2, Copy, Trash2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getSupabase, IS_PREVIEW } from '@/lib/supabase';
import { apiDelete, apiGet, apiPost } from '@/lib/api';
import { useAuth, hasRole, TenantRole } from '@/components/AuthProvider';

interface SsoConnection { id: string; label: string; domains: string[]; default_role: TenantRole; created_at: string }
interface SsoConfig { enabled: boolean; entity_id: string; metadata_url: string; acs_url: string }

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[11rem_1fr_auto] sm:items-center text-sm">
      <span className="text-slate-400">{label}</span>
      <code className="break-all rounded bg-slate-900 px-2 py-1 text-slate-100">{value}</code>
      <Button variant="ghost" size="sm" aria-label={`Copy ${label}`}
        onClick={() => { void navigator.clipboard?.writeText(value); toast.success('Copied'); }}>
        <Copy className="h-4 w-4" />
      </Button>
    </div>
  );
}

/** Access tab: SAML single sign-on for the organisation. Set up by Aegis platform admins. */
export function SsoPanel({ tenant }: { tenant?: { tenant_id: string; name: string } } = {}) {
  const { currentTenant: memberTenant, user } = useAuth();
  // Platform admins set up SSO from the admin console for any organisation.
  const currentTenant = tenant ?? memberTenant;
  const qc = useQueryClient();
  const tenantId = currentTenant?.tenant_id;
  const isPlatformAdmin = !!user?.isPlatformAdmin;
  const canSee = isPlatformAdmin || hasRole(memberTenant?.role, 'admin');

  const config = useQuery(['sso-config'], () => apiGet<SsoConfig>('/v1/sso/config'), { enabled: canSee && !IS_PREVIEW });
  const connections = useQuery(['sso-connections', tenantId], async () => {
    const { data, error } = await getSupabase().from('sso_connections')
      .select('id,label,domains,default_role,created_at').eq('tenant_id', tenantId).order('created_at');
    if (error) throw new Error(error.message);
    return (data ?? []) as SsoConnection[];
  }, { enabled: canSee && !!tenantId });

  const [form, setForm] = useState({ label: '', domains: '', metadata: '', default_role: 'viewer' as TenantRole });
  const add = useMutation(async () => {
    const metadata = form.metadata.trim();
    const isUrl = /^https:\/\//i.test(metadata);
    return apiPost('/v1/sso-connections', {
      tenant_id: tenantId,
      label: form.label.trim(),
      domains: form.domains.split(/[\s,]+/).map((d) => d.trim().toLowerCase()).filter(Boolean),
      default_role: form.default_role,
      ...(isUrl ? { metadata_url: metadata } : { metadata_xml: metadata }),
    });
  }, {
    onSuccess: () => {
      toast.success('Identity provider added. People with these email domains can now use single sign-on.');
      setForm({ label: '', domains: '', metadata: '', default_role: 'viewer' });
      void qc.invalidateQueries(['sso-connections', tenantId]);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation((id: string) => apiDelete(`/v1/sso-connections/${id}`), {
    onSuccess: () => { toast.success('Single sign-on removed'); void qc.invalidateQueries(['sso-connections', tenantId]); },
    onError: (e) => toast.error((e as Error).message),
  });

  if (!canSee || !currentTenant) return null;
  const list = connections.data ?? [];

  return (
    <Card className="bg-slate-800/50 border-slate-700 text-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Building2 className="h-5 w-5 text-blue-400" />Single sign-on (SSO)</CardTitle>
        <CardDescription className="text-slate-400">
          People sign in with their organisation account (Microsoft Entra ID, Okta or another SAML 2.0 identity provider).
          New SSO users join {currentTenant.name} with the default role; an admin can change it.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {connections.isLoading ? <p className="text-slate-400 text-sm">Loading…</p> : list.length === 0 ? (
          <p className="text-sm text-slate-300">
            Single sign-on is not set up for this organisation.
            {!isPlatformAdmin && ' To set it up, send the details below to your identity-provider administrator and ask Aegis support to connect it.'}
          </p>
        ) : (
          <ul className="space-y-2">
            {list.map((c) => (
              <li key={c.id} className="flex items-center justify-between rounded border border-slate-700 px-3 py-2 text-sm">
                <span>
                  <span className="font-medium">{c.label}</span>
                  <span className="text-slate-400"> · {c.domains.join(', ')} · new users join as {c.default_role}</span>
                </span>
                {isPlatformAdmin && (
                  <Button size="sm" variant="ghost" aria-label={`Remove ${c.label}`} disabled={remove.isLoading}
                    onClick={() => remove.mutate(c.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {config.data && (
          <div className="space-y-2 border-t border-slate-700 pt-4">
            <p className="text-sm text-slate-300">Details for your identity provider (create a SAML application with these):</p>
            <CopyRow label="Identifier (Entity ID)" value={config.data.entity_id} />
            <CopyRow label="Reply URL (ACS)" value={config.data.acs_url} />
            <CopyRow label="Metadata file" value={config.data.metadata_url} />
            <p className="text-xs text-slate-400">Send the email address as a claim (Entra ID and Okta do by default).</p>
            {!config.data.enabled && <p className="text-xs text-amber-300">SSO is switched off on this installation (SAML_ENABLED).</p>}
          </div>
        )}

        {isPlatformAdmin && config.data?.enabled && (
          <form className="space-y-3 border-t border-slate-700 pt-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <p className="text-sm text-slate-300">
              Platform admin: add the customer's identity provider. Check first that the customer owns these email domains;
              anyone their identity provider vouches for at these domains gets access.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="sso-label">Name</Label>
                <Input id="sso-label" placeholder="Contoso Entra ID" value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sso-domains">Email domains</Label>
                <Input id="sso-domains" placeholder="contoso.com, contoso.eu" value={form.domains}
                  onChange={(e) => setForm({ ...form, domains: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sso-metadata">Identity provider metadata: the HTTPS metadata URL, or paste the XML</Label>
              <Textarea id="sso-metadata" rows={3} placeholder="https://login.microsoftonline.com/<tenant>/federationmetadata/2007-06/federationmetadata.xml?appid=…"
                value={form.metadata} onChange={(e) => setForm({ ...form, metadata: e.target.value })} />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label>Role for new SSO users</Label>
                <Select value={form.default_role} onValueChange={(v) => setForm({ ...form, default_role: v as TenantRole })}>
                  <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>{(['viewer', 'analyst', 'admin'] as TenantRole[]).map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Button type="submit" disabled={add.isLoading || !form.label.trim() || !form.domains.trim() || !form.metadata.trim()}>
                {add.isLoading ? 'Adding…' : 'Add identity provider'}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

/** Admin console: pick a customer organisation and manage its SSO. */
export function PlatformSso() {
  const tenants = useQuery(['platform-tenants'], async () => {
    const { data, error } = await getSupabase().rpc('platform_tenants');
    if (error) throw new Error(error.message);
    return (data ?? []) as Array<{ tenant_id: string; name: string; is_demo: boolean }>;
  });
  const [id, setId] = useState<string>('');
  const selected = tenants.data?.find((t) => t.tenant_id === id);
  return (
    <div className="space-y-4">
      <div className="max-w-sm space-y-1">
        <Label className="text-slate-300">Customer organisation</Label>
        <Select value={id} onValueChange={setId}>
          <SelectTrigger><SelectValue placeholder={tenants.isLoading ? 'Loading…' : 'Choose an organisation'} /></SelectTrigger>
          <SelectContent>
            {(tenants.data ?? []).map((t) => <SelectItem key={t.tenant_id} value={t.tenant_id}>{t.name}{t.is_demo ? ' (demo)' : ''}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {selected && <SsoPanel key={selected.tenant_id} tenant={selected} />}
    </div>
  );
}
