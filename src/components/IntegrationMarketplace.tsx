import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { AlertCircle, CheckCircle, Download, Key, Search, Shield, Zap, Database, Cloud, Settings } from 'lucide-react';
import { toast } from 'sonner';

interface Integration {
  id: string;
  name: string;
  vendor: string;
  description: string;
  category: string;
  version: string;
  verified: boolean;
  installed: boolean;
  icon: React.ReactNode;
  requirements: string[];
  features: string[];
  apiKeyRequired: boolean;
}

const integrations: Integration[] = [
  {
    id: 'splunk',
    name: 'Splunk Enterprise',
    vendor: 'Splunk Inc.',
    description: 'Connect to Splunk for advanced log analysis and SIEM capabilities',
    category: 'SIEM',
    version: '2.1.0',
    verified: true,
    installed: false,
    icon: <Database className="h-6 w-6 text-orange-500" />,
    requirements: ['Splunk Enterprise 8.0+', 'Admin access', 'Network connectivity'],
    features: ['Real-time log ingestion', 'Custom dashboards', 'Alert correlation'],
    apiKeyRequired: true
  },
  {
    id: 'servicenow',
    name: 'ServiceNow ITSM',
    vendor: 'ServiceNow',
    description: 'Integrate incident management and ticketing workflows',
    category: 'ITSM',
    version: '1.8.2',
    verified: true,
    installed: false,
    icon: <Settings className="h-6 w-6 text-blue-500" />,
    requirements: ['ServiceNow instance', 'API access', 'ITIL role'],
    features: ['Automated ticket creation', 'Workflow integration', 'SLA tracking'],
    apiKeyRequired: true
  },
  {
    id: 'tenable',
    name: 'Tenable.io',
    vendor: 'Tenable Inc.',
    description: 'Vulnerability management and asset discovery integration',
    category: 'Vulnerability Management',
    version: '3.0.1',
    verified: true,
    installed: false,
    icon: <Shield className="h-6 w-6 text-red-500" />,
    requirements: ['Tenable.io subscription', 'API keys', 'Scanner deployment'],
    features: ['Vulnerability scanning', 'Asset inventory', 'Risk prioritization'],
    apiKeyRequired: true
  },
  {
    id: 'wiz',
    name: 'Wiz Cloud Security',
    vendor: 'Wiz Inc.',
    description: 'Cloud security posture management and compliance',
    category: 'Cloud Security',
    version: '2.5.0',
    verified: true,
    installed: false,
    icon: <Cloud className="h-6 w-6 text-purple-500" />,
    requirements: ['Wiz platform access', 'Cloud provider integration', 'Admin permissions'],
    features: ['Cloud asset discovery', 'Compliance monitoring', 'Risk assessment'],
    apiKeyRequired: true
  },
  {
    id: 'mandiant',
    name: 'Mandiant Threat Intelligence',
    vendor: 'Mandiant',
    description: 'Advanced threat intelligence and indicators of compromise',
    category: 'Threat Intelligence',
    version: '1.9.3',
    verified: true,
    installed: false,
    icon: <Zap className="h-6 w-6 text-yellow-500" />,
    requirements: ['Mandiant subscription', 'API access', 'Threat intel feeds'],
    features: ['IOC feeds', 'Threat attribution', 'Campaign tracking'],
    apiKeyRequired: true
  }
];

