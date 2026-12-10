import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Settings, Download, Upload, CheckCircle, AlertCircle, FileText } from 'lucide-react';

interface ModelTemplate {
  id: string;
  name: string;
  framework: string;
  version: string;
  description: string;
  status: 'active' | 'inactive' | 'draft';
  lastModified: Date;
  author: string;
  parameters: ModelParameter[];
  calculations: string[];
}

interface ModelParameter {
  id: string;
  name: string;
  type: 'number' | 'percentage' | 'currency' | 'boolean';
  defaultValue: string | number | boolean;
  description: string;
  required: boolean;
}

export function CRQModelTemplateEngine() {
  const [selectedModel, setSelectedModel] = useState<string>('fair-basic');
  const [modelTemplates] = useState<ModelTemplate[]>([
    {
      id: 'fair-basic',
      name: 'FAIR Basic Model',
      framework: 'FAIR',
      version: '2.1.0',
      description: 'Factor Analysis of Information Risk - Basic quantitative model',
      status: 'active',
      lastModified: new Date(),
      author: 'Aegis Security Team',
      parameters: [
        { id: 'tef', name: 'Threat Event Frequency', type: 'percentage', defaultValue: 0.15, description: 'Annual probability of threat event occurrence', required: true },
        { id: 'vuln', name: 'Vulnerability Score', type: 'percentage', defaultValue: 0.7, description: 'Likelihood of successful threat action', required: true },
        { id: 'asset_value', name: 'Primary Asset Value', type: 'currency', defaultValue: 2500000, description: 'Value of primary assets at risk', required: true },
        { id: 'control_strength', name: 'Control Strength', type: 'percentage', defaultValue: 0.8, description: 'Effectiveness of security controls', required: true }
      ],
      calculations: [
        'Loss Event Frequency = TEF × Vulnerability',
        'Primary Loss = Asset Value × Impact Factor',
        'Secondary Loss = Primary Loss × Secondary Loss Multiplier',
        'Total Risk = (Primary Loss + Secondary Loss) × Loss Event Frequency'
      ]
    },
    {
      id: 'ctem-advanced',
      name: 'CTEM Advanced Model',
      framework: 'CTEM',
      version: '1.3.0',
      description: 'Continuous Threat Exposure Management framework',
      status: 'active',
      lastModified: new Date(Date.now() - 86400000),
      author: 'Risk Analytics Team',
      parameters: [
        { id: 'exposure_score', name: 'Threat Exposure Score', type: 'number', defaultValue: 7.2, description: 'Current threat exposure level (1-10)', required: true },
        { id: 'attack_surface', name: 'Attack Surface Size', type: 'number', defaultValue: 150, description: 'Number of exposed assets/services', required: true },
        { id: 'detection_coverage', name: 'Detection Coverage', type: 'percentage', defaultValue: 0.85, description: 'Percentage of threats detectable', required: true },
        { id: 'response_time', name: 'Mean Response Time', type: 'number', defaultValue: 4.5, description: 'Average incident response time (hours)', required: true }
      ],
      calculations: [
        'Exposure Risk = Exposure Score × Attack Surface Size',
        'Detection Gap = 1 - Detection Coverage',
        'Response Impact = Response Time × Business Impact Factor',
        'Total CTEM Risk = Exposure Risk × Detection Gap × Response Impact'
      ]
    },
    {
      id: 'iso27005',
      name: 'ISO 27005 Risk Model',
      framework: 'ISO 27005',
      version: '2.0.1',
      description: 'ISO/IEC 27005 Information Security Risk Management',
      status: 'draft',
      lastModified: new Date(Date.now() - 172800000),
      author: 'Compliance Team',
      parameters: [
        { id: 'threat_level', name: 'Threat Level', type: 'number', defaultValue: 4, description: 'Threat likelihood (1-5 scale)', required: true },
        { id: 'vulnerability_level', name: 'Vulnerability Level', type: 'number', defaultValue: 3, description: 'Vulnerability severity (1-5 scale)', required: true },
        { id: 'impact_level', name: 'Impact Level', type: 'number', defaultValue: 4, description: 'Business impact severity (1-5 scale)', required: true },
        { id: 'control_maturity', name: 'Control Maturity', type: 'number', defaultValue: 3, description: 'Security control maturity (1-5 scale)', required: true }
      ],
      calculations: [
        'Inherent Risk = Threat Level × Vulnerability Level × Impact Level',
        'Control Effectiveness = Control Maturity / 5',
        'Residual Risk = Inherent Risk × (1 - Control Effectiveness)',
        'Risk Score = Residual Risk (1-125 scale)'
      ]
    }
  ]);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'border-green-500 text-green-400';
      case 'draft': return 'border-yellow-500 text-yellow-400';
      default: return 'border-slate-500 text-slate-400';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'active': return <CheckCircle className="h-4 w-4" />;
      case 'draft': return <AlertCircle className="h-4 w-4" />;
      default: return <FileText className="h-4 w-4" />;
    }
  };

  const exportModel = (model: ModelTemplate) => {
    const exportData = {
      ...model,
      exportedAt: new Date().toISOString(),
      version: `${model.version}-export`
    };
    
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `crq-model-${model.id}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const selectedModelData = modelTemplates.find(m => m.id === selectedModel);

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-white flex items-center gap-2">
                <Settings className="h-5 w-5 text-blue-400" />
                CRQ Model Template Engine
              </CardTitle>
              <CardDescription className="text-slate-400">
                Manage and customize cyber risk quantification frameworks
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button 
                variant="outline" 
                size="sm"
                className="border-slate-600 text-blue-600 hover:bg-slate-700"
              >
                <Upload className="h-4 w-4 mr-2" />
                Import Model
              </Button>
              <Button 
                variant="outline" 
                size="sm"
                onClick={() => selectedModelData && exportModel(selectedModelData)}
                className="border-slate-600 text-blue-600 hover:bg-slate-700"
              >
                <Download className="h-4 w-4 mr-2" />
                Export Model
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="templates" className="space-y-6">
            <TabsList className="grid w-full grid-cols-3 bg-slate-900/50">
              <TabsTrigger value="templates" className="data-[state=active]:bg-blue-600">
                Model Templates
              </TabsTrigger>
              <TabsTrigger value="editor" className="data-[state=active]:bg-blue-600">
                Model Editor
              </TabsTrigger>
              <TabsTrigger value="registry" className="data-[state=active]:bg-blue-600">
                Template Registry
              </TabsTrigger>
            </TabsList>

            <TabsContent value="templates" className="space-y-6">
              {/* Model Selection */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {modelTemplates.map(model => (
                  <Card 
                    key={model.id} 
                    className={`cursor-pointer transition-all border-2 ${
                      selectedModel === model.id 
                        ? 'border-blue-500 bg-blue-900/20' 
                        : 'border-slate-600 bg-slate-900/50 hover:border-slate-500'
                    }`}
                    onClick={() => setSelectedModel(model.id)}
                  >
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <CardTitle className="text-sm text-white">{model.name}</CardTitle>
                        <Badge variant="outline" className={getStatusColor(model.status)}>
                          {getStatusIcon(model.status)}
                          <span className="ml-1">{model.status}</span>
                        </Badge>
                      </div>
                      <CardDescription className="text-xs text-slate-400">
                        {model.framework} v{model.version}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <p className="text-xs text-blue-600 mb-2">{model.description}</p>
                      <div className="text-xs text-slate-500">
                        <div>Author: {model.author}</div>
                        <div>Modified: {model.lastModified.toLocaleDateString()}</div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Selected Model Details */}
              {selectedModelData && (
                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white">{selectedModelData.name} - Configuration</CardTitle>
                    <CardDescription className="text-slate-400">
                      Model parameters and calculation methodology
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    {/* Parameters */}
                    <div>
                      <h3 className="text-lg font-semibold text-white mb-4">Model Parameters</h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {selectedModelData.parameters.map(param => (
                          <div key={param.id} className="p-4 bg-slate-800/50 rounded-lg border border-slate-700">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-white font-medium">{param.name}</span>
                              {param.required && (
                                <Badge variant="outline" className="border-red-500 text-red-400 text-xs">
                                  Required
                                </Badge>
                              )}
                            </div>
                            <div className="space-y-1">
                              <div className="text-sm text-slate-400">{param.description}</div>
                              <div className="text-sm">
                                <span className="text-slate-500">Default: </span>
                                <span className="text-white">
                                  {param.type === 'percentage' 
                                    ? `${(Number(param.defaultValue) * 100).toFixed(1)}%`
                                    : param.type === 'currency'
                                    ? `$${Number(param.defaultValue).toLocaleString()}`
                                    : String(param.defaultValue)
                                  }
                                </span>
                              </div>
                              <div className="text-xs text-slate-500">Type: {param.type}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Calculations */}
                    <div>
                      <h3 className="text-lg font-semibold text-white mb-4">Calculation Methodology</h3>
                      <div className="space-y-2">
                        {selectedModelData.calculations.map((calc, index) => (
                          <div key={index} className="p-3 bg-slate-800/50 rounded-lg border border-slate-700">
                            <div className="flex items-center gap-2">
                              <span className="text-blue-400 font-mono text-sm">{index + 1}.</span>
                              <span className="text-white font-mono text-sm">{calc}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            <TabsContent value="editor" className="space-y-6">
              <Card className="bg-slate-900/50 border-slate-600">
                <CardHeader>
                  <CardTitle className="text-white">Create Custom Model</CardTitle>
                  <CardDescription className="text-slate-400">
                    Design your own risk quantification model
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="text-center py-8 text-slate-400">
                    <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <p>Custom model editor coming soon...</p>
                    <p className="text-sm">Import existing JSON templates or create from scratch</p>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="registry" className="space-y-6">
              <Card className="bg-slate-900/50 border-slate-600">
                <CardHeader>
                  <CardTitle className="text-white">Template Registry</CardTitle>
                  <CardDescription className="text-slate-400">
                    Version history and template management
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-4">
                    {modelTemplates.map(model => (
                      <div key={model.id} className="p-4 bg-slate-800/50 rounded-lg border border-slate-700">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            {getStatusIcon(model.status)}
                            <div>
                              <div className="text-white font-medium">{model.name}</div>
                              <div className="text-sm text-slate-400">{model.framework} v{model.version}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className={getStatusColor(model.status)}>
                              {model.status}
                            </Badge>
                            <Button 
                              variant="outline" 
                              size="sm"
                              onClick={() => exportModel(model)}
                              className="border-slate-600 text-blue-600 hover:bg-slate-700"
                            >
                              <Download className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                        <div className="mt-2 text-sm text-slate-500">
                          Last modified: {model.lastModified.toLocaleString()} by {model.author}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}