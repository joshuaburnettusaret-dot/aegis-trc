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
  Shield, 
  Key, 
  Users,
  FileText,
  Database
} from 'lucide-react';

interface SecurityRequirementsManagerProps {
  onBack: () => void;
}

export function SecurityRequirementsManager({ onBack }: SecurityRequirementsManagerProps) {
  const [activeTab, setActiveTab] = useState('compliance');
  const [requirements, setRequirements] = useState({
    compliance: {
      sox: false,
      hipaa: false,
      gdpr: false,
      pci: false,
      iso27001: false,
      nist: false
    },
    authentication: {
      mfa: true,
      sso: false,
      ldap: false,
      saml: false,
      oauth: false
    },
    dataProtection: {
      encryption: true,
      backup: true,
      retention: '7years',
      location: 'us-east',
      anonymization: false
    },
    accessControl: {
      rbac: true,
      abac: false,
      privilegedAccess: true,
      sessionTimeout: '30',
      ipWhitelist: false
    }
  });

  const complianceFrameworks = [
    { id: 'sox', name: 'SOX (Sarbanes-Oxley)', description: 'Financial reporting compliance', required: false },
    { id: 'hipaa', name: 'HIPAA', description: 'Healthcare data protection', required: false },
    { id: 'gdpr', name: 'GDPR', description: 'EU data protection regulation', required: false },
    { id: 'pci', name: 'PCI DSS', description: 'Payment card industry standards', required: false },
    { id: 'iso27001', name: 'ISO 27001', description: 'Information security management', required: false },
    { id: 'nist', name: 'NIST Cybersecurity Framework', description: 'US government security standards', required: false }
  ];

  const authenticationMethods = [
    { id: 'mfa', name: 'Multi-Factor Authentication', description: 'Required for all users', required: true },
    { id: 'sso', name: 'Single Sign-On (SSO)', description: 'Enterprise identity integration', required: false },
    { id: 'ldap', name: 'LDAP Integration', description: 'Active Directory connection', required: false },
    { id: 'saml', name: 'SAML 2.0', description: 'Security assertion markup language', required: false },
    { id: 'oauth', name: 'OAuth 2.0', description: 'Third-party authentication', required: false }
  ];

  const handleComplianceChange = (framework: string, checked: boolean) => {
    setRequirements(prev => ({
      ...prev,
      compliance: {
        ...prev.compliance,
        [framework]: checked
      }
    }));
  };

  const handleAuthChange = (method: string, checked: boolean) => {
    setRequirements(prev => ({
      ...prev,
      authentication: {
        ...prev.authentication,
        [method]: checked
      }
    }));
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
              <h1 className="text-4xl font-bold text-white mb-2">Security Requirements Configuration</h1>
              <p className="text-blue-200">Define security policies and compliance requirements for customer onboarding</p>
            </div>
            <div className="flex items-center space-x-3">
              <Badge className="bg-blue-600 text-white">
                <Shield className="h-3 w-3 mr-1" />
                Security Manager
              </Badge>
            </div>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-4 bg-slate-800/50 border border-slate-700">
            <TabsTrigger value="compliance" className="text-white data-[state=active]:bg-blue-600">
              <FileText className="h-4 w-4 mr-2" />
              Compliance
            </TabsTrigger>
            <TabsTrigger value="authentication" className="text-white data-[state=active]:bg-blue-600">
              <Key className="h-4 w-4 mr-2" />
              Authentication
            </TabsTrigger>
            <TabsTrigger value="dataprotection" className="text-white data-[state=active]:bg-blue-600">
              <Database className="h-4 w-4 mr-2" />
              Data Protection
            </TabsTrigger>
            <TabsTrigger value="accesscontrol" className="text-white data-[state=active]:bg-blue-600">
              <Users className="h-4 w-4 mr-2" />
              Access Control
            </TabsTrigger>
          </TabsList>

          <TabsContent value="compliance" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Compliance Frameworks</CardTitle>
                <CardDescription className="text-blue-600">Select required compliance standards for customer environments</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {complianceFrameworks.map((framework) => (
                  <div key={framework.id} className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                    <div className="flex items-center space-x-4">
                      <Checkbox
                        checked={requirements.compliance[framework.id as keyof typeof requirements.compliance]}
                        onCheckedChange={(checked) => handleComplianceChange(framework.id, checked as boolean)}
                      />
                      <div>
                        <h4 className="font-medium text-white">{framework.name}</h4>
                        <p className="text-sm text-blue-600">{framework.description}</p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      {framework.required && (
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

          <TabsContent value="authentication" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Authentication Methods</CardTitle>
                <CardDescription className="text-blue-600">Configure authentication and identity management options</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {authenticationMethods.map((method) => (
                  <div key={method.id} className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                    <div className="flex items-center space-x-4">
                      <Checkbox
                        checked={requirements.authentication[method.id as keyof typeof requirements.authentication]}
                        onCheckedChange={(checked) => handleAuthChange(method.id, checked as boolean)}
                        disabled={method.required}
                      />
                      <div>
                        <h4 className="font-medium text-white">{method.name}</h4>
                        <p className="text-sm text-blue-600">{method.description}</p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      {method.required && (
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

          <TabsContent value="dataprotection" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Encryption & Security</CardTitle>
                  <CardDescription className="text-blue-600">Data encryption and security settings</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Data Encryption</Label>
                    <Checkbox checked={requirements.dataProtection.encryption} disabled />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Automated Backups</Label>
                    <Checkbox checked={requirements.dataProtection.backup} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Data Anonymization</Label>
                    <Checkbox checked={requirements.dataProtection.anonymization} />
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Data Governance</CardTitle>
                  <CardDescription className="text-blue-600">Retention and location policies</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label className="text-blue-600">Data Retention Period</Label>
                    <Input
                      value={requirements.dataProtection.retention}
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="e.g., 7years, 10years"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Data Location</Label>
                    <Input
                      value={requirements.dataProtection.location}
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="e.g., us-east, eu-west"
                    />
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="accesscontrol" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Access Control Models</CardTitle>
                  <CardDescription className="text-blue-600">Define user access and permission models</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Role-Based Access Control (RBAC)</Label>
                    <Checkbox checked={requirements.accessControl.rbac} disabled />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Attribute-Based Access Control (ABAC)</Label>
                    <Checkbox checked={requirements.accessControl.abac} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-white">Privileged Access Management</Label>
                    <Checkbox checked={requirements.accessControl.privilegedAccess} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label className="text-white">IP Address Whitelisting</Label>
                    <Checkbox checked={requirements.accessControl.ipWhitelist} />
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Session Management</CardTitle>
                  <CardDescription className="text-blue-600">Configure session security policies</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <Label className="text-blue-600">Session Timeout (minutes)</Label>
                    <Input
                      value={requirements.accessControl.sessionTimeout}
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="30"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Maximum Concurrent Sessions</Label>
                    <Input
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="3"
                    />
                  </div>
                  <div>
                    <Label className="text-blue-600">Password Policy</Label>
                    <Textarea
                      className="bg-slate-700/50 border-slate-600 text-white mt-1"
                      placeholder="Define password complexity requirements..."
                    />
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>

        <div className="mt-8 flex justify-end space-x-4">
          <Button variant="outline" className="text-blue-600 border-slate-600">
            Save as Template
          </Button>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white">
            Apply Configuration
          </Button>
        </div>
      </div>
    </div>
  );
}