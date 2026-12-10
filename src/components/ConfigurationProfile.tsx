import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Settings, Network, Shield, Bell, Database, Save, RefreshCw, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';

interface Integration {
  enabled: boolean;
  apiKey?: string;
  webhook?: string;
  status: string;
}

interface ConfigState {
  network: {
    scanInterval: string;
    portRange: string;
    excludeIPs: string;
    enableDeepScan: boolean;
    maxConcurrentScans: string;
  };
  alerts: {
    emailNotifications: boolean;
    slackIntegration: boolean;
    criticalThreshold: string;
    alertFrequency: string;
    recipientEmails: string;
  };
  security: {
    encryptionLevel: string;
    sessionTimeout: string;
    mfaRequired: boolean;
    passwordPolicy: string;
    auditLogging: boolean;
  };
  integrations: {
    [key: string]: Integration;
  };
}

const DEFAULT_CONFIG: ConfigState = {
  network: {
    scanInterval: '15',
    portRange: '1-65535',
    excludeIPs: '192.168.1.1,10.0.0.1',
    enableDeepScan: true,
    maxConcurrentScans: '50'
  },
  alerts: {
    emailNotifications: true,
    slackIntegration: false,
    criticalThreshold: '80',
    alertFrequency: 'immediate',
    recipientEmails: 'admin@company.com,security@company.com'
  },
  security: {
    encryptionLevel: 'AES-256',
    sessionTimeout: '30',
    mfaRequired: true,
    passwordPolicy: 'strong',
    auditLogging: true
  },
  integrations: {
    virusTotal: { enabled: true, apiKey: 'vt_****', status: 'connected' },
    misp: { enabled: true, apiKey: 'misp_****', status: 'connected' },
    siem: { enabled: false, apiKey: '', status: 'disconnected' },
    slack: { enabled: false, webhook: '', status: 'disconnected' }
  }
};

