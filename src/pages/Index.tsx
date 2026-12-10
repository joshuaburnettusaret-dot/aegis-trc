import { lazy, Suspense, useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Activity, Database, LogOut, Puzzle, FileText } from 'lucide-react';
import { TrendChart } from '@/components/TrendChart';
import { CostOverviewCard } from '@/components/CostOverviewCard';
import { LicenseDisplay } from '@/components/LicenseDisplay';
import { useAuth } from '@/components/AuthProvider';
import { AssetInventory } from '@/components/crq/AssetInventory';
import { EventsView, EventsTable } from '@/components/crq/EventsView';
import { MembersPanel } from '@/components/crq/MembersPanel';
import { AuditLogView } from '@/components/crq/AuditLogView';
import { RiskRegister } from '@/components/crq/RiskRegister';
import { ConnectorsPanel } from '@/components/crq/ConnectorsPanel';
import { useLatestRiskRun } from '@/hooks/useRiskRegister';
import { CostingWorkspace } from '@/components/crq/CostingWorkspace';
import { ScenarioWorkspace } from '@/components/crq/ScenarioWorkspace';
import { OrganisationSettings, CurrencyApprovals } from '@/components/crq/OrganisationSettings';
import { ModelParametersPanel, ParameterApprovals } from '@/components/crq/ModelParameters';
import { OrganisationProfile } from '@/components/crq/OrganisationProfile';
import { SignInSecurity } from '@/components/auth/TwoFactor';
import { SsoPanel } from '@/components/auth/SsoPanel';
import { IncidentLosses } from '@/components/crq/IncidentLosses';
import { TenantSwitcher } from '@/components/crq/TenantSwitcher';
import { SampleDataNotice, EmptyState } from '@/components/crq/SampleDataNotice';
import { useAssets, useEntities, useEvents, useSimulationRuns, formatMoney } from '@/hooks/useCrqData';

