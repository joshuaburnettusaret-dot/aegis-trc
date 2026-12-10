import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2, Shield, ArrowLeft } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getSupabase } from '@/lib/supabase';
import { useAuth } from '@/components/AuthProvider';
import { formatMoney } from '@/hooks/useCrqData';
import { PlatformSso } from '@/components/auth/SsoPanel';

interface OrgRow {
  tenant_id: string; name: string; is_demo: boolean; rollout_status: string; base_currency: 'USD' | 'EUR'; created_at: string;
  members: number; assets: number; open_findings: number; last_risk_at: string | null; last_risk_mean: number | null;
  last_risk_currency: 'USD' | 'EUR' | null; connectors: number; connectors_failing: number; last_sync_at: string | null;
  require_mfa: boolean; sso_connections: number;
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : 'never');

/** Aegis platform console: customer organisations at a glance (counts only) and customer SSO set-up. */
export function AdminDashboard() {
  const [tab, setTab] = useState('orgs');
  const navigate = useNavigate();
  const { tenants } = useAuth();
  const orgs = useQuery(['platform-overview'], async () => {
    const { data, error } = await getSupabase().rpc('platform_overview');
    if (error) throw new Error(error.message);
    return (data ?? []) as OrgRow[];
  });
  const rows = orgs.data ?? [];
  const customers = rows.filter((r) => !r.is_demo);
  const failing = rows.reduce((s, r) => s + r.connectors_failing, 0);

  return (
    <div className="min-h-screen bg-slate-900 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-white">Platform console</h1>
            <p className="text-slate-400">Aegis staff only. Shows counts per organisation, never customer findings or assets.</p>
          </div>
          {tenants.length > 0 && (
            <Button variant="outline" className="border-slate-600 text-slate-200 bg-transparent" onClick={() => navigate('/')}>
              <ArrowLeft className="h-4 w-4 mr-2" />Back to dashboard
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Stat title="Customer organisations" value={orgs.isLoading ? '…' : String(customers.length)} note={`${rows.length - customers.length} demo`} />
          <Stat title="Without a risk run" value={orgs.isLoading ? '…' : String(customers.filter((r) => !r.last_risk_at).length)} note="No telemetry or findings yet" />
          <Stat title="Connectors failing" value={orgs.isLoading ? '…' : String(failing)} note="Last sync ended in an error" />
        </div>

        <Tabs value={tab} onValueChange={setTab} className="space-y-6">
          <TabsList className="bg-slate-800 border-slate-700">
            <TabsTrigger value="orgs" className="data-[state=active]:bg-slate-700 text-slate-300"><Building2 className="h-4 w-4 mr-2" />Organisations</TabsTrigger>
            <TabsTrigger value="security" className="data-[state=active]:bg-slate-700 text-slate-300"><Shield className="h-4 w-4 mr-2" />Security</TabsTrigger>
          </TabsList>

          <TabsContent value="orgs">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardContent className="pt-6">
                {orgs.error ? <p className="text-red-300">{(orgs.error as Error).message}</p> : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-slate-300">Organisation</TableHead>
                        <TableHead className="text-slate-300 text-right">Members</TableHead>
                        <TableHead className="text-slate-300 text-right">Assets</TableHead>
                        <TableHead className="text-slate-300 text-right">Open findings</TableHead>
                        <TableHead className="text-slate-300">Latest risk run</TableHead>
                        <TableHead className="text-slate-300">Connectors</TableHead>
                        <TableHead className="text-slate-300">Sign-in</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((r) => (
                        <TableRow key={r.tenant_id}>
                          <TableCell className="text-white">
                            {r.name}
                            {r.is_demo && <Badge variant="outline" className="ml-2 border-amber-500 text-amber-300">demo</Badge>}
                            {r.rollout_status === 'onboarding' && <Badge variant="outline" className="ml-2 border-slate-500 text-slate-300">onboarding</Badge>}
                          </TableCell>
                          <TableCell className="text-slate-200 text-right tabular-nums">{r.members}</TableCell>
                          <TableCell className="text-slate-200 text-right tabular-nums">{r.assets.toLocaleString()}</TableCell>
                          <TableCell className="text-slate-200 text-right tabular-nums">{r.open_findings.toLocaleString()}</TableCell>
                          <TableCell className="text-slate-200">
                            {r.last_risk_at ? `${formatMoney(Number(r.last_risk_mean), r.last_risk_currency ?? r.base_currency)} · ${new Date(r.last_risk_at).toLocaleDateString()}` : 'none'}
                          </TableCell>
                          <TableCell className="text-slate-200">
                            {r.connectors === 0 ? 'none' : `${r.connectors} · last sync ${when(r.last_sync_at)}`}
                            {r.connectors_failing > 0 && <Badge variant="outline" className="ml-2 border-red-500 text-red-300">{r.connectors_failing} failing</Badge>}
                          </TableCell>
                          <TableCell className="text-slate-200">
                            {r.require_mfa ? '2FA required' : 'password'}{r.sso_connections > 0 ? ' · SSO' : ''}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="security">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Customer single sign-on</CardTitle>
                <CardDescription className="text-slate-400">
                  Connect a customer's SAML identity provider (Entra ID, Okta) after confirming they own the email domains.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <PlatformSso />
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function Stat({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-slate-400">{title}</CardTitle></CardHeader>
      <CardContent>
        <div className="text-2xl font-bold text-white">{value}</div>
        <p className="text-xs text-slate-400">{note}</p>
      </CardContent>
    </Card>
  );
}
