import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Activity, Database, Settings, LogOut, Puzzle, FileText } from 'lucide-react';
import { ThreatCard } from '@/components/ThreatCard';
import { ThreatExplorer } from '@/components/ThreatExplorer';
import { AssetRiskView } from '@/components/AssetRiskView';
import { ReportsView } from '@/components/ReportsView';
import { TrendChart } from '@/components/TrendChart';
import { DataConnectionStatus } from '@/components/DataConnectionStatus';
import { CostOverviewCard } from '@/components/CostOverviewCard';
import { ConfigurationProfile } from '@/components/ConfigurationProfile';
import { TechnicalDebtTracker } from '@/components/TechnicalDebtTracker';
import { CRQQuantificationEngine } from '@/components/CRQQuantificationEngine';
import { MonteCarloSimulator } from '@/components/MonteCarloSimulator';
import { CRQModelTemplateEngine } from '@/components/CRQModelTemplateEngine';
import { RiskDataOntologyNormalizer } from '@/components/RiskDataOntologyNormalizer';
import { ThreatAssetCorrelationEngine } from '@/components/ThreatAssetCorrelationEngine';
import { RiskDataVersionControl } from '@/components/RiskDataVersionControl';
import { IntegrationMarketplace } from '@/components/IntegrationMarketplace';
import { TenantAccessControl } from '@/components/TenantAccessControl';
import { UnifiedAuditTrail } from '@/components/UnifiedAuditTrail';
import { LicenseDisplay } from '@/components/LicenseDisplay';
import { useRealTimeData } from '@/hooks/useRealTimeData';
import { useAuth } from '@/components/AuthProvider';

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState('overview');
  const { threatData, assetData } = useRealTimeData();
  const { user, signOut } = useAuth();

  const [metrics, setMetrics] = useState({
    criticalThreats: 12,
    activeIncidents: 3,
    assetsMonitored: 1247,
    riskScore: 73
  });

  useEffect(() => {
    // Simulate real-time updates
    const interval = setInterval(() => {
      setMetrics(prev => ({
        ...prev,
        criticalThreats: Math.max(0, prev.criticalThreats + Math.floor(Math.random() * 3) - 1),
        activeIncidents: Math.max(0, prev.activeIncidents + Math.floor(Math.random() * 2) - 1),
        riskScore: Math.min(100, Math.max(0, prev.riskScore + Math.floor(Math.random() * 6) - 3))
      }));
    }, 30000);

    return () => clearInterval(interval);
  }, []);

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
              <Badge variant="outline" className="border-green-500 text-green-400">
                <Activity className="h-3 w-3 mr-1" />
                Live Monitoring
              </Badge>
            </div>
            <div className="flex items-center space-x-4">
              <span className="text-slate-300">Welcome, {user?.username}</span>
              <Button variant="outline" size="sm" className="border-slate-600 text-blue-800 hover:bg-slate-700">
                <Settings className="h-4 w-4 mr-2" />
                Settings
              </Button>
              <Button variant="outline" size="sm" onClick={handleSignOut} className="border-slate-600 text-blue-800 hover:bg-slate-700">
                <LogOut className="h-4 w-4 mr-2" />
                Sign Out
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="container mx-auto px-6 py-8">
        {/* Key Metrics */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-slate-300">Critical Threats</CardTitle>
              <AlertTriangle className="h-4 w-4 text-red-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-white">{metrics.criticalThreats}</div>
              <p className="text-xs text-slate-400">+2 from last hour</p>
            </CardContent>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-slate-300">Active Incidents</CardTitle>
              <Activity className="h-4 w-4 text-orange-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-white">{metrics.activeIncidents}</div>
              <p className="text-xs text-slate-400">-1 from last hour</p>
            </CardContent>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-slate-300">Assets Monitored</CardTitle>
              <Database className="h-4 w-4 text-blue-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-white">{metrics.assetsMonitored.toLocaleString()}</div>
              <p className="text-xs text-slate-400">+12 new assets</p>
            </CardContent>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-slate-300">Risk Score</CardTitle>
              <Activity className="h-4 w-4 text-yellow-400" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-white">{metrics.riskScore}/100</div>
              <p className="text-xs text-slate-400">Medium risk level</p>
            </CardContent>
          </Card>
        </div>

        {/* Main Content Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-10 bg-slate-800/50 border border-slate-700">
            <TabsTrigger value="overview" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Overview
            </TabsTrigger>
            <TabsTrigger value="threats" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Threats
            </TabsTrigger>
            <TabsTrigger value="assets" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Assets
            </TabsTrigger>
            <TabsTrigger value="crq" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              CRQ Analytics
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
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Cost Overview Card */}
              <CostOverviewCard />
              
              {/* Recent Threats */}
              <Card className="lg:col-span-2 bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Recent Threat Indicators</CardTitle>
                  <CardDescription className="text-slate-400">
                    Latest threats detected in your environment
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {threatData.slice(0, 5).map((threat, index) => (
                    <ThreatCard key={index} threat={threat} />
                  ))}
                </CardContent>
              </Card>
            </div>

            {/* Trend Chart */}
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Threat Trends (Last 30 Days)</CardTitle>
              </CardHeader>
              <CardContent>
                <TrendChart />
              </CardContent>
            </Card>

            {/* Data Connection Status - Moved to bottom of overview */}
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Data Connection Status</CardTitle>
                <CardDescription className="text-slate-400">
                  Monitor the status of all data source connections
                </CardDescription>
              </CardHeader>
              <CardContent>
                <DataConnectionStatus />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="threats">
            <ThreatExplorer threats={threatData} />
          </TabsContent>

          <TabsContent value="assets">
            <AssetRiskView assets={assetData} />
          </TabsContent>

          <TabsContent value="crq" className="space-y-6">
            <div className="grid grid-cols-1 gap-6">
              {/* CRQ Analytics Section */}
              <div className="space-y-6">
                <CRQQuantificationEngine />
                <MonteCarloSimulator />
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

          <TabsContent value="debt">
            <TechnicalDebtTracker />
          </TabsContent>

          <TabsContent value="reports" className="space-y-6">
            <ReportsView />
          </TabsContent>

          <TabsContent value="integrations">
            <IntegrationMarketplace />
          </TabsContent>

          <TabsContent value="access">
            <TenantAccessControl />
          </TabsContent>

          <TabsContent value="audit">
            <UnifiedAuditTrail />
          </TabsContent>

          <TabsContent value="config">
            <ConfigurationProfile />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}