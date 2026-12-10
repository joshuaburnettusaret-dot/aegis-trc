import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { 
  ArrowLeft,
  Settings, 
  Globe,
  Shield,
  Activity,
  Cloud
} from 'lucide-react';

interface ServiceConfigurationManagerProps {
  onBack: () => void;
}

export function ServiceConfigurationManager({ onBack }: ServiceConfigurationManagerProps) {
  const [activeTab, setActiveTab] = useState('services');
  const [configuration, setConfiguration] = useState({
    services: {
      riskAssessment: true,
      complianceMonitoring: true,
      threatIntelligence: false,
      incidentResponse: false,
      vulnerabilityScanning: false,
      penetrationTesting: false
    },
    integrations: {
      splunk: false,
      qradar: false,
      sentinel: false,
      elastic: false,
      api: true,
      webhook: false
    },
    monitoring: {
      realtime: true,
      alerts: true,
      reporting: true,
      dashboard: true,
      analytics: false
    },
    infrastructure: {
      deployment: 'cloud',
      region: 'us-east-1',
      scaling: 'auto',
      backup: 'daily'
    }
  });

  const availableServices = [
    { 
      id: 'riskAssessment', 
      name: 'Risk Assessment Engine', 
      description: 'Monte Carlo simulations and risk modeling',
      tier: 'Essential',
      required: true
    },
    { 
      id: 'complianceMonitoring', 
      name: 'Compliance Monitoring', 
      description: 'Automated compliance checking and reporting',
      tier: 'Essential',
      required: true
    },
    { 
      id: 'threatIntelligence', 
      name: 'Threat Intelligence', 
      description: 'Real-time threat data and analysis',
      tier: 'Professional',
      required: false
    },
    { 
      id: 'incidentResponse', 
      name: 'Incident Response', 
      description: 'Automated incident detection and response',
      tier: 'Enterprise',
      required: false
    },
    { 
      id: 'vulnerabilityScanning', 
      name: 'Vulnerability Scanning', 
      description: 'Continuous vulnerability assessment',
      tier: 'Enterprise',
      required: false
    },
    { 
      id: 'penetrationTesting', 
      name: 'Penetration Testing', 
      description: 'Automated and manual penetration testing',
      tier: 'Enterprise+ (Managed)',
      required: false
    }
  ];

  const integrationOptions = [
    { 
      id: 'splunk', 
      name: 'Splunk SIEM', 
      description: 'Security information and event management',
      category: 'SIEM'
    },
    { 
      id: 'qradar', 
      name: 'IBM QRadar', 
      description: 'Security analytics platform',
      category: 'SIEM'
    },
    { 
      id: 'sentinel', 
      name: 'Microsoft Sentinel', 
      description: 'Cloud-native SIEM and SOAR',
      category: 'SIEM'
    },
    { 
      id: 'elastic', 
      name: 'Elastic Security', 
      description: 'Search-powered security analytics',
      category: 'Analytics'
    },
    { 
      id: 'api', 
      name: 'REST API Access', 
      description: 'Full API integration capabilities',
      category: 'API',
      required: true
    },
    { 
      id: 'webhook', 
      name: 'Webhook Notifications', 
      description: 'Real-time event notifications',
      category: 'API'
    }
  ];

  const handleServiceChange = (service: string, checked: boolean) => {
    setConfiguration(prev => ({
      ...prev,
      services: {
        ...prev.services,
        [service]: checked
      }
    }));
  };

  const handleIntegrationChange = (integration: string, checked: boolean) => {
    setConfiguration(prev => ({
      ...prev,
      integrations: {
        ...prev.integrations,
        [integration]: checked
      }
    }));
  };

  const getTierColor = (tier: string) => {
    switch (tier) {
      case 'Essential': return 'bg-blue-600';
      case 'Professional': return 'bg-purple-600';
      case 'Enterprise': return 'bg-orange-600';
      case 'Enterprise+ (Managed)': return 'bg-red-600';
      default: return 'bg-gray-600';
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900">
      <div className="container mx-auto p-6">
        {/* Header */}
        <div className="mb-8">
          <Button 
            variant="ghost" 
            onClick={onBack}
            className="text-white hover:bg-slate-700 mb-4"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Onboarding
          </Button>
          
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-4xl font-bold text-white mb-2">Service Configuration Manager</h1>
              <p className="text-blue-200">Configure services, integrations, and infrastructure for customer deployments</p>
            </div>
            <div className="flex items-center space-x-3">
              <Badge className="bg-green-600 text-white">
                <Settings className="h-3 w-3 mr-1" />
                Service Manager
              </Badge>
            </div>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-4 bg-slate-800/50 border border-slate-700">
            <TabsTrigger value="services" className="text-white data-[state=active]:bg-blue-600">
              <Shield className="h-4 w-4 mr-2" />
              Services
            </TabsTrigger>
            <TabsTrigger value="integrations" className="text-white data-[state=active]:bg-blue-600">
              <Globe className="h-4 w-4 mr-2" />
              Integrations
            </TabsTrigger>
            <TabsTrigger value="monitoring" className="text-white data-[state=active]:bg-blue-600">
              <Activity className="h-4 w-4 mr-2" />
              Monitoring
            </TabsTrigger>
            <TabsTrigger value="infrastructure" className="text-white data-[state=active]:bg-blue-600">
              <Cloud className="h-4 w-4 mr-2" />
              Infrastructure
            </TabsTrigger>
          </TabsList>

          <TabsContent value="services" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Available Services</CardTitle>
                <CardDescription className="text-blue-600">Select and configure security services for customer deployment</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {availableServices.map((service) => (
                  <div key={service.id} className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                    <div className="flex items-center space-x-4">
                      <Checkbox
                        checked={configuration.services[service.id as keyof typeof configuration.services]}
                        onCheckedChange={(checked) => handleServiceChange(service.id, checked as boolean)}
                        disabled={service.required}
                      />
                      <div>
                        <h4 className="font-medium text-white">{service.name}</h4>
                        <p className="text-sm text-blue-600">{service.description}</p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Badge className={`${getTierColor(service.tier)} text-white text-xs`}>
                        {service.tier}
                      </Badge>
                      {service.required && (
                        <Badge variant="destructive" className="text-xs">Required</Badge>
                      )}
                      <Button variant="outline" size="sm" className="text-blue-600 border-slate-600">
                        Configure
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="integrations" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">System Integrations</CardTitle>
                <CardDescription className="text-blue-600">Configure third-party integrations and API connections</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {integrationOptions.map((integration) => (
                  <div key={integration.id} className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                    <div className="flex items-center space-x-4">
                      <Checkbox
                        checked={configuration.integrations[integration.id as keyof typeof configuration.integrations]}
                        onCheckedChange={(checked) => handleIntegrationChange(integration.id, checked as boolean)}
                        disabled={integration.id === 'api'}
                      />
                      <div>
                        <h4 className="font-medium text-white">{integration.name}</h4>
                        <p className="text-sm text-blue-600">{integration.description}</p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Badge variant="outline" className="text-xs text-blue-600">
                        {integration.category}
                      </Badge>
                      {integration.id === 'api' && (
                        <Badge variant="destructive" className="text-xs">Required</Badge>
                      )}
                      <Button variant="outline" size="sm" className="text-blue-600 border-slate-600">
                        Setup
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="monitoring" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Monitoring Features</CardTitle>
                  <CardDescription className="text-blue-600">Enable monitoring and alerting capabilities</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Real-time Monitoring</Label>
                    <Checkbox checked={configuration.monitoring.realtime} disabled />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Alert System</Label>
                    <Checkbox checked={configuration.monitoring.alerts} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Automated Reporting</Label>
                    <Checkbox checked={configuration.monitoring.reporting} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Executive Dashboard</Label>
                    <Checkbox checked={configuration.monitoring.dashboard} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Advanced Analytics</Label>
                    <Checkbox checked={configuration.monitoring.analytics} />
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Alert Configuration</CardTitle>
                  <CardDescription className="text-blue-600">Configure notification settings and thresholds</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label className="text-blue-600">Alert Threshold (Risk Score)</Label>
                    <Input
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="85"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Notification Email</Label>
                    <Input
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="alerts@customer.com"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Escalation Rules</Label>
                    <Textarea
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="Define escalation procedures..."
                    />
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="infrastructure" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Deployment Configuration</CardTitle>
                  <CardDescription className="text-blue-600">Configure infrastructure and deployment settings</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label className="text-blue-600">Deployment Type</Label>
                    <Input
                      value={configuration.infrastructure.deployment}
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="cloud, on-premise, hybrid"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Primary Region</Label>
                    <Input
                      value={configuration.infrastructure.region}
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="us-east-1, eu-west-1"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Auto Scaling</Label>
                    <Input
                      value={configuration.infrastructure.scaling}
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="auto, manual, scheduled"
                    />
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Backup & Recovery</CardTitle>
                  <CardDescription className="text-blue-600">Configure data backup and disaster recovery</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label className="text-blue-600">Backup Frequency</Label>
                    <Input
                      value={configuration.infrastructure.backup}
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="daily, weekly, monthly"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Retention Period</Label>
                    <Input
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="90 days"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Recovery Time Objective (RTO)</Label>
                    <Input
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="4 hours"
                    />
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>

        <div className="mt-8 flex justify-end space-x-4">
          <Button variant="outline" className="text-blue-600 border-slate-600">
            Save Configuration
          </Button>
          <Button className="bg-green-600 hover:bg-green-700 text-white">
            Deploy Services
          </Button>
        </div>
      </div>
    </div>
  );
}