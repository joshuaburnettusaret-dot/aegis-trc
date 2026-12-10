import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { 
  ArrowLeft,
  CheckCircle, 
  Clock, 
  AlertTriangle, 
  FileText,
  Send,
  Eye,
  Download,
  User,
  Building,
  Shield,
  Settings,
  Calendar,
  DollarSign
} from 'lucide-react';

interface ReviewSubmitManagerProps {
  onBack: () => void;
}

export function ReviewSubmitManager({ onBack }: ReviewSubmitManagerProps) {
  const [activeTab, setActiveTab] = useState('summary');
  const [reviewNotes, setReviewNotes] = useState('');

  // Mock onboarding data
  const onboardingData = {
    customer: {
      companyName: 'TechCorp Solutions Inc.',
      contactName: 'John Smith',
      email: 'john.smith@techcorp.com',
      phone: '+1 (555) 123-4567',
      industry: 'Financial Services',
      employees: '500-1000',
      submissionDate: '2024-01-25'
    },
    plan: {
      selected: 'Enterprise',
      monthlyPrice: '$3,500',
      yearlyPrice: '$35,700',
      billingCycle: 'Annual',
      startDate: '2024-02-01'
    },
    security: {
      compliance: ['SOX', 'PCI DSS', 'ISO 27001'],
      authentication: ['MFA', 'SSO', 'SAML'],
      dataProtection: 'US-East region, 7-year retention',
      accessControl: 'RBAC with privileged access management'
    },
    services: {
      core: ['Risk Assessment Engine', 'Compliance Monitoring'],
      additional: ['Threat Intelligence', 'Incident Response'],
      integrations: ['Splunk SIEM', 'REST API'],
      monitoring: 'Real-time with advanced analytics'
    }
  };

  const approvalSteps = [
    { id: 'technical', name: 'Technical Review', status: 'completed', reviewer: 'Alex Johnson', date: '2024-01-25' },
    { id: 'security', name: 'Security Assessment', status: 'completed', reviewer: 'Sarah Wilson', date: '2024-01-25' },
    { id: 'compliance', name: 'Compliance Check', status: 'in-progress', reviewer: 'Mike Chen', date: null },
    { id: 'commercial', name: 'Commercial Approval', status: 'pending', reviewer: 'Lisa Rodriguez', date: null },
    { id: 'final', name: 'Final Approval', status: 'pending', reviewer: 'David Kim', date: null }
  ];

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return 'bg-green-600';
      case 'in-progress': return 'bg-yellow-600';
      case 'pending': return 'bg-gray-600';
      case 'rejected': return 'bg-red-600';
      default: return 'bg-gray-600';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed': return <CheckCircle className="h-4 w-4" />;
      case 'in-progress': return <Clock className="h-4 w-4" />;
      case 'pending': return <Clock className="h-4 w-4" />;
      case 'rejected': return <AlertTriangle className="h-4 w-4" />;
      default: return <Clock className="h-4 w-4" />;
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
              <h1 className="text-4xl font-bold text-white mb-2">Review & Submit Manager</h1>
              <p className="text-blue-200">Review customer onboarding submissions and manage approval workflows</p>
            </div>
            <div className="flex items-center space-x-3">
              <Badge className="bg-gray-600 text-white">
                <Clock className="h-3 w-3 mr-1" />
                Pending Review
              </Badge>
            </div>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-4 bg-slate-800/50 border border-slate-700">
            <TabsTrigger value="summary" className="text-white data-[state=active]:bg-blue-600">
              <Eye className="h-4 w-4 mr-2" />
              Summary
            </TabsTrigger>
            <TabsTrigger value="approval" className="text-white data-[state=active]:bg-blue-600">
              <CheckCircle className="h-4 w-4 mr-2" />
              Approval Workflow
            </TabsTrigger>
            <TabsTrigger value="documents" className="text-white data-[state=active]:bg-blue-600">
              <FileText className="h-4 w-4 mr-2" />
              Documents
            </TabsTrigger>
            <TabsTrigger value="actions" className="text-white data-[state=active]:bg-blue-600">
              <Send className="h-4 w-4 mr-2" />
              Actions
            </TabsTrigger>
          </TabsList>

          <TabsContent value="summary" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white flex items-center">
                    <Building className="h-5 w-5 mr-2" />
                    Customer Information
                  </CardTitle>
                  <CardDescription className="text-blue-600">Basic company and contact details</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex justify-between">
                    <span className="text-blue-600">Company:</span>
                    <span className="text-white font-medium">{onboardingData.customer.companyName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-600">Contact:</span>
                    <span className="text-white">{onboardingData.customer.contactName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-600">Email:</span>
                    <span className="text-white">{onboardingData.customer.email}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-600">Industry:</span>
                    <span className="text-white">{onboardingData.customer.industry}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-600">Employees:</span>
                    <span className="text-white">{onboardingData.customer.employees}</span>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white flex items-center">
                    <DollarSign className="h-5 w-5 mr-2" />
                    Subscription Plan
                  </CardTitle>
                  <CardDescription className="text-blue-600">Selected plan and billing information</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex justify-between">
                    <span className="text-blue-600">Plan:</span>
                    <Badge className="bg-orange-600 text-white">{onboardingData.plan.selected}</Badge>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-600">Monthly:</span>
                    <span className="text-white font-medium">{onboardingData.plan.monthlyPrice}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-600">Annual:</span>
                    <span className="text-white font-medium">{onboardingData.plan.yearlyPrice}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-600">Billing:</span>
                    <span className="text-white">{onboardingData.plan.billingCycle}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-600">Start Date:</span>
                    <span className="text-white">{onboardingData.plan.startDate}</span>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white flex items-center">
                    <Shield className="h-5 w-5 mr-2" />
                    Security Requirements
                  </CardTitle>
                  <CardDescription className="text-blue-600">Compliance and security configuration</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div>
                    <span className="text-blue-600">Compliance:</span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {onboardingData.security.compliance.map((framework) => (
                        <Badge key={framework} variant="outline" className="text-xs text-blue-600">
                          {framework}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-blue-600">Authentication:</span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {onboardingData.security.authentication.map((method) => (
                        <Badge key={method} variant="outline" className="text-xs text-blue-600">
                          {method}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-blue-600">Data Protection:</span>
                    <p className="text-white text-sm mt-1">{onboardingData.security.dataProtection}</p>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white flex items-center">
                    <Settings className="h-5 w-5 mr-2" />
                    Service Configuration
                  </CardTitle>
                  <CardDescription className="text-blue-600">Selected services and integrations</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div>
                    <span className="text-blue-600">Core Services:</span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {onboardingData.services.core.map((service) => (
                        <Badge key={service} className="bg-blue-600 text-white text-xs">
                          {service}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-blue-600">Additional:</span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {onboardingData.services.additional.map((service) => (
                        <Badge key={service} className="bg-purple-600 text-white text-xs">
                          {service}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-blue-600">Integrations:</span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {onboardingData.services.integrations.map((integration) => (
                        <Badge key={integration} variant="outline" className="text-xs text-blue-600">
                          {integration}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="approval" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Approval Workflow</CardTitle>
                <CardDescription className="text-blue-600">Track the approval process through all required stages</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {approvalSteps.map((step) => (
                  <div key={step.id} className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                    <div className="flex items-center space-x-4">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center ${getStatusColor(step.status)}`}>
                        {getStatusIcon(step.status)}
                      </div>
                      <div>
                        <h4 className="font-medium text-white">{step.name}</h4>
                        <p className="text-sm text-blue-600">Reviewer: {step.reviewer}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <Badge className={`${getStatusColor(step.status)} text-white text-xs mb-1`}>
                        {step.status.replace('-', ' ')}
                      </Badge>
                      {step.date && (
                        <p className="text-xs text-slate-400">{step.date}</p>
                      )}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Review Notes</CardTitle>
                <CardDescription className="text-blue-600">Add notes and comments for the approval process</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Textarea
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Add review notes, feedback, or requirements..."
                  className="bg-slate-700/50 border-slate-600 text-white min-h-[120px]"
                />
                <div className="flex space-x-2">
                  <Button className="bg-green-600 hover:bg-green-700 text-white">
                    Approve
                  </Button>
                  <Button className="bg-red-600 hover:bg-red-700 text-white">
                    Reject
                  </Button>
                  <Button variant="outline" className="text-blue-600 border-slate-600">
                    Request Changes
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="documents" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Generated Documents</CardTitle>
                <CardDescription className="text-blue-600">Download and review onboarding documentation</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                  <div className="flex items-center space-x-4">
                    <FileText className="h-8 w-8 text-blue-400" />
                    <div>
                      <h4 className="font-medium text-white">Service Agreement</h4>
                      <p className="text-sm text-blue-600">Master service agreement and terms</p>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="text-blue-600 border-slate-600">
                    <Download className="h-4 w-4 mr-2" />
                    Download
                  </Button>
                </div>

                <div className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                  <div className="flex items-center space-x-4">
                    <FileText className="h-8 w-8 text-green-400" />
                    <div>
                      <h4 className="font-medium text-white">Security Configuration</h4>
                      <p className="text-sm text-blue-600">Security requirements and compliance settings</p>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="text-blue-600 border-slate-600">
                    <Download className="h-4 w-4 mr-2" />
                    Download
                  </Button>
                </div>

                <div className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                  <div className="flex items-center space-x-4">
                    <FileText className="h-8 w-8 text-purple-400" />
                    <div>
                      <h4 className="font-medium text-white">Implementation Plan</h4>
                      <p className="text-sm text-blue-600">Deployment timeline and milestones</p>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="text-blue-600 border-slate-600">
                    <Download className="h-4 w-4 mr-2" />
                    Download
                  </Button>
                </div>

                <div className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                  <div className="flex items-center space-x-4">
                    <FileText className="h-8 w-8 text-orange-400" />
                    <div>
                      <h4 className="font-medium text-white">Invoice & Billing</h4>
                      <p className="text-sm text-blue-600">Subscription details and billing information</p>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="text-blue-600 border-slate-600">
                    <Download className="h-4 w-4 mr-2" />
                    Download
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="actions" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Customer Communications</CardTitle>
                  <CardDescription className="text-blue-600">Send notifications and updates to customer</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Button className="w-full bg-blue-600 hover:bg-blue-700 text-white">
                    <Send className="h-4 w-4 mr-2" />
                    Send Welcome Email
                  </Button>
                  <Button variant="outline" className="w-full text-blue-600 border-slate-600">
                    <Calendar className="h-4 w-4 mr-2" />
                    Schedule Kickoff Meeting
                  </Button>
                  <Button variant="outline" className="w-full text-blue-600 border-slate-600">
                    <User className="h-4 w-4 mr-2" />
                    Assign Account Manager
                  </Button>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">System Actions</CardTitle>
                  <CardDescription className="text-blue-600">Provision services and configure systems</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Button className="w-full bg-green-600 hover:bg-green-700 text-white">
                    <Settings className="h-4 w-4 mr-2" />
                    Provision Services
                  </Button>
                  <Button variant="outline" className="w-full text-blue-600 border-slate-600">
                    <Shield className="h-4 w-4 mr-2" />
                    Deploy Security Config
                  </Button>
                  <Button variant="outline" className="w-full text-blue-600 border-slate-600">
                    <User className="h-4 w-4 mr-2" />
                    Create User Accounts
                  </Button>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>

        <div className="mt-8 flex justify-end space-x-4">
          <Button variant="outline" className="text-blue-600 border-slate-600">
            Save Progress
          </Button>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white">
            Complete Onboarding
          </Button>
        </div>
      </div>
    </div>
  );
}