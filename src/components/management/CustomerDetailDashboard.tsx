import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { format } from 'date-fns';
import { CalendarIcon, Loader2, Key, FileText, Globe, Eye, EyeOff } from 'lucide-react';
import { 
  ArrowLeft,
  User,
  Building,
  Mail,
  Phone,
  CreditCard,
  Shield,
  Settings,
  Bell,
  Download,
  Edit,
  Trash2,
  Plus,
  CheckCircle,
  AlertTriangle
} from 'lucide-react';

interface Customer {
  id: number;
  name: string;
  status: string;
  plan: string;
  joinDate: string;
}

interface CustomerDetailDashboardProps {
  customer: Customer;
  onBack: () => void;
}

export function CustomerDetailDashboard({ customer, onBack }: CustomerDetailDashboardProps) {
  const [activeTab, setActiveTab] = useState('overview');
  const [isUpgradeDialogOpen, setIsUpgradeDialogOpen] = useState(false);
  const [isScheduleDialogOpen, setIsScheduleDialogOpen] = useState(false);
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [isModifyDialogOpen, setIsModifyDialogOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState('');
  const [selectedDate, setSelectedDate] = useState<Date>();
  const [cancelReason, setCancelReason] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [processComplete, setProcessComplete] = useState(false);
  const [processMessage, setProcessMessage] = useState('');

  // Settings dialog states
  const [isEmailNotificationsOpen, setIsEmailNotificationsOpen] = useState(false);
  const [isSecurityAlertsOpen, setIsSecurityAlertsOpen] = useState(false);
  const [isApiAccessOpen, setIsApiAccessOpen] = useState(false);
  const [isDataRetentionOpen, setIsDataRetentionOpen] = useState(false);
  const [isTwoFactorOpen, setIsTwoFactorOpen] = useState(false);
  const [isIpWhitelistOpen, setIsIpWhitelistOpen] = useState(false);
  const [isComplianceReportsOpen, setIsComplianceReportsOpen] = useState(false);
  const [isAuditLogsOpen, setIsAuditLogsOpen] = useState(false);
  const [isSaveContactOpen, setIsSaveContactOpen] = useState(false);

  // Settings form states
  const [emailSettings, setEmailSettings] = useState({
    billing: true,
    security: true,
    marketing: false,
    frequency: 'immediate'
  });
  const [securitySettings, setSecuritySettings] = useState({
    loginAlerts: true,
    suspiciousActivity: true,
    dataBreaches: true,
    threshold: 'medium'
  });
  const [apiKeys, setApiKeys] = useState([
    { id: 1, name: 'Production API', key: 'sk_prod_***************', created: '2024-01-15', lastUsed: '2024-01-25' },
    { id: 2, name: 'Development API', key: 'sk_dev_***************', created: '2024-01-10', lastUsed: '2024-01-24' }
  ]);
  const [dataRetentionSettings, setDataRetentionSettings] = useState({
    logs: '90',
    analytics: '365',
    backups: '2555', // 7 years
    compliance: 'gdpr'
  });
  const [ipWhitelist, setIpWhitelist] = useState([
    { id: 1, ip: '192.168.1.100', description: 'Office Network', added: '2024-01-15' },
    { id: 2, ip: '10.0.0.50', description: 'VPN Gateway', added: '2024-01-20' }
  ]);
  const [contactInfo, setContactInfo] = useState({
    name: 'John Smith',
    email: 'contact@techcorp.com',
    phone: '+1 (555) 123-4567',
    title: 'IT Director'
  });
  const [showApiKey, setShowApiKey] = useState<number | null>(null);
  const [newApiKeyName, setNewApiKeyName] = useState('');
  const [newIpAddress, setNewIpAddress] = useState('');
  const [newIpDescription, setNewIpDescription] = useState('');

  // Mock detailed customer data
  const customerDetails = {
    ...customer,
    email: 'contact@techcorp.com',
    phone: '+1 (555) 123-4567',
    address: '123 Business Ave, Tech City, TC 12345',
    contactPerson: 'John Smith',
    title: 'IT Director',
    employees: 250,
    industry: 'Technology',
    subscription: {
      plan: customer.plan,
      status: customer.status,
      startDate: customer.joinDate,
      nextBilling: '2024-02-15',
      amount: '$3,500/month',
      features: ['Advanced Threat Detection', 'Real-time Monitoring', '24/7 Support', 'Custom Integrations']
    },
    usage: {
      endpoints: 180,
      alerts: 23,
      incidents: 2,
      uptime: '99.8%'
    }
  };

  const availablePlans = [
    { id: 'essential', name: 'Essential', price: '$499/month', features: ['Basic Protection', 'Email Support'] },
    { id: 'professional', name: 'Professional', price: '$1,499/month', features: ['Advanced Protection', 'Priority Support', 'API Access'] },
    { id: 'enterprise', name: 'Enterprise', price: '$3,500/month', features: ['Full Protection Suite', '24/7 Support', 'Custom Integrations'] },
    { id: 'enterprise-plus', name: 'Enterprise+ (Managed)', price: '$7,000/month', features: ['Managed Service', 'Dedicated Support', 'Custom Development'] },
    { id: 'oem', name: 'OEM / Partner API', price: '$50,000/year', features: ['White Label', 'Full API Access', 'Partner Support'] }
  ];

  const handleUpgradePlan = async () => {
    if (!selectedPlan) return;
    
    setIsProcessing(true);
    
    // Simulate API call
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const plan = availablePlans.find(p => p.id === selectedPlan);
    setProcessMessage(`Successfully upgraded ${customer.name} to ${plan?.name} plan. New billing will start on ${customerDetails.subscription.nextBilling}.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    // Auto close after 3 seconds
    setTimeout(() => {
      setIsUpgradeDialogOpen(false);
      setProcessComplete(false);
      setSelectedPlan('');
    }, 3000);
  };

  const handleScheduleChange = async () => {
    if (!selectedDate || !selectedPlan) return;
    
    setIsProcessing(true);
    
    // Simulate API call
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const plan = availablePlans.find(p => p.id === selectedPlan);
    setProcessMessage(`Plan change scheduled successfully! ${customer.name} will be moved to ${plan?.name} plan on ${format(selectedDate, 'PPP')}.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    // Auto close after 3 seconds
    setTimeout(() => {
      setIsScheduleDialogOpen(false);
      setProcessComplete(false);
      setSelectedPlan('');
      setSelectedDate(undefined);
    }, 3000);
  };

  const handleCancelSubscription = async () => {
    if (!cancelReason.trim()) return;
    
    setIsProcessing(true);
    
    // Simulate API call
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    setProcessMessage(`Subscription cancelled successfully. ${customer.name} will retain access until ${customerDetails.subscription.nextBilling}. Cancellation reason: ${cancelReason}`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    // Auto close after 3 seconds
    setTimeout(() => {
      setIsCancelDialogOpen(false);
      setProcessComplete(false);
      setCancelReason('');
    }, 3000);
  };

  const handleExportBilling = async () => {
    setIsExporting(true);
    
    // Simulate data preparation
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    const billingData = {
      customerName: customer.name,
      customerId: customer.id,
      plan: customer.plan,
      exportDate: new Date().toISOString(),
      billingHistory: [
        { date: '2024-01-01', amount: '$3,500', status: 'Paid', invoice: 'INV-2024-001' },
        { date: '2023-12-01', amount: '$3,500', status: 'Paid', invoice: 'INV-2023-012' },
        { date: '2023-11-01', amount: '$3,500', status: 'Paid', invoice: 'INV-2023-011' },
        { date: '2023-10-01', amount: '$3,500', status: 'Paid', invoice: 'INV-2023-010' },
        { date: '2023-09-01', amount: '$3,500', status: 'Paid', invoice: 'INV-2023-009' }
      ],
      summary: {
        totalPaid: '$17,500',
        averageMonthly: '$3,500',
        paymentMethod: 'Corporate Credit Card',
        nextBilling: customerDetails.subscription.nextBilling
      }
    };
    
    // Create and download file
    const dataStr = JSON.stringify(billingData, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `billing-export-${customer.name.replace(/\s+/g, '-')}-${customer.id}-${format(new Date(), 'yyyy-MM-dd')}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    setIsExporting(false);
  };

  const handleModifyPlan = async () => {
    if (!selectedPlan) return;
    
    setIsProcessing(true);
    
    // Simulate API call
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const plan = availablePlans.find(p => p.id === selectedPlan);
    setProcessMessage(`Plan modification completed! ${customer.name} has been moved to ${plan?.name} plan. Changes are effective immediately.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    // Auto close after 3 seconds
    setTimeout(() => {
      setIsModifyDialogOpen(false);
      setProcessComplete(false);
      setSelectedPlan('');
    }, 3000);
  };

  // Settings handlers
  const handleEmailNotifications = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    setProcessMessage(`Email notification preferences updated successfully for ${customer.name}.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsEmailNotificationsOpen(false);
      setProcessComplete(false);
    }, 2000);
  };

  const handleSecurityAlerts = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    setProcessMessage(`Security alert settings configured successfully for ${customer.name}.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsSecurityAlertsOpen(false);
      setProcessComplete(false);
    }, 2000);
  };

  const handleGenerateApiKey = async () => {
    if (!newApiKeyName.trim()) return;
    
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    const newKey = {
      id: apiKeys.length + 1,
      name: newApiKeyName,
      key: `sk_${newApiKeyName.toLowerCase().replace(/\s+/g, '_')}_${Math.random().toString(36).substring(2, 15)}`,
      created: format(new Date(), 'yyyy-MM-dd'),
      lastUsed: 'Never'
    };
    
    setApiKeys([...apiKeys, newKey]);
    setNewApiKeyName('');
    setProcessMessage(`New API key "${newApiKeyName}" generated successfully.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setProcessComplete(false);
    }, 2000);
  };

  const handleRevokeApiKey = async (keyId: number) => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    setApiKeys(apiKeys.filter(key => key.id !== keyId));
    setProcessMessage(`API key revoked successfully.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setProcessComplete(false);
    }, 2000);
  };

  const handleDataRetention = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    setProcessMessage(`Data retention policies updated successfully for ${customer.name}.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsDataRetentionOpen(false);
      setProcessComplete(false);
    }, 2000);
  };

  const handleEnableTwoFactor = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 2000));
    setProcessMessage(`Two-Factor Authentication enabled successfully for ${customer.name}. Setup instructions sent via email.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsTwoFactorOpen(false);
      setProcessComplete(false);
    }, 3000);
  };

  const handleAddIpAddress = async () => {
    if (!newIpAddress.trim() || !newIpDescription.trim()) return;
    
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    const newIp = {
      id: ipWhitelist.length + 1,
      ip: newIpAddress,
      description: newIpDescription,
      added: format(new Date(), 'yyyy-MM-dd')
    };
    
    setIpWhitelist([...ipWhitelist, newIp]);
    setNewIpAddress('');
    setNewIpDescription('');
    setProcessMessage(`IP address ${newIpAddress} added to whitelist successfully.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setProcessComplete(false);
    }, 2000);
  };

  const handleRemoveIpAddress = async (ipId: number) => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    setIpWhitelist(ipWhitelist.filter(ip => ip.id !== ipId));
    setProcessMessage(`IP address removed from whitelist successfully.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setProcessComplete(false);
    }, 2000);
  };

  const handleGenerateComplianceReport = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const reportData = {
      customerName: customer.name,
      customerId: customer.id,
      reportDate: new Date().toISOString(),
      complianceStatus: 'Compliant',
      dataProcessing: {
        gdprCompliant: true,
        ccpaCompliant: true,
        dataRetentionPolicies: 'Active',
        encryptionStandards: 'AES-256'
      },
      securityMeasures: {
        twoFactorAuth: 'Enabled',
        ipWhitelisting: 'Active',
        auditLogging: 'Comprehensive',
        accessControls: 'Role-based'
      },
      recommendations: [
        'Continue regular security audits',
        'Update data retention policies annually',
        'Review access permissions quarterly'
      ]
    };
    
    const dataStr = JSON.stringify(reportData, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `compliance-report-${customer.name.replace(/\s+/g, '-')}-${customer.id}-${format(new Date(), 'yyyy-MM-dd')}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    setProcessMessage(`Compliance report generated and downloaded successfully.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsComplianceReportsOpen(false);
      setProcessComplete(false);
    }, 3000);
  };

  const handleViewAuditLogs = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    const auditData = {
      customerName: customer.name,
      customerId: customer.id,
      exportDate: new Date().toISOString(),
      logs: [
        { timestamp: '2024-01-25 14:32:15', action: 'Login', user: 'john.smith@techcorp.com', ip: '192.168.1.100', result: 'Success' },
        { timestamp: '2024-01-25 14:30:22', action: 'API Key Access', user: 'system', ip: '10.0.0.50', result: 'Success' },
        { timestamp: '2024-01-25 12:15:33', action: 'Settings Update', user: 'john.smith@techcorp.com', ip: '192.168.1.100', result: 'Success' },
        { timestamp: '2024-01-25 10:45:11', action: 'Data Export', user: 'jane.doe@techcorp.com', ip: '192.168.1.101', result: 'Success' },
        { timestamp: '2024-01-24 16:22:44', action: 'Login Attempt', user: 'unknown', ip: '203.0.113.1', result: 'Failed' }
      ],
      summary: {
        totalEvents: 156,
        successfulActions: 151,
        failedAttempts: 5,
        uniqueUsers: 3,
        dateRange: 'Last 30 days'
      }
    };
    
    const dataStr = JSON.stringify(auditData, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `audit-logs-${customer.name.replace(/\s+/g, '-')}-${customer.id}-${format(new Date(), 'yyyy-MM-dd')}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    setProcessMessage(`Audit logs exported successfully. ${auditData.logs.length} recent entries downloaded.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsAuditLogsOpen(false);
      setProcessComplete(false);
    }, 3000);
  };

  const handleSaveContactInfo = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    setProcessMessage(`Contact information updated successfully for ${customer.name}.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsSaveContactOpen(false);
      setProcessComplete(false);
    }, 2000);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900">
      <div className="container mx-auto p-6">
        {/* Header */}
        <div className="mb-8 flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <Button 
              onClick={onBack}
              variant="outline"
              size="sm"
              className="text-blue-900 border-slate-600 hover:bg-slate-700"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Customers
            </Button>
            <div>
              <h1 className="text-4xl font-bold text-white">{customer.name}</h1>
              <p className="text-blue-200">Customer Management Dashboard</p>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <Badge 
              variant={customer.status === 'Active' ? 'default' : customer.status === 'Trial' ? 'secondary' : 'outline'}
              className="text-sm"
            >
              {customer.status}
            </Badge>
            <Badge variant="secondary" className="text-sm">
              {customer.plan}
            </Badge>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-4 bg-slate-800/50 border border-slate-700">
            <TabsTrigger value="overview" className="text-white data-[state=active]:bg-blue-600">
              <User className="h-4 w-4 mr-2" />
              Overview
            </TabsTrigger>
            <TabsTrigger value="subscriptions" className="text-white data-[state=active]:bg-blue-600">
              <CreditCard className="h-4 w-4 mr-2" />
              Subscriptions
            </TabsTrigger>
            <TabsTrigger value="usage" className="text-white data-[state=active]:bg-blue-600">
              <Shield className="h-4 w-4 mr-2" />
              Usage & Analytics
            </TabsTrigger>
            <TabsTrigger value="settings" className="text-white data-[state=active]:bg-blue-600">
              <Settings className="h-4 w-4 mr-2" />
              Settings
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white flex items-center">
                    <Building className="h-5 w-5 mr-2 text-blue-400" />
                    Company Information
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <label className="text-sm text-slate-400">Company Name</label>
                    <p className="text-white font-medium">{customerDetails.name}</p>
                  </div>
                  <div>
                    <label className="text-sm text-slate-400">Industry</label>
                    <p className="text-white">{customerDetails.industry}</p>
                  </div>
                  <div>
                    <label className="text-sm text-slate-400">Employees</label>
                    <p className="text-white">{customerDetails.employees}</p>
                  </div>
                  <div>
                    <label className="text-sm text-slate-400">Address</label>
                    <p className="text-white">{customerDetails.address}</p>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white flex items-center">
                    <User className="h-5 w-5 mr-2 text-blue-400" />
                    Primary Contact
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <label className="text-sm text-slate-400">Name</label>
                    <p className="text-white font-medium">{customerDetails.contactPerson}</p>
                  </div>
                  <div>
                    <label className="text-sm text-slate-400">Title</label>
                    <p className="text-white">{customerDetails.title}</p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Mail className="h-4 w-4 text-slate-400" />
                    <p className="text-white">{customerDetails.email}</p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Phone className="h-4 w-4 text-slate-400" />
                    <p className="text-white">{customerDetails.phone}</p>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Current Subscription</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div>
                    <label className="text-sm text-slate-400">Plan</label>
                    <p className="text-white font-medium">{customerDetails.subscription.plan}</p>
                  </div>
                  <div>
                    <label className="text-sm text-slate-400">Status</label>
                    <Badge variant="default" className="mt-1">{customerDetails.subscription.status}</Badge>
                  </div>
                  <div>
                    <label className="text-sm text-slate-400">Monthly Cost</label>
                    <p className="text-white font-medium">{customerDetails.subscription.amount}</p>
                  </div>
                  <div>
                    <label className="text-sm text-slate-400">Next Billing</label>
                    <p className="text-white">{customerDetails.subscription.nextBilling}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="subscriptions" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-white">Subscription Management</CardTitle>
                    <CardDescription className="text-blue-600">Manage customer subscription plans and billing</CardDescription>
                  </div>
                  <div className="flex space-x-2">
                    <Button 
                      variant="outline" 
                      size="sm" 
                      className="text-blue-900 border-slate-600" 
                      onClick={handleExportBilling}
                      disabled={isExporting}
                    >
                      {isExporting ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4 mr-2" />
                      )}
                      {isExporting ? 'Exporting...' : 'Export Billing'}
                    </Button>
                    
                    <Dialog open={isModifyDialogOpen} onOpenChange={setIsModifyDialogOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          <Edit className="h-4 w-4 mr-2" />
                          Modify Plan
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle>Modify Subscription Plan</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Change the current plan for {customer.name}
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div>
                              <Label className="text-blue-600">Current Plan: {customer.plan}</Label>
                            </div>
                            <div>
                              <Label className="text-blue-600">Select New Plan</Label>
                              <Select value={selectedPlan} onValueChange={setSelectedPlan}>
                                <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                  <SelectValue placeholder="Choose a plan" />
                                </SelectTrigger>
                                <SelectContent className="bg-slate-700 border-slate-600">
                                  {availablePlans.filter(plan => plan.name !== customer.plan).map((plan) => (
                                    <SelectItem key={plan.id} value={plan.id} className="text-white">
                                      {plan.name} - {plan.price}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-2 text-green-400">
                            <CheckCircle className="h-5 w-5" />
                            <span>{processMessage}</span>
                          </div>
                        )}
                        
                        <DialogFooter>
                          {!processComplete && (
                            <Button 
                              onClick={handleModifyPlan}
                              disabled={!selectedPlan || isProcessing}
                              className="bg-blue-600 hover:bg-blue-700"
                            >
                              {isProcessing ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Processing...
                                </>
                              ) : (
                                'Modify Plan'
                              )}
                            </Button>
                          )}
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 bg-slate-700/30 rounded-lg">
                    <h4 className="text-white font-medium mb-2">Current Plan</h4>
                    <p className="text-2xl font-bold text-blue-400">{customerDetails.subscription.plan}</p>
                    <p className="text-slate-400 text-sm">{customerDetails.subscription.amount}</p>
                  </div>
                  <div className="p-4 bg-slate-700/30 rounded-lg">
                    <h4 className="text-white font-medium mb-2">Billing Cycle</h4>
                    <p className="text-white">Monthly</p>
                    <p className="text-slate-400 text-sm">Next: {customerDetails.subscription.nextBilling}</p>
                  </div>
                  <div className="p-4 bg-slate-700/30 rounded-lg">
                    <h4 className="text-white font-medium mb-2">Status</h4>
                    <Badge variant="default">{customerDetails.subscription.status}</Badge>
                    <p className="text-slate-400 text-sm">Since {customerDetails.subscription.startDate}</p>
                  </div>
                </div>

                <div>
                  <h4 className="text-white font-medium mb-4">Included Features</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {customerDetails.subscription.features.map((feature, index) => (
                      <div key={index} className="flex items-center space-x-2">
                        <Shield className="h-4 w-4 text-green-400" />
                        <span className="text-white">{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex space-x-2">
                  <Dialog open={isUpgradeDialogOpen} onOpenChange={setIsUpgradeDialogOpen}>
                    <DialogTrigger asChild>
                      <Button className="bg-blue-600 hover:bg-blue-700 text-white">
                        <Plus className="h-4 w-4 mr-2" />
                        Upgrade Plan
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="bg-slate-800 border-slate-700 text-white">
                      <DialogHeader>
                        <DialogTitle>Upgrade Subscription Plan</DialogTitle>
                        <DialogDescription className="text-blue-600">
                          Upgrade {customer.name} to a higher tier plan
                        </DialogDescription>
                      </DialogHeader>
                      
                      {!processComplete ? (
                        <div className="space-y-4">
                          <div>
                            <Label className="text-blue-600">Current Plan: {customer.plan}</Label>
                          </div>
                          <div>
                            <Label className="text-blue-600">Select Upgrade Plan</Label>
                            <Select value={selectedPlan} onValueChange={setSelectedPlan}>
                              <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                <SelectValue placeholder="Choose an upgrade" />
                              </SelectTrigger>
                              <SelectContent className="bg-slate-700 border-slate-600">
                                {availablePlans.filter(plan => plan.name !== customer.plan).map((plan) => (
                                  <SelectItem key={plan.id} value={plan.id} className="text-white">
                                    {plan.name} - {plan.price}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center space-x-2 text-green-400">
                          <CheckCircle className="h-5 w-5" />
                          <span>{processMessage}</span>
                        </div>
                      )}
                      
                      <DialogFooter>
                        {!processComplete && (
                          <Button 
                            onClick={handleUpgradePlan}
                            disabled={!selectedPlan || isProcessing}
                            className="bg-blue-600 hover:bg-blue-700"
                          >
                            {isProcessing ? (
                              <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Processing...
                              </>
                            ) : (
                              'Upgrade Now'
                            )}
                          </Button>
                        )}
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>

                  <Dialog open={isScheduleDialogOpen} onOpenChange={setIsScheduleDialogOpen}>
                    <DialogTrigger asChild>
                      <Button variant="outline" className="text-blue-900 border-slate-600">
                        Schedule Change
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="bg-slate-800 border-slate-700 text-white">
                      <DialogHeader>
                        <DialogTitle>Schedule Plan Change</DialogTitle>
                        <DialogDescription className="text-blue-600">
                          Schedule a future plan change for {customer.name}
                        </DialogDescription>
                      </DialogHeader>
                      
                      {!processComplete ? (
                        <div className="space-y-4">
                          <div>
                            <Label className="text-blue-600">Select New Plan</Label>
                            <Select value={selectedPlan} onValueChange={setSelectedPlan}>
                              <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                <SelectValue placeholder="Choose a plan" />
                              </SelectTrigger>
                              <SelectContent className="bg-slate-700 border-slate-600">
                                {availablePlans.filter(plan => plan.name !== customer.plan).map((plan) => (
                                  <SelectItem key={plan.id} value={plan.id} className="text-white">
                                    {plan.name} - {plan.price}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div>
                            <Label className="text-blue-600">Effective Date</Label>
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button
                                  variant="outline"
                                  className="w-full justify-start text-left font-normal bg-slate-700 border-slate-600 text-white"
                                >
                                  <CalendarIcon className="mr-2 h-4 w-4" />
                                  {selectedDate ? format(selectedDate, "PPP") : "Pick a date"}
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-auto p-0 bg-slate-800 border-slate-700">
                                <Calendar
                                  mode="single"
                                  selected={selectedDate}
                                  onSelect={setSelectedDate}
                                  initialFocus
                                  className="text-white"
                                />
                              </PopoverContent>
                            </Popover>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center space-x-2 text-green-400">
                          <CheckCircle className="h-5 w-5" />
                          <span>{processMessage}</span>
                        </div>
                      )}
                      
                      <DialogFooter>
                        {!processComplete && (
                          <Button 
                            onClick={handleScheduleChange}
                            disabled={!selectedPlan || !selectedDate || isProcessing}
                            className="bg-blue-600 hover:bg-blue-700"
                          >
                            {isProcessing ? (
                              <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Scheduling...
                              </>
                            ) : (
                              'Schedule Change'
                            )}
                          </Button>
                        )}
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>

                  <Dialog open={isCancelDialogOpen} onOpenChange={setIsCancelDialogOpen}>
                    <DialogTrigger asChild>
                      <Button variant="outline" className="text-red-400 border-red-400 hover:bg-red-400/10">
                        <Trash2 className="h-4 w-4 mr-2" />
                        Cancel Subscription
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="bg-slate-800 border-slate-700 text-white">
                      <DialogHeader>
                        <DialogTitle className="flex items-center space-x-2">
                          <AlertTriangle className="h-5 w-5 text-red-400" />
                          <span>Cancel Subscription</span>
                        </DialogTitle>
                        <DialogDescription className="text-blue-600">
                          This will cancel the subscription for {customer.name}. This action cannot be undone.
                        </DialogDescription>
                      </DialogHeader>
                      
                      {!processComplete ? (
                        <div className="space-y-4">
                          <div>
                            <Label className="text-blue-600">Reason for Cancellation</Label>
                            <Textarea
                              value={cancelReason}
                              onChange={(e) => setCancelReason(e.target.value)}
                              placeholder="Please provide a reason for cancellation..."
                              className="bg-slate-700 border-slate-600 text-white"
                              rows={3}
                            />
                          </div>
                          <div className="p-3 bg-red-900/20 border border-red-700 rounded">
                            <p className="text-sm text-red-300">
                              The subscription will remain active until {customerDetails.subscription.nextBilling}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center space-x-2 text-green-400">
                          <CheckCircle className="h-5 w-5" />
                          <span>{processMessage}</span>
                        </div>
                      )}
                      
                      <DialogFooter>
                        {!processComplete && (
                          <Button 
                            onClick={handleCancelSubscription}
                            disabled={!cancelReason.trim() || isProcessing}
                            className="bg-red-600 hover:bg-red-700"
                          >
                            {isProcessing ? (
                              <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Cancelling...
                              </>
                            ) : (
                              'Cancel Subscription'
                            )}
                          </Button>
                        )}
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="usage" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-slate-200">Protected Endpoints</CardTitle>
                  <Shield className="h-4 w-4 text-blue-400" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-white">{customerDetails.usage.endpoints}</div>
                  <p className="text-xs text-slate-400">of 250 limit</p>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-slate-200">Active Alerts</CardTitle>
                  <Bell className="h-4 w-4 text-yellow-400" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-white">{customerDetails.usage.alerts}</div>
                  <p className="text-xs text-yellow-400">Requires attention</p>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-slate-200">Security Incidents</CardTitle>
                  <Shield className="h-4 w-4 text-red-400" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-white">{customerDetails.usage.incidents}</div>
                  <p className="text-xs text-green-400">This month</p>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-slate-200">Uptime</CardTitle>
                  <Shield className="h-4 w-4 text-green-400" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-white">{customerDetails.usage.uptime}</div>
                  <p className="text-xs text-green-400">Last 30 days</p>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="settings" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Account Settings</CardTitle>
                  <CardDescription className="text-blue-600">Manage customer account preferences and configurations</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-white">Email Notifications</span>
                    <Dialog open={isEmailNotificationsOpen} onOpenChange={setIsEmailNotificationsOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          Configure
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle>Email Notification Settings</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Configure email notification preferences for {customer.name}
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Billing Notifications</Label>
                                <input 
                                  type="checkbox" 
                                  checked={emailSettings.billing}
                                  onChange={(e) => setEmailSettings({...emailSettings, billing: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Security Alerts</Label>
                                <input 
                                  type="checkbox" 
                                  checked={emailSettings.security}
                                  onChange={(e) => setEmailSettings({...emailSettings, security: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Marketing Updates</Label>
                                <input 
                                  type="checkbox" 
                                  checked={emailSettings.marketing}
                                  onChange={(e) => setEmailSettings({...emailSettings, marketing: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                            </div>
                            <div>
                              <Label className="text-blue-600">Notification Frequency</Label>
                              <Select value={emailSettings.frequency} onValueChange={(value) => setEmailSettings({...emailSettings, frequency: value})}>
                                <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-slate-700 border-slate-600">
                                  <SelectItem value="immediate" className="text-white">Immediate</SelectItem>
                                  <SelectItem value="daily" className="text-white">Daily Digest</SelectItem>
                                  <SelectItem value="weekly" className="text-white">Weekly Summary</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-2 text-green-400">
                            <CheckCircle className="h-5 w-5" />
                            <span>{processMessage}</span>
                          </div>
                        )}
                        
                        <DialogFooter>
                          {!processComplete && (
                            <Button 
                              onClick={handleEmailNotifications}
                              disabled={isProcessing}
                              className="bg-blue-600 hover:bg-blue-700"
                            >
                              {isProcessing ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Saving...
                                </>
                              ) : (
                                'Save Settings'
                              )}
                            </Button>
                          )}
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span className="text-white">Security Alerts</span>
                    <Dialog open={isSecurityAlertsOpen} onOpenChange={setIsSecurityAlertsOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          Configure
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle>Security Alert Configuration</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Configure security alert settings for {customer.name}
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Login Alerts</Label>
                                <input 
                                  type="checkbox" 
                                  checked={securitySettings.loginAlerts}
                                  onChange={(e) => setSecuritySettings({...securitySettings, loginAlerts: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Suspicious Activity</Label>
                                <input 
                                  type="checkbox" 
                                  checked={securitySettings.suspiciousActivity}
                                  onChange={(e) => setSecuritySettings({...securitySettings, suspiciousActivity: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Data Breach Alerts</Label>
                                <input 
                                  type="checkbox" 
                                  checked={securitySettings.dataBreaches}
                                  onChange={(e) => setSecuritySettings({...securitySettings, dataBreaches: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                            </div>
                            <div>
                              <Label className="text-blue-600">Alert Threshold</Label>
                              <Select value={securitySettings.threshold} onValueChange={(value) => setSecuritySettings({...securitySettings, threshold: value})}>
                                <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-slate-700 border-slate-600">
                                  <SelectItem value="low" className="text-white">Low</SelectItem>
                                  <SelectItem value="medium" className="text-white">Medium</SelectItem>
                                  <SelectItem value="high" className="text-white">High</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-2 text-green-400">
                            <CheckCircle className="h-5 w-5" />
                            <span>{processMessage}</span>
                          </div>
                        )}
                        
                        <DialogFooter>
                          {!processComplete && (
                            <Button 
                              onClick={handleSecurityAlerts}
                              disabled={isProcessing}
                              className="bg-blue-600 hover:bg-blue-700"
                            >
                              {isProcessing ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Saving...
                                </>
                              ) : (
                                'Save Settings'
                              )}
                            </Button>
                          )}
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span className="text-white">API Access</span>
                    <Dialog open={isApiAccessOpen} onOpenChange={setIsApiAccessOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          Manage Keys
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white max-w-2xl">
                        <DialogHeader>
                          <DialogTitle>API Key Management</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Manage API keys for {customer.name}
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="space-y-3">
                              {apiKeys.map((key) => (
                                <div key={key.id} className="p-3 bg-slate-700/30 rounded-lg">
                                  <div className="flex items-center justify-between mb-2">
                                    <h4 className="text-white font-medium">{key.name}</h4>
                                    <div className="flex space-x-2">
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setShowApiKey(showApiKey === key.id ? null : key.id)}
                                        className="text-blue-900 border-slate-600"
                                      >
                                        {showApiKey === key.id ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                      </Button>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => handleRevokeApiKey(key.id)}
                                        className="text-red-400 border-red-400"
                                      >
                                        Revoke
                                      </Button>
                                    </div>
                                  </div>
                                  <div className="text-sm text-blue-600">
                                    <p>Key: {showApiKey === key.id ? key.key : key.key}</p>
                                    <p>Created: {key.created} | Last Used: {key.lastUsed}</p>
                                  </div>
                                </div>
                              ))}
                            </div>
                            
                            <div className="border-t border-slate-600 pt-4">
                              <h4 className="text-white font-medium mb-3">Generate New API Key</h4>
                              <div className="flex space-x-2">
                                <Input
                                  value={newApiKeyName}
                                  onChange={(e) => setNewApiKeyName(e.target.value)}
                                  placeholder="API Key Name"
                                  className="bg-slate-700 border-slate-600 text-white"
                                />
                                <Button
                                  onClick={handleGenerateApiKey}
                                  disabled={!newApiKeyName.trim() || isProcessing}
                                  className="bg-green-600 hover:bg-green-700"
                                >
                                  <Key className="h-4 w-4 mr-2" />
                                  Generate
                                </Button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-2 text-green-400">
                            <CheckCircle className="h-5 w-5" />
                            <span>{processMessage}</span>
                          </div>
                        )}
                      </DialogContent>
                    </Dialog>
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span className="text-white">Data Retention</span>
                    <Dialog open={isDataRetentionOpen} onOpenChange={setIsDataRetentionOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          Configure
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle>Data Retention Policies</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Configure data retention settings for {customer.name}
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div>
                              <Label className="text-blue-600">Log Retention (days)</Label>
                              <Input
                                value={dataRetentionSettings.logs}
                                onChange={(e) => setDataRetentionSettings({...dataRetentionSettings, logs: e.target.value})}
                                className="bg-slate-700 border-slate-600 text-white"
                                type="number"
                              />
                            </div>
                            <div>
                              <Label className="text-blue-600">Analytics Data (days)</Label>
                              <Input
                                value={dataRetentionSettings.analytics}
                                onChange={(e) => setDataRetentionSettings({...dataRetentionSettings, analytics: e.target.value})}
                                className="bg-slate-700 border-slate-600 text-white"
                                type="number"
                              />
                            </div>
                            <div>
                              <Label className="text-blue-600">Backup Retention (days)</Label>
                              <Input
                                value={dataRetentionSettings.backups}
                                onChange={(e) => setDataRetentionSettings({...dataRetentionSettings, backups: e.target.value})}
                                className="bg-slate-700 border-slate-600 text-white"
                                type="number"
                              />
                            </div>
                            <div>
                              <Label className="text-blue-600">Compliance Standard</Label>
                              <Select value={dataRetentionSettings.compliance} onValueChange={(value) => setDataRetentionSettings({...dataRetentionSettings, compliance: value})}>
                                <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-slate-700 border-slate-600">
                                  <SelectItem value="gdpr" className="text-white">GDPR</SelectItem>
                                  <SelectItem value="ccpa" className="text-white">CCPA</SelectItem>
                                  <SelectItem value="hipaa" className="text-white">HIPAA</SelectItem>
                                  <SelectItem value="sox" className="text-white">SOX</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-2 text-green-400">
                            <CheckCircle className="h-5 w-5" />
                            <span>{processMessage}</span>
                          </div>
                        )}
                        
                        <DialogFooter>
                          {!processComplete && (
                            <Button 
                              onClick={handleDataRetention}
                              disabled={isProcessing}
                              className="bg-blue-600 hover:bg-blue-700"
                            >
                              {isProcessing ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Saving...
                                </>
                              ) : (
                                'Save Policies'
                              )}
                            </Button>
                          )}
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">Security Configuration</CardTitle>
                  <CardDescription className="text-blue-600">Advanced security settings and compliance options</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-white">Two-Factor Authentication</span>
                    <Dialog open={isTwoFactorOpen} onOpenChange={setIsTwoFactorOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          Enable
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle>Enable Two-Factor Authentication</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Set up 2FA for enhanced security for {customer.name}
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="p-4 bg-blue-900/20 border border-blue-700 rounded">
                              <h4 className="text-white font-medium mb-2">Setup Instructions</h4>
                              <ol className="text-sm text-blue-600 space-y-1">
                                <li>1. Install an authenticator app (Google Authenticator, Authy, etc.)</li>
                                <li>2. Scan the QR code that will be sent via email</li>
                                <li>3. Enter the 6-digit code from your app to verify</li>
                                <li>4. Save your backup codes in a secure location</li>
                              </ol>
                            </div>
                            <div className="p-3 bg-yellow-900/20 border border-yellow-700 rounded">
                              <p className="text-sm text-yellow-300">
                                ⚠️ Enabling 2FA will require all users to use an authenticator app for login.
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-2 text-green-400">
                            <CheckCircle className="h-5 w-5" />
                            <span>{processMessage}</span>
                          </div>
                        )}
                        
                        <DialogFooter>
                          {!processComplete && (
                            <Button 
                              onClick={handleEnableTwoFactor}
                              disabled={isProcessing}
                              className="bg-blue-600 hover:bg-blue-700"
                            >
                              {isProcessing ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Enabling...
                                </>
                              ) : (
                                'Enable 2FA'
                              )}
                            </Button>
                          )}
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span className="text-white">IP Whitelist</span>
                    <Dialog open={isIpWhitelistOpen} onOpenChange={setIsIpWhitelistOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          Manage
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white max-w-2xl">
                        <DialogHeader>
                          <DialogTitle>IP Whitelist Management</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Manage allowed IP addresses for {customer.name}
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="space-y-3">
                              {ipWhitelist.map((ip) => (
                                <div key={ip.id} className="flex items-center justify-between p-3 bg-slate-700/30 rounded-lg">
                                  <div>
                                    <p className="text-white font-medium">{ip.ip}</p>
                                    <p className="text-sm text-blue-600">{ip.description} • Added: {ip.added}</p>
                                  </div>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleRemoveIpAddress(ip.id)}
                                    className="text-red-400 border-red-400"
                                  >
                                    Remove
                                  </Button>
                                </div>
                              ))}
                            </div>
                            
                            <div className="border-t border-slate-600 pt-4">
                              <h4 className="text-white font-medium mb-3">Add New IP Address</h4>
                              <div className="space-y-2">
                                <Input
                                  value={newIpAddress}
                                  onChange={(e) => setNewIpAddress(e.target.value)}
                                  placeholder="IP Address (e.g., 192.168.1.100)"
                                  className="bg-slate-700 border-slate-600 text-white"
                                />
                                <Input
                                  value={newIpDescription}
                                  onChange={(e) => setNewIpDescription(e.target.value)}
                                  placeholder="Description (e.g., Office Network)"
                                  className="bg-slate-700 border-slate-600 text-white"
                                />
                                <Button
                                  onClick={handleAddIpAddress}
                                  disabled={!newIpAddress.trim() || !newIpDescription.trim() || isProcessing}
                                  className="bg-green-600 hover:bg-green-700"
                                >
                                  <Globe className="h-4 w-4 mr-2" />
                                  Add IP Address
                                </Button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-2 text-green-400">
                            <CheckCircle className="h-5 w-5" />
                            <span>{processMessage}</span>
                          </div>
                        )}
                      </DialogContent>
                    </Dialog>
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span className="text-white">Compliance Reports</span>
                    <Dialog open={isComplianceReportsOpen} onOpenChange={setIsComplianceReportsOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          Generate
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle>Generate Compliance Report</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Generate a comprehensive compliance report for {customer.name}
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="p-4 bg-slate-700/30 rounded-lg">
                              <h4 className="text-white font-medium mb-2">Report Contents</h4>
                              <ul className="text-sm text-blue-600 space-y-1">
                                <li>• GDPR & CCPA compliance status</li>
                                <li>• Data processing activities</li>
                                <li>• Security measures and controls</li>
                                <li>• Access logs and audit trails</li>
                                <li>• Recommendations for improvement</li>
                              </ul>
                            </div>
                            <div className="p-3 bg-blue-900/20 border border-blue-700 rounded">
                              <p className="text-sm text-blue-300">
                                📊 This report will be generated in JSON format and automatically downloaded.
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-2 text-green-400">
                            <CheckCircle className="h-5 w-5" />
                            <span>{processMessage}</span>
                          </div>
                        )}
                        
                        <DialogFooter>
                          {!processComplete && (
                            <Button 
                              onClick={handleGenerateComplianceReport}
                              disabled={isProcessing}
                              className="bg-blue-600 hover:bg-blue-700"
                            >
                              {isProcessing ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Generating...
                                </>
                              ) : (
                                <>
                                  <FileText className="h-4 w-4 mr-2" />
                                  Generate Report
                                </>
                              )}
                            </Button>
                          )}
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                  
                  <div className="flex items-center justify-between">
                    <span className="text-white">Audit Logs</span>
                    <Dialog open={isAuditLogsOpen} onOpenChange={setIsAuditLogsOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          View Logs
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle>Export Audit Logs</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Export audit logs for {customer.name}
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="p-4 bg-slate-700/30 rounded-lg">
                              <h4 className="text-white font-medium mb-2">Audit Log Contents</h4>
                              <ul className="text-sm text-blue-600 space-y-1">
                                <li>• User login/logout activities</li>
                                <li>• API access and usage</li>
                                <li>• Configuration changes</li>
                                <li>• Data access and exports</li>
                                <li>• Failed authentication attempts</li>
                              </ul>
                            </div>
                            <div className="p-3 bg-green-900/20 border border-green-700 rounded">
                              <p className="text-sm text-green-300">
                                📋 Logs from the last 30 days will be exported as a JSON file.
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center space-x-2 text-green-400">
                            <CheckCircle className="h-5 w-5" />
                            <span>{processMessage}</span>
                          </div>
                        )}
                        
                        <DialogFooter>
                          {!processComplete && (
                            <Button 
                              onClick={handleViewAuditLogs}
                              disabled={isProcessing}
                              className="bg-blue-600 hover:bg-blue-700"
                            >
                              {isProcessing ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Exporting...
                                </>
                              ) : (
                                <>
                                  <Download className="h-4 w-4 mr-2" />
                                  Export Logs
                                </>
                              )}
                            </Button>
                          )}
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Contact Information</CardTitle>
                <CardDescription className="text-blue-600">Update customer contact details and preferences</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm text-slate-400 mb-2 block">Primary Contact Name</label>
                    <Input 
                      value={contactInfo.name}
                      onChange={(e) => setContactInfo({...contactInfo, name: e.target.value})}
                      className="bg-slate-700/50 border-slate-600 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-sm text-slate-400 mb-2 block">Email Address</label>
                    <Input 
                      value={contactInfo.email}
                      onChange={(e) => setContactInfo({...contactInfo, email: e.target.value})}
                      className="bg-slate-700/50 border-slate-600 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-sm text-slate-400 mb-2 block">Phone Number</label>
                    <Input 
                      value={contactInfo.phone}
                      onChange={(e) => setContactInfo({...contactInfo, phone: e.target.value})}
                      className="bg-slate-700/50 border-slate-600 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-sm text-slate-400 mb-2 block">Job Title</label>
                    <Input 
                      value={contactInfo.title}
                      onChange={(e) => setContactInfo({...contactInfo, title: e.target.value})}
                      className="bg-slate-700/50 border-slate-600 text-white"
                    />
                  </div>
                </div>
                <div className="flex space-x-2">
                  <Dialog open={isSaveContactOpen} onOpenChange={setIsSaveContactOpen}>
                    <DialogTrigger asChild>
                      <Button className="bg-blue-600 hover:bg-blue-700 text-white">
                        Save Changes
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="bg-slate-800 border-slate-700 text-white">
                      <DialogHeader>
                        <DialogTitle>Save Contact Information</DialogTitle>
                        <DialogDescription className="text-blue-600">
                          Confirm contact information updates for {customer.name}
                        </DialogDescription>
                      </DialogHeader>
                      
                      {!processComplete ? (
                        <div className="space-y-4">
                          <div className="p-4 bg-slate-700/30 rounded-lg">
                            <h4 className="text-white font-medium mb-2">Updated Information</h4>
                            <div className="space-y-2 text-sm">
                              <p className="text-blue-600">Name: <span className="text-white">{contactInfo.name}</span></p>
                              <p className="text-blue-600">Email: <span className="text-white">{contactInfo.email}</span></p>
                              <p className="text-blue-600">Phone: <span className="text-white">{contactInfo.phone}</span></p>
                              <p className="text-blue-600">Title: <span className="text-white">{contactInfo.title}</span></p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center space-x-2 text-green-400">
                          <CheckCircle className="h-5 w-5" />
                          <span>{processMessage}</span>
                        </div>
                      )}
                      
                      <DialogFooter>
                        {!processComplete && (
                          <Button 
                            onClick={handleSaveContactInfo}
                            disabled={isProcessing}
                            className="bg-blue-600 hover:bg-blue-700"
                          >
                            {isProcessing ? (
                              <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Saving...
                              </>
                            ) : (
                              'Confirm Save'
                            )}
                          </Button>
                        )}
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                  <Button 
                    variant="outline" 
                    className="text-blue-900 border-slate-600"
                    onClick={() => setContactInfo({
                      name: 'John Smith',
                      email: 'contact@techcorp.com',
                      phone: '+1 (555) 123-4567',
                      title: 'IT Director'
                    })}
                  >
                    Reset
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}