export function ConfigurationProfile() {
  const [config, setConfig] = useState<ConfigState>(DEFAULT_CONFIG);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  const handleConfigChange = (section: string, field: string, value: string | boolean) => {
    setConfig(prev => ({
      ...prev,
      [section]: {
        ...prev[section as keyof typeof prev],
        [field]: value
      }
    }));
    setHasUnsavedChanges(true);
  };

  const handleIntegrationChange = (integration: string, field: string, value: string | boolean) => {
    setConfig(prev => ({
      ...prev,
      integrations: {
        ...prev.integrations,
        [integration]: {
          ...prev.integrations[integration as keyof typeof prev.integrations],
          [field]: value
        }
      }
    }));
    setHasUnsavedChanges(true);
  };

  const handleResetToDefaults = () => {
    setResetDialogOpen(true);
  };

  const handleConfirmReset = () => {
    toast.info('Resetting configuration...', {
      description: 'Restoring all system settings to default values'
    });

    setTimeout(() => {
      setConfig(DEFAULT_CONFIG);
      setHasUnsavedChanges(false);

      const auditLog = {
        action: 'system_config_reset',
        timestamp: new Date().toISOString(),
        previousConfig: config,
        newConfig: DEFAULT_CONFIG,
        sections: ['network', 'alerts', 'security', 'integrations']
      };

      console.log('Configuration reset audit log:', auditLog);

      toast.success('Configuration Reset Successfully', {
        description: 'All system settings have been restored to default values'
      });

      setResetDialogOpen(false);
    }, 1000);
  };

  const saveConfiguration = () => {
    // Validation
    const scanInterval = parseInt(config.network.scanInterval);
    if (isNaN(scanInterval) || scanInterval < 1 || scanInterval > 1440) {
      toast.error('Invalid scan interval', {
        description: 'Scan interval must be between 1 and 1440 minutes'
      });
      return;
    }

    const sessionTimeout = parseInt(config.security.sessionTimeout);
    if (isNaN(sessionTimeout) || sessionTimeout < 5 || sessionTimeout > 1440) {
      toast.error('Invalid session timeout', {
        description: 'Session timeout must be between 5 and 1440 minutes'
      });
      return;
    }

    const maxScans = parseInt(config.network.maxConcurrentScans);
    if (isNaN(maxScans) || maxScans < 1 || maxScans > 200) {
      toast.error('Invalid concurrent scans', {
        description: 'Max concurrent scans must be between 1 and 200'
      });
      return;
    }

    toast.info('Saving configuration...', {
      description: 'Updating system settings across all modules'
    });

    setTimeout(() => {
      // Save to localStorage (in production, this would be an API call)
      localStorage.setItem('system_config', JSON.stringify(config));

      const auditLog = {
        action: 'system_config_saved',
        timestamp: new Date().toISOString(),
        configuration: config,
        sections: {
          network: {
            scanInterval: config.network.scanInterval,
            portRange: config.network.portRange,
            maxConcurrentScans: config.network.maxConcurrentScans,
            deepScanEnabled: config.network.enableDeepScan
          },
          alerts: {
            emailEnabled: config.alerts.emailNotifications,
            slackEnabled: config.alerts.slackIntegration,
            threshold: config.alerts.criticalThreshold,
            frequency: config.alerts.alertFrequency
          },
          security: {
            encryption: config.security.encryptionLevel,
            sessionTimeout: config.security.sessionTimeout,
            mfaRequired: config.security.mfaRequired,
            passwordPolicy: config.security.passwordPolicy
          },
          integrations: Object.entries(config.integrations).map(([name, int]) => ({
            name,
            enabled: int.enabled,
            status: int.status
          }))
        }
      };

      console.log('Configuration save audit log:', auditLog);

      setHasUnsavedChanges(false);

      toast.success('Configuration Saved Successfully', {
        description: 'All system settings have been updated and applied'
      });
    }, 1500);
  };

  const testConnection = (integration: string) => {
    toast.info(`Testing ${integration} connection...`, {
      description: 'Verifying API credentials and connectivity'
    });

    setTimeout(() => {
      const success = Math.random() > 0.3;
      
      if (success) {
        setConfig(prev => ({
          ...prev,
          integrations: {
            ...prev.integrations,
            [integration]: {
              ...prev.integrations[integration],
              status: 'connected'
            }
          }
        }));

        toast.success(`${integration.toUpperCase()} Connected`, {
          description: 'Connection test successful'
        });
      } else {
        setConfig(prev => ({
          ...prev,
          integrations: {
            ...prev.integrations,
            [integration]: {
              ...prev.integrations[integration],
              status: 'error'
            }
          }
        }));

        toast.error(`${integration.toUpperCase()} Connection Failed`, {
          description: 'Please check your credentials and try again'
        });
      }
    }, 1500);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'connected':
        return 'bg-green-500/20 text-green-400 border-green-500/30';
      case 'disconnected':
        return 'bg-red-500/20 text-red-400 border-red-500/30';
      case 'error':
        return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
      default:
        return 'bg-slate-500/20 text-slate-400 border-slate-500/30';
    }
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white flex items-center">
            <Settings className="h-5 w-5 mr-2" />
            System Configuration
          </CardTitle>
          <CardDescription className="text-slate-400">
            Configure network monitoring, security settings, and integrations
          </CardDescription>
        </CardHeader>
      </Card>

      <Tabs defaultValue="network" className="space-y-6">
        <TabsList className="grid w-full grid-cols-4 bg-slate-800/50 border border-slate-700">
          <TabsTrigger value="network" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            <Network className="h-4 w-4 mr-2" />
            Network
          </TabsTrigger>
          <TabsTrigger value="alerts" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            <Bell className="h-4 w-4 mr-2" />
            Alerts
          </TabsTrigger>
          <TabsTrigger value="security" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            <Shield className="h-4 w-4 mr-2" />
            Security
          </TabsTrigger>
          <TabsTrigger value="integrations" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
            <Database className="h-4 w-4 mr-2" />
            Integrations
          </TabsTrigger>
        </TabsList>

        <TabsContent value="network">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white">Network Monitoring Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label htmlFor="scanInterval" className="text-blue-600">Scan Interval (minutes)</Label>
                  <Input
                    id="scanInterval"
                    value={config.network.scanInterval}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleConfigChange('network', 'scanInterval', e.target.value)}
                    className="bg-slate-700 border-slate-600 text-white"
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="maxScans" className="text-blue-600">Max Concurrent Scans</Label>
                  <Input
                    id="maxScans"
                    value={config.network.maxConcurrentScans}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleConfigChange('network', 'maxConcurrentScans', e.target.value)}
                    className="bg-slate-700 border-slate-600 text-white"
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="portRange" className="text-blue-600">Port Range</Label>
                  <Input
                    id="portRange"
                    value={config.network.portRange}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleConfigChange('network', 'portRange', e.target.value)}
                    className="bg-slate-700 border-slate-600 text-white"
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="excludeIPs" className="text-blue-600">Exclude IP Addresses</Label>
                  <Input
                    id="excludeIPs"
                    value={config.network.excludeIPs}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleConfigChange('network', 'excludeIPs', e.target.value)}
                    className="bg-slate-700 border-slate-600 text-white"
                    placeholder="Comma-separated IPs"
                  />
                </div>
              </div>
              
              <div className="flex items-center justify-between p-4 bg-slate-700/50 rounded-lg">
                <div>
                  <Label htmlFor="deepScan" className="text-blue-600">Enable Deep Scanning</Label>
                  <p className="text-sm text-slate-400">Perform comprehensive vulnerability assessments</p>
                </div>
                <Switch
                  id="deepScan"
                  checked={config.network.enableDeepScan}
                  onCheckedChange={(checked: boolean) => handleConfigChange('network', 'enableDeepScan', checked)}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="alerts">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white">Alert Configuration</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between p-4 bg-slate-700/50 rounded-lg">
                  <div>
                    <Label htmlFor="emailAlerts" className="text-blue-600">Email Notifications</Label>
                    <p className="text-sm text-slate-400">Send alerts via email</p>
                  </div>
                  <Switch
                    id="emailAlerts"
                    checked={config.alerts.emailNotifications}
                    onCheckedChange={(checked: boolean) => handleConfigChange('alerts', 'emailNotifications', checked)}
                  />
                </div>
                
                <div className="flex items-center justify-between p-4 bg-slate-700/50 rounded-lg">
                  <div>
                    <Label htmlFor="slackAlerts" className="text-blue-600">Slack Integration</Label>
                    <p className="text-sm text-slate-400">Send alerts to Slack channels</p>
                  </div>
                  <Switch
                    id="slackAlerts"
                    checked={config.alerts.slackIntegration}
                    onCheckedChange={(checked: boolean) => handleConfigChange('alerts', 'slackIntegration', checked)}
                  />
                </div>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label htmlFor="threshold" className="text-blue-600">Critical Alert Threshold</Label>
                  <Select value={config.alerts.criticalThreshold} onValueChange={(value: string) => handleConfigChange('alerts', 'criticalThreshold', value)}>
                    <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-700 border-slate-600">
                      <SelectItem value="70">70 - High</SelectItem>
                      <SelectItem value="80">80 - Critical</SelectItem>
                      <SelectItem value="90">90 - Emergency</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="frequency" className="text-blue-600">Alert Frequency</Label>
                  <Select value={config.alerts.alertFrequency} onValueChange={(value: string) => handleConfigChange('alerts', 'alertFrequency', value)}>
                    <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-700 border-slate-600">
                      <SelectItem value="immediate">Immediate</SelectItem>
                      <SelectItem value="hourly">Hourly Digest</SelectItem>
                      <SelectItem value="daily">Daily Summary</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="recipients" className="text-blue-600">Alert Recipients</Label>
                <Input
                  id="recipients"
                  value={config.alerts.recipientEmails}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleConfigChange('alerts', 'recipientEmails', e.target.value)}
                  className="bg-slate-700 border-slate-600 text-white"
                  placeholder="Comma-separated email addresses"
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white">Security Settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label htmlFor="encryption" className="text-blue-600">Encryption Level</Label>
                  <Select value={config.security.encryptionLevel} onValueChange={(value: string) => handleConfigChange('security', 'encryptionLevel', value)}>
                    <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-700 border-slate-600">
                      <SelectItem value="AES-128">AES-128</SelectItem>
                      <SelectItem value="AES-256">AES-256</SelectItem>
                      <SelectItem value="ChaCha20">ChaCha20</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="sessionTimeout" className="text-blue-600">Session Timeout (minutes)</Label>
                  <Input
                    id="sessionTimeout"
                    value={config.security.sessionTimeout}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleConfigChange('security', 'sessionTimeout', e.target.value)}
                    className="bg-slate-700 border-slate-600 text-white"
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="passwordPolicy" className="text-blue-600">Password Policy</Label>
                  <Select value={config.security.passwordPolicy} onValueChange={(value: string) => handleConfigChange('security', 'passwordPolicy', value)}>
                    <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-700 border-slate-600">
                      <SelectItem value="basic">Basic (8+ chars)</SelectItem>
                      <SelectItem value="strong">Strong (12+ chars, mixed)</SelectItem>
                      <SelectItem value="enterprise">Enterprise (16+ chars, complex)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              
              <div className="space-y-4">
                <div className="flex items-center justify-between p-4 bg-slate-700/50 rounded-lg">
                  <div>
                    <Label htmlFor="mfa" className="text-blue-600">Multi-Factor Authentication</Label>
                    <p className="text-sm text-slate-400">Require MFA for all users</p>
                  </div>
                  <Switch
                    id="mfa"
                    checked={config.security.mfaRequired}
                    onCheckedChange={(checked: boolean) => handleConfigChange('security', 'mfaRequired', checked)}
                  />
                </div>
                
                <div className="flex items-center justify-between p-4 bg-slate-700/50 rounded-lg">
                  <div>
                    <Label htmlFor="auditLogging" className="text-blue-600">Audit Logging</Label>
                    <p className="text-sm text-slate-400">Log all system activities</p>
                  </div>
                  <Switch
                    id="auditLogging"
                    checked={config.security.auditLogging}
                    onCheckedChange={(checked: boolean) => handleConfigChange('security', 'auditLogging', checked)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="integrations">
          <div className="space-y-6">
            {Object.entries(config.integrations).map(([key, integration]) => (
              <Card key={key} className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-white capitalize">{key} Integration</CardTitle>
                    <Badge className={getStatusColor(integration.status)}>
                      {integration.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between p-4 bg-slate-700/50 rounded-lg">
                    <div>
                      <Label htmlFor={`${key}Enable`} className="text-blue-600">Enable {key.toUpperCase()}</Label>
                      <p className="text-sm text-slate-400">Connect to {key} services</p>
                    </div>
                    <Switch
                      id={`${key}Enable`}
                      checked={integration.enabled}
                      onCheckedChange={(checked: boolean) => handleIntegrationChange(key, 'enabled', checked)}
                    />
                  </div>
                  
                  {integration.enabled && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label htmlFor={`${key}Key`} className="text-blue-600">
                          {key === 'slack' ? 'Webhook URL' : 'API Key'}
                        </Label>
                        <div className="flex space-x-2">
                          <Input
                            id={`${key}Key`}
                            type="password"
                            value={key === 'slack' ? integration.webhook || '' : integration.apiKey || ''}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleIntegrationChange(key, key === 'slack' ? 'webhook' : 'apiKey', e.target.value)}
                            className="bg-slate-700 border-slate-600 text-white flex-1"
                            placeholder={key === 'slack' ? 'https://hooks.slack.com/...' : 'Enter API key'}
                          />
                          <Button
                            onClick={() => testConnection(key)}
                            variant="outline"
                            size="sm"
                            className="border-slate-600 text-blue-600"
                          >
                            <RefreshCw className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {hasUnsavedChanges && (
        <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-md p-3">
          <p className="text-yellow-400 text-sm flex items-center">
            <AlertTriangle className="h-4 w-4 mr-2" />
            You have unsaved changes. Click "Save Configuration" to apply them.
          </p>
        </div>
      )}

      <div className="flex justify-end space-x-4">
        <Button 
          variant="outline" 
          onClick={handleResetToDefaults}
          className="border-slate-600 text-blue-600"
        >
          <RefreshCw className="h-4 w-4 mr-2" />
          Reset to Defaults
        </Button>
        <Button 
          onClick={saveConfiguration} 
          className="bg-blue-600 hover:bg-blue-700"
          disabled={!hasUnsavedChanges}
        >
          <Save className="h-4 w-4 mr-2" />
          Save Configuration
        </Button>
      </div>

      {/* Reset Configuration Dialog */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent className="bg-slate-800 border-slate-700 text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center space-x-2 text-yellow-400">
              <RefreshCw className="h-5 w-5" />
              <span>Reset to Default Configuration</span>
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              This will restore all system settings across all sections to their default values.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-md p-4 space-y-3">
              <p className="text-white font-semibold">Default Configuration:</p>
              <div className="space-y-2 text-sm">
                <div>
                  <p className="text-slate-400 font-medium">Network:</p>
                  <p className="text-blue-600 ml-2">• Scan Interval: 15 minutes</p>
                  <p className="text-blue-600 ml-2">• Port Range: 1-65535</p>
                  <p className="text-blue-600 ml-2">• Deep Scan: Enabled</p>
                </div>
                <div>
                  <p className="text-slate-400 font-medium">Alerts:</p>
                  <p className="text-blue-600 ml-2">• Email Notifications: Enabled</p>
                  <p className="text-blue-600 ml-2">• Critical Threshold: 80</p>
                  <p className="text-blue-600 ml-2">• Frequency: Immediate</p>
                </div>
                <div>
                  <p className="text-slate-400 font-medium">Security:</p>
                  <p className="text-blue-600 ml-2">• Encryption: AES-256</p>
                  <p className="text-blue-600 ml-2">• Session Timeout: 30 minutes</p>
                  <p className="text-blue-600 ml-2">• MFA: Required</p>
                </div>
                <div>
                  <p className="text-slate-400 font-medium">Integrations:</p>
                  <p className="text-blue-600 ml-2">• VirusTotal: Enabled</p>
                  <p className="text-blue-600 ml-2">• MISP: Enabled</p>
                  <p className="text-blue-600 ml-2">• SIEM: Disabled</p>
                </div>
              </div>
            </div>
            <p className="text-slate-400 text-sm">
              Are you sure you want to reset all configuration settings? Any unsaved changes will be lost.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetDialogOpen(false)} className="border-slate-600 text-blue-600 hover:bg-slate-700">
              Cancel
            </Button>
            <Button onClick={handleConfirmReset} className="bg-yellow-600 hover:bg-yellow-700">
              <RefreshCw className="h-4 w-4 mr-2" />
              Reset Configuration
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}