// Sample-content screens load on demand, when their tab is opened.
const ReportsView = lazy(() => import('@/components/ReportsView').then((m) => ({ default: m.ReportsView })));
const ConfigurationProfile = lazy(() => import('@/components/ConfigurationProfile').then((m) => ({ default: m.ConfigurationProfile })));
const TechnicalDebtTracker = lazy(() => import('@/components/TechnicalDebtTracker').then((m) => ({ default: m.TechnicalDebtTracker })));
const CRQQuantificationEngine = lazy(() => import('@/components/CRQQuantificationEngine').then((m) => ({ default: m.CRQQuantificationEngine })));
const CRQModelTemplateEngine = lazy(() => import('@/components/CRQModelTemplateEngine').then((m) => ({ default: m.CRQModelTemplateEngine })));
const RiskDataOntologyNormalizer = lazy(() => import('@/components/RiskDataOntologyNormalizer').then((m) => ({ default: m.RiskDataOntologyNormalizer })));
const ThreatAssetCorrelationEngine = lazy(() => import('@/components/ThreatAssetCorrelationEngine').then((m) => ({ default: m.ThreatAssetCorrelationEngine })));
const RiskDataVersionControl = lazy(() => import('@/components/RiskDataVersionControl').then((m) => ({ default: m.RiskDataVersionControl })));
const IntegrationMarketplace = lazy(() => import('@/components/IntegrationMarketplace').then((m) => ({ default: m.IntegrationMarketplace })));

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState('overview');
  const { user, signOut, currentTenant } = useAuth();
  const entities = useEntities();
  const assets = useAssets();
  const events = useEvents();
  const runs = useSimulationRuns(1);
  const risk = useLatestRiskRun();

  const metrics = useMemo(() => {
    const since = Date.now() - 30 * 24 * 3600 * 1000;
    const severe = (events.data ?? []).filter(
      (e) => (e.canonical_tier === 'Critical' || e.canonical_tier === 'High') && new Date(e.occurred_at).getTime() >= since
    ).length;
    return {
      severeEvents30d: severe,
      entities: entities.data?.length ?? 0,
      assets: assets.data?.length ?? 0,
      latestRun: runs.data?.[0] ?? null,
    };
  }, [events.data, entities.data, assets.data, runs.data]);

  const handleSignOut = async () => {
    await signOut();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900">
      {/* Header */}
      <header className="border-b border-slate-700 bg-slate-800/50 backdrop-blur-sm">
        <div className="container mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-2">
                <img src="/assets/icononly_transparent_nobuffer_variant_1.png" alt="Aegis TRC Logo" className="h-8 w-8" />
                <h1 className="text-2xl font-bold text-white">Aegis TRC</h1>
                <LicenseDisplay />
              </div>
              <TenantSwitcher />
            </div>
            <div className="flex items-center space-x-4">
              <span className="text-slate-300">{user?.email}</span>
              <Button variant="outline" size="sm" onClick={handleSignOut} className="border-slate-600 text-blue-800 hover:bg-slate-700">
                <LogOut className="h-4 w-4 mr-2" />
                Sign Out
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="container mx-auto px-6 py-8">
        {/* Key Metrics (live from this tenant's data) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <Kpi title="Critical/High events (30 days)" icon={<AlertTriangle className="h-4 w-4 text-red-400" />}
            value={String(metrics.severeEvents30d)} note="Canonical tier Critical or High" />
          <Kpi title="Entities" icon={<Activity className="h-4 w-4 text-orange-400" />}
            value={String(metrics.entities)} note="Organisations assessed" />
          <Kpi title="Assets" icon={<Database className="h-4 w-4 text-blue-400" />}
            value={metrics.assets.toLocaleString()} note="Classified into asset × control buckets" />
          <Kpi title="Expected annual cyber loss" icon={<Activity className="h-4 w-4 text-yellow-400" />}
            value={risk.data ? formatMoney(Number(risk.data.mean), risk.data.currency) : '—'}
            note={risk.data ? `P90 ${formatMoney(Number(risk.data.p90), risk.data.currency)} · ${risk.data.open_findings} open findings · ${new Date(risk.data.created_at).toLocaleDateString()}` : 'Connect telemetry to calculate'} />
        </div>

        {/* Main Content Tabs */}
        <Suspense fallback={<p className="text-slate-400">Loading…</p>}>
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-12 bg-slate-800/50 border border-slate-700">
            <TabsTrigger value="overview" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Overview
            </TabsTrigger>
            <TabsTrigger value="risk" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Business Risk
            </TabsTrigger>
            <TabsTrigger value="threats" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Events
            </TabsTrigger>
            <TabsTrigger value="assets" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Assets
            </TabsTrigger>
            <TabsTrigger value="crq" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              CRQ Analytics
            </TabsTrigger>
            <TabsTrigger value="costing" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Costing
            </TabsTrigger>
            <TabsTrigger value="debt" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Tech Debt
            </TabsTrigger>
            <TabsTrigger value="reports" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Reports
            </TabsTrigger>
            <TabsTrigger value="integrations" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              <Puzzle className="h-4 w-4 mr-1" />
              Integrations
            </TabsTrigger>
            <TabsTrigger value="access" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Access Control
            </TabsTrigger>
            <TabsTrigger value="audit" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              <FileText className="h-4 w-4 mr-1" />
              Audit Trail
            </TabsTrigger>
            <TabsTrigger value="config" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Configuration
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Recent risk events</CardTitle>
                <CardDescription className="text-slate-400">Latest normalised events for {currentTenant?.name}</CardDescription>
              </CardHeader>
              <CardContent>
                {(events.data ?? []).length === 0
                  ? <EmptyState title="No events yet" body="Events appear once a data source is connected." />
                  : <EventsTable events={(events.data ?? []).slice(0, 8)} compact />}
              </CardContent>
            </Card>

            <SampleDataNotice what="The cost overview and trend chart below" />
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <CostOverviewCard />
              <Card className="lg:col-span-2 bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Threat Trends (Last 30 Days)</CardTitle>
                </CardHeader>
                <CardContent>
                  <TrendChart />
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="risk" className="space-y-6">
            <RiskRegister />
            <IncidentLosses />
          </TabsContent>

          <TabsContent value="threats">
            <EventsView />
          </TabsContent>

          <TabsContent value="assets">
            <AssetInventory />
          </TabsContent>

          <TabsContent value="crq" className="space-y-6">
            <div className="grid grid-cols-1 gap-6">
              <ScenarioWorkspace />
              <SampleDataNotice what="The model-template and quantification screens below" />
              <div className="space-y-6">
                <CRQQuantificationEngine />
                <CRQModelTemplateEngine />
              </div>
              
              {/* Data Processing Section */}
              <div className="space-y-6">
                <div className="border-t border-slate-700 pt-6">
                  <h2 className="text-xl font-semibold text-white mb-6">Data Processing & Correlation</h2>
                  <div className="space-y-6">
                    <RiskDataOntologyNormalizer />
                    <ThreatAssetCorrelationEngine />
                    <RiskDataVersionControl />
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="costing">
            <CostingWorkspace />
          </TabsContent>

          <TabsContent value="debt" className="space-y-6">
            <SampleDataNotice what="Tech Debt" />
            <TechnicalDebtTracker />
          </TabsContent>

          <TabsContent value="reports" className="space-y-6">
            <SampleDataNotice what="Reports" />
            <ReportsView />
          </TabsContent>

          <TabsContent value="integrations" className="space-y-6">
            <ConnectorsPanel />
            <SampleDataNotice what="The integration marketplace" />
            <IntegrationMarketplace />
          </TabsContent>

          <TabsContent value="access" className="space-y-6">
            <MembersPanel />
            <SignInSecurity />
            <SsoPanel />
          </TabsContent>

          <TabsContent value="audit">
            <AuditLogView />
          </TabsContent>

          <TabsContent value="config" className="space-y-6">
            <OrganisationSettings />
            <OrganisationProfile />
            <CurrencyApprovals />
            <ModelParametersPanel />
            <ParameterApprovals />
            <SampleDataNotice what="The configuration profile below" />
            <ConfigurationProfile />
          </TabsContent>
        </Tabs>
        </Suspense>
      </div>
    </div>
  );
}
function Kpi({ title, icon, value, note }: { title: string; icon: React.ReactNode; value: string; note: string }) {
  return (
    <Card className="bg-slate-800/50 border-slate-700">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-slate-300">{title}</CardTitle>
        {icon}
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold text-white">{value}</div>
        <p className="text-xs text-slate-400">{note}</p>
      </CardContent>
    </Card>
  );
}