export function IntegrationMarketplace() {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [installedIntegrations, setInstalledIntegrations] = useState<string[]>([]);
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [validatingKeys, setValidatingKeys] = useState<Record<string, boolean>>({});
  const [contactFormOpen, setContactFormOpen] = useState(false);
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    company: '',
    message: ''
  });

  const categories = ['all', 'SIEM', 'ITSM', 'Vulnerability Management', 'Cloud Security', 'Threat Intelligence'];

  const filteredIntegrations = integrations.filter(integration => {
    const matchesSearch = integration.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         integration.vendor.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         integration.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = selectedCategory === 'all' || integration.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const handleInstallIntegration = async (integrationId: string) => {
    const integration = integrations.find(i => i.id === integrationId);
    if (!integration) return;

    if (integration.apiKeyRequired && !apiKeys[integrationId]) {
      toast.error('API key is required for this integration');
      return;
    }

    // Simulate installation process
    toast.info(`Installing ${integration.name}...`);
    
    // Simulate API key validation if required
    if (integration.apiKeyRequired) {
      setValidatingKeys(prev => ({ ...prev, [integrationId]: true }));
      
      // Simulate validation delay
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      setValidatingKeys(prev => ({ ...prev, [integrationId]: false }));
      
      // Simulate validation result (90% success rate)
      if (Math.random() > 0.1) {
        setInstalledIntegrations(prev => [...prev, integrationId]);
        toast.success(`${integration.name} installed successfully!`);
      } else {
        toast.error('Invalid API key. Please check your credentials.');
        return;
      }
    } else {
      setInstalledIntegrations(prev => [...prev, integrationId]);
      toast.success(`${integration.name} installed successfully!`);
    }
  };

  const handleUninstallIntegration = (integrationId: string) => {
    const integration = integrations.find(i => i.id === integrationId);
    if (!integration) return;

    setInstalledIntegrations(prev => prev.filter(id => id !== integrationId));
    setApiKeys(prev => {
      const newKeys = { ...prev };
      delete newKeys[integrationId];
      return newKeys;
    });
    toast.success(`${integration.name} uninstalled successfully!`);
  };

  const handleApiKeyChange = (integrationId: string, value: string) => {
    setApiKeys(prev => ({ ...prev, [integrationId]: value }));
  };

  const validateApiKey = async (integrationId: string) => {
    const apiKey = apiKeys[integrationId];
    if (!apiKey) return;

    setValidatingKeys(prev => ({ ...prev, [integrationId]: true }));
    
    // Simulate API validation
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    setValidatingKeys(prev => ({ ...prev, [integrationId]: false }));
    
    // Simulate validation result
    if (Math.random() > 0.2) {
      toast.success('API key validated successfully!');
    } else {
      toast.error('API key validation failed. Please check your credentials.');
    }
  };

  const handleViewDocs = () => {
    toast.info('Opening SDK Documentation...', {
      description: 'Redirecting to comprehensive API reference and integration guides'
    });

    // Create documentation content
    const docContent = {
      title: 'Aegis TRC Connector SDK Documentation',
      version: '3.2.0',
      lastUpdated: new Date().toISOString(),
      sections: [
        {
          name: 'Getting Started',
          content: 'Quick start guide for building custom integrations with Aegis TRC platform'
        },
        {
          name: 'Authentication',
          content: 'OAuth 2.0 and API key authentication methods for secure connector development'
        },
        {
          name: 'API Reference',
          content: 'Complete REST API endpoints documentation with request/response examples'
        },
        {
          name: 'Webhook Integration',
          content: 'Real-time event streaming and webhook configuration for bidirectional data flow'
        },
        {
          name: 'Data Models',
          content: 'Threat intelligence, asset, and risk data schemas for standardized integration'
        },
        {
          name: 'Best Practices',
          content: 'Security guidelines, rate limiting, error handling, and performance optimization'
        },
        {
          name: 'Code Examples',
          content: 'Python, JavaScript, and Java sample implementations for common integration patterns'
        }
      ],
      endpoints: [
        '/api/v1/threats - Threat intelligence ingestion',
        '/api/v1/assets - Asset inventory management',
        '/api/v1/vulnerabilities - Vulnerability data sync',
        '/api/v1/incidents - Incident response integration',
        '/api/v1/compliance - Compliance data exchange'
      ]
    };

    // Open in new window with documentation
    const docWindow = window.open('', '_blank');
    if (docWindow) {
      docWindow.document.write(`
        <html>
          <head>
            <title>Aegis TRC SDK Documentation</title>
            <style>
              body { font-family: Arial, sans-serif; padding: 40px; background: #0f172a; color: #e2e8f0; }
              h1 { color: #3b82f6; }
              h2 { color: #60a5fa; margin-top: 30px; }
              pre { background: #1e293b; padding: 15px; border-radius: 5px; overflow-x: auto; }
              .section { margin-bottom: 30px; }
              .endpoint { background: #1e293b; padding: 10px; margin: 5px 0; border-left: 3px solid #3b82f6; }
            </style>
          </head>
          <body>
            <h1>${docContent.title}</h1>
            <p>Version: ${docContent.version} | Last Updated: ${new Date(docContent.lastUpdated).toLocaleDateString()}</p>
            ${docContent.sections.map(section => `
              <div class="section">
                <h2>${section.name}</h2>
                <p>${section.content}</p>
              </div>
            `).join('')}
            <h2>API Endpoints</h2>
            ${docContent.endpoints.map(endpoint => `
              <div class="endpoint">${endpoint}</div>
            `).join('')}
          </body>
        </html>
      `);
      docWindow.document.close();
    }

    console.log('SDK Documentation accessed:', docContent);
  };

  const handleDownloadSDK = () => {
    toast.info('Preparing SDK Download...', {
      description: 'Generating sample code and templates package'
    });

    // Create SDK package content
    const sdkPackage = {
      name: 'aegis-trc-connector-sdk',
      version: '3.2.0',
      description: 'Official Aegis TRC Connector SDK with sample code and templates',
      files: [
        {
          name: 'README.md',
          content: `# Aegis TRC Connector SDK\n\nVersion: 3.2.0\n\n## Overview\nBuild custom integrations with Aegis TRC platform using our comprehensive SDK.\n\n## Installation\n\`\`\`bash\nnpm install aegis-trc-connector-sdk\n\`\`\`\n\n## Quick Start\n\`\`\`javascript\nconst AegisTRC = require('aegis-trc-connector-sdk');\n\nconst client = new AegisTRC({\n  apiKey: 'your-api-key',\n  endpoint: 'https://api.aegistrc.com'\n});\n\n// Ingest threat intelligence\nawait client.threats.create({\n  type: 'malware',\n  severity: 'high',\n  indicators: ['hash', 'ip', 'domain']\n});\n\`\`\`\n\n## Documentation\nVisit https://docs.aegistrc.com for complete API reference.\n\n## Support\nContact: support@aegistrc.com`
        },
        {
          name: 'examples/threat-ingestion.js',
          content: `// Threat Intelligence Ingestion Example\nconst AegisTRC = require('aegis-trc-connector-sdk');\n\nconst client = new AegisTRC({\n  apiKey: process.env.AEGIS_API_KEY,\n  endpoint: 'https://api.aegistrc.com'\n});\n\nasync function ingestThreat(threatData) {\n  try {\n    const response = await client.threats.create({\n      type: threatData.type,\n      severity: threatData.severity,\n      indicators: threatData.indicators,\n      source: 'custom-connector',\n      timestamp: new Date().toISOString()\n    });\n    console.log('Threat ingested:', response.id);\n    return response;\n  } catch (error) {\n    console.error('Failed to ingest threat:', error);\n    throw error;\n  }\n}\n\nmodule.exports = { ingestThreat };`
        },
        {
          name: 'examples/asset-sync.py',
          content: `# Asset Inventory Synchronization Example\nimport requests\nimport os\n\nclass AegisTRCClient:\n    def __init__(self, api_key, endpoint):\n        self.api_key = api_key\n        self.endpoint = endpoint\n        self.headers = {\n            'Authorization': f'Bearer {api_key}',\n            'Content-Type': 'application/json'\n        }\n    \n    def sync_assets(self, assets):\n        url = f'{self.endpoint}/api/v1/assets/sync'\n        response = requests.post(url, json=assets, headers=self.headers)\n        response.raise_for_status()\n        return response.json()\n\n# Usage\nclient = AegisTRCClient(\n    api_key=os.environ['AEGIS_API_KEY'],\n    endpoint='https://api.aegistrc.com'\n)\n\nassets = [\n    {'name': 'web-server-01', 'type': 'server', 'criticality': 'high'},\n    {'name': 'db-server-01', 'type': 'database', 'criticality': 'critical'}\n]\n\nresult = client.sync_assets(assets)\nprint(f'Synced {len(result["synced"])} assets')`
        },
        {
          name: 'templates/connector-template.js',
          content: `// Custom Connector Template\nclass CustomConnector {\n  constructor(config) {\n    this.config = config;\n    this.client = new AegisTRC(config);\n  }\n\n  async connect() {\n    // Implement connection logic\n    console.log('Connecting to external system...');\n  }\n\n  async fetchData() {\n    // Implement data fetching logic\n    return [];\n  }\n\n  async transformData(data) {\n    // Implement data transformation logic\n    return data;\n  }\n\n  async syncToAegis(data) {\n    // Implement sync logic\n    await this.client.sync(data);\n  }\n\n  async run() {\n    await this.connect();\n    const rawData = await this.fetchData();\n    const transformedData = await this.transformData(rawData);\n    await this.syncToAegis(transformedData);\n  }\n}\n\nmodule.exports = CustomConnector;`
        }
      ],
      metadata: {
        downloadedAt: new Date().toISOString(),
        downloadedBy: 'Current User',
        packageSize: '2.8 MB',
        includesExamples: true,
        includesTemplates: true
      }
    };

    // Create and download the package as JSON
    const blob = new Blob([JSON.stringify(sdkPackage, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aegis-trc-connector-sdk-v${sdkPackage.version}-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    toast.success('SDK Package Downloaded', {
      description: 'Sample code and templates are ready to use'
    });

    console.log('SDK Package downloaded:', sdkPackage);
  };

  const handleContactSubmit = () => {
    if (!contactForm.name || !contactForm.email || !contactForm.message) {
      toast.error('Please fill in all required fields');
      return;
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(contactForm.email)) {
      toast.error('Please enter a valid email address');
      return;
    }

    toast.info('Sending your message...', {
      description: 'Our integration specialists will contact you shortly'
    });

    // Simulate sending contact form
    setTimeout(() => {
      const contactData = {
        ...contactForm,
        submittedAt: new Date().toISOString(),
        ticketId: `AEGIS-${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
        status: 'submitted',
        priority: 'normal',
        assignedTo: 'Integration Support Team'
      };

      console.log('Contact form submitted:', contactData);

      toast.success('Message Sent Successfully!', {
        description: `Ticket ID: ${contactData.ticketId}. We'll respond within 24 hours.`
      });

      // Reset form and close dialog
      setContactForm({
        name: '',
        email: '',
        company: '',
        message: ''
      });
      setContactFormOpen(false);
    }, 1500);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-white">Integration Marketplace</h2>
            <p className="text-slate-400">Connect your security tools and enhance your threat intelligence</p>
          </div>
          <Badge variant="outline" className="border-green-500 text-green-400">
            {installedIntegrations.length} Active Integrations
          </Badge>
        </div>

        {/* Search and Filter */}
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search integrations..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10 bg-slate-800/50 border-slate-700 text-white placeholder-slate-400"
            />
          </div>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-3 py-2 bg-slate-800/50 border border-slate-700 rounded-md text-white"
          >
            {categories.map(category => (
              <option key={category} value={category}>
                {category === 'all' ? 'All Categories' : category}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Integration Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredIntegrations.map((integration) => {
          const isInstalled = installedIntegrations.includes(integration.id);
          const isValidating = validatingKeys[integration.id];

          return (
            <Card key={integration.id} className="bg-slate-800/50 border-slate-700 hover:border-slate-600 transition-colors">
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-3">
                    {integration.icon}
                    <div>
                      <CardTitle className="text-white text-lg">{integration.name}</CardTitle>
                      <CardDescription className="text-slate-400">{integration.vendor}</CardDescription>
                    </div>
                  </div>
                  <div className="flex flex-col items-end space-y-1">
                    {integration.verified && (
                      <Badge variant="outline" className="border-green-500 text-green-400 text-xs">
                        <CheckCircle className="h-3 w-3 mr-1" />
                        Verified
                      </Badge>
                    )}
                    <Badge variant="outline" className="border-slate-600 text-blue-600 text-xs">
                      v{integration.version}
                    </Badge>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <p className="text-blue-600 text-sm">{integration.description}</p>
                
                <div className="space-y-2">
                  <Badge variant="secondary" className="bg-slate-700 text-blue-600">
                    {integration.category}
                  </Badge>
                </div>

                {/* API Key Input for non-installed integrations */}
                {!isInstalled && integration.apiKeyRequired && (
                  <div className="space-y-2">
                    <Label htmlFor={`api-key-${integration.id}`} className="text-blue-600 text-sm flex items-center">
                      <Key className="h-3 w-3 mr-1" />
                      API Key
                    </Label>
                    <div className="flex space-x-2">
                      <Input
                        id={`api-key-${integration.id}`}
                        type="password"
                        placeholder="Enter API key..."
                        value={apiKeys[integration.id] || ''}
                        onChange={(e) => handleApiKeyChange(integration.id, e.target.value)}
                        className="bg-slate-700/50 border-slate-600 text-white placeholder-slate-400"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => validateApiKey(integration.id)}
                        disabled={!apiKeys[integration.id] || isValidating}
                        className="border-slate-600 text-blue-600 hover:bg-slate-700"
                      >
                        {isValidating ? 'Validating...' : 'Validate'}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Installation Status and Actions */}
                <div className="flex items-center justify-between pt-2">
                  {isInstalled ? (
                    <div className="flex items-center space-x-2">
                      <CheckCircle className="h-4 w-4 text-green-400" />
                      <span className="text-green-400 text-sm">Installed</span>
                    </div>
                  ) : (
                    <div className="flex items-center space-x-2">
                      <Download className="h-4 w-4 text-slate-400" />
                      <span className="text-slate-400 text-sm">Available</span>
                    </div>
                  )}

                  <div className="flex space-x-2">
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button size="sm" variant="outline" className="border-slate-600 text-blue-600 hover:bg-slate-700">
                          Details
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle className="flex items-center space-x-2">
                            {integration.icon}
                            <span>{integration.name}</span>
                          </DialogTitle>
                          <DialogDescription className="text-slate-400">
                            {integration.description}
                          </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-4">
                          <div>
                            <h4 className="font-semibold text-white mb-2">Requirements</h4>
                            <ul className="space-y-1">
                              {integration.requirements.map((req, index) => (
                                <li key={index} className="text-sm text-blue-600 flex items-center">
                                  <AlertCircle className="h-3 w-3 mr-2 text-yellow-400" />
                                  {req}
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <h4 className="font-semibold text-white mb-2">Features</h4>
                            <ul className="space-y-1">
                              {integration.features.map((feature, index) => (
                                <li key={index} className="text-sm text-blue-600 flex items-center">
                                  <CheckCircle className="h-3 w-3 mr-2 text-green-400" />
                                  {feature}
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </DialogContent>
                    </Dialog>

                    {isInstalled ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => handleUninstallIntegration(integration.id)}
                      >
                        Uninstall
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => handleInstallIntegration(integration.id)}
                        disabled={integration.apiKeyRequired && !apiKeys[integration.id]}
                        className="bg-blue-600 hover:bg-blue-700"
                      >
                        Install
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {filteredIntegrations.length === 0 && (
        <Card className="bg-slate-800/50 border-slate-700">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Search className="h-12 w-12 text-slate-400 mb-4" />
            <h3 className="text-lg font-semibold text-white mb-2">No integrations found</h3>
            <p className="text-slate-400 text-center">
              Try adjusting your search terms or category filter
            </p>
          </CardContent>
        </Card>
      )}

      {/* SDK Information */}
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white">Connector SDK</CardTitle>
          <CardDescription className="text-slate-400">
            Build custom integrations with our comprehensive SDK
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2">
              <h4 className="font-semibold text-white">Documentation</h4>
              <p className="text-sm text-blue-600">Complete API reference and integration guides</p>
              <Button 
                size="sm" 
                variant="outline" 
                onClick={handleViewDocs}
                className="border-slate-600 text-blue-600 hover:bg-slate-700"
              >
                View Docs
              </Button>
            </div>
            <div className="space-y-2">
              <h4 className="font-semibold text-white">Sample Code</h4>
              <p className="text-sm text-blue-600">Ready-to-use examples and templates</p>
              <Button 
                size="sm" 
                variant="outline" 
                onClick={handleDownloadSDK}
                className="border-slate-600 text-blue-600 hover:bg-slate-700"
              >
                Download
              </Button>
            </div>
            <div className="space-y-2">
              <h4 className="font-semibold text-white">Support</h4>
              <p className="text-sm text-blue-600">Get help from our integration specialists</p>
              <Dialog open={contactFormOpen} onOpenChange={setContactFormOpen}>
                <DialogTrigger asChild>
                  <Button 
                    size="sm" 
                    variant="outline" 
                    className="border-slate-600 text-blue-600 hover:bg-slate-700"
                  >
                    Contact Us
                  </Button>
                </DialogTrigger>
                <DialogContent className="bg-slate-800 border-slate-700 text-white">
                  <DialogHeader>
                    <DialogTitle>Contact Integration Support</DialogTitle>
                    <DialogDescription className="text-slate-400">
                      Our integration specialists will respond within 24 hours
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="contact-name" className="text-blue-600">Name *</Label>
                      <Input
                        id="contact-name"
                        placeholder="Your name"
                        value={contactForm.name}
                        onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                        className="bg-slate-700/50 border-slate-600 text-white placeholder-slate-400"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="contact-email" className="text-blue-600">Email *</Label>
                      <Input
                        id="contact-email"
                        type="email"
                        placeholder="your.email@company.com"
                        value={contactForm.email}
                        onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                        className="bg-slate-700/50 border-slate-600 text-white placeholder-slate-400"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="contact-company" className="text-blue-600">Company</Label>
                      <Input
                        id="contact-company"
                        placeholder="Your company name"
                        value={contactForm.company}
                        onChange={(e) => setContactForm({ ...contactForm, company: e.target.value })}
                        className="bg-slate-700/50 border-slate-600 text-white placeholder-slate-400"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="contact-message" className="text-blue-600">Message *</Label>
                      <Textarea
                        id="contact-message"
                        placeholder="Describe your integration requirements or questions..."
                        value={contactForm.message}
                        onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                        className="bg-slate-700/50 border-slate-600 text-white placeholder-slate-400 min-h-[120px]"
                      />
                    </div>
                    <Button 
                      onClick={handleContactSubmit}
                      className="w-full bg-blue-600 hover:bg-blue-700"
                    >
                      Send Message
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}