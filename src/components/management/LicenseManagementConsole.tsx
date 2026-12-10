import { useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { 
  Users, 
  Shield, 
  Settings, 
  BarChart3, 
  UserPlus, 
  Search,
  Filter,
  Download,
  Plus,
  LogOut,
  Loader2,
  CheckCircle
} from 'lucide-react';
import CustomerOnboarding from '@/pages/CustomerOnboarding';
import { CustomerDetailDashboard } from './CustomerDetailDashboard';

interface Customer {
  id: number;
  name: string;
  status: string;
  plan: string;
  joinDate: string;
}

interface LicenseTier {
  id: string;
  name: string;
  monthlyPrice: number;
  yearlyPrice: number;
  features: string[];
  maxUsers: number;
  support: string;
}

export function LicenseManagementConsole() {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const { signOut } = useAuth();

  // Settings dialog states
  const [isAutoApproveOpen, setIsAutoApproveOpen] = useState(false);
  const [isEmailNotificationsOpen, setIsEmailNotificationsOpen] = useState(false);
  const [isBackupSettingsOpen, setIsBackupSettingsOpen] = useState(false);
  const [isEditTierOpen, setIsEditTierOpen] = useState(false);
  const [selectedTier, setSelectedTier] = useState<LicenseTier | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processComplete, setProcessComplete] = useState(false);
  const [processMessage, setProcessMessage] = useState('');

  // Settings form states
  const [autoApproveSettings, setAutoApproveSettings] = useState({
    enabled: true,
    requiresApproval: false,
    autoAssignTier: 'essential',
    notifyAdmins: true
  });

  const [emailNotificationSettings, setEmailNotificationSettings] = useState({
    newCustomers: true,
    subscriptionChanges: true,
    paymentFailures: true,
    systemAlerts: true,
    frequency: 'immediate',
    adminEmails: 'admin@aegis-trc.com'
  });

  const [backupSettings, setBackupSettings] = useState({
    enabled: true,
    frequency: 'daily',
    retention: '30',
    location: 'aws-s3',
    encryption: true,
    compression: true
  });

  const [licenseTiers, setLicenseTiers] = useState<LicenseTier[]>([
    {
      id: 'essential',
      name: 'Essential',
      monthlyPrice: 499,
      yearlyPrice: 3050,
      features: ['Basic Protection', 'Email Support', 'Up to 50 endpoints'],
      maxUsers: 5,
      support: 'Email'
    },
    {
      id: 'professional',
      name: 'Professional',
      monthlyPrice: 1499,
      yearlyPrice: 12750,
      features: ['Advanced Protection', 'Priority Support', 'API Access', 'Up to 200 endpoints'],
      maxUsers: 25,
      support: 'Priority Email + Phone'
    },
    {
      id: 'enterprise',
      name: 'Enterprise',
      monthlyPrice: 3500,
      yearlyPrice: 35700,
      features: ['Full Protection Suite', '24/7 Support', 'Custom Integrations', 'Unlimited endpoints'],
      maxUsers: 100,
      support: '24/7 Phone + Dedicated Manager'
    },
    {
      id: 'enterprise-plus',
      name: 'Enterprise+ (Managed)',
      monthlyPrice: 7000,
      yearlyPrice: 71400,
      features: ['Managed Service', 'Dedicated Support', 'Custom Development', 'White-glove onboarding'],
      maxUsers: 500,
      support: 'Dedicated Team + On-site'
    },
    {
      id: 'oem',
      name: 'OEM / Partner API',
      monthlyPrice: 0,
      yearlyPrice: 50000,
      features: ['White Label', 'Full API Access', 'Partner Support', 'Revenue sharing'],
      maxUsers: 1000,
      support: 'Partner Success Team'
    }
  ]);

  const [editingTier, setEditingTier] = useState<LicenseTier>({
    id: '',
    name: '',
    monthlyPrice: 0,
    yearlyPrice: 0,
    features: [],
    maxUsers: 0,
    support: ''
  });

  // Mock data for demonstration
  const stats = {
    totalCustomers: 247,
    activeSubscriptions: 189,
    pendingOnboarding: 12,
    monthlyRevenue: 145000
  };

  const recentCustomers: Customer[] = [
    { id: 1, name: 'TechCorp Inc.', status: 'Active', plan: 'Enterprise', joinDate: '2024-01-15' },
    { id: 2, name: 'SecureBank Ltd.', status: 'Onboarding', plan: 'Professional', joinDate: '2024-01-20' },
    { id: 3, name: 'HealthSystem Pro', status: 'Active', plan: 'Essential', joinDate: '2024-01-18' },
    { id: 4, name: 'ManufacturingCo', status: 'Trial', plan: 'Enterprise+ (Managed)', joinDate: '2024-01-22' },
  ];

  const handleManageCustomer = (customer: Customer) => {
    setSelectedCustomer(customer);
  };

  const handleBackToCustomers = () => {
    setSelectedCustomer(null);
  };

  const handleLogout = async () => {
    try {
      console.log('Logout button clicked - attempting logout...');
      await signOut();
      console.log('Logout successful');
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  // Settings handlers
  const handleAutoApproveSettings = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    setProcessMessage('Auto-approval settings updated successfully. New customers will be processed according to your preferences.');
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsAutoApproveOpen(false);
      setProcessComplete(false);
    }, 2000);
  };

  const handleEmailNotificationSettings = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    setProcessMessage('Email notification settings configured successfully. All administrators will be notified of the changes.');
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsEmailNotificationsOpen(false);
      setProcessComplete(false);
    }, 2000);
  };

  const handleBackupSettings = async () => {
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 2000));
    setProcessMessage('Backup settings updated successfully. Next backup will run according to your new schedule.');
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsBackupSettingsOpen(false);
      setProcessComplete(false);
    }, 2000);
  };

  const handleEditTier = (tier: LicenseTier) => {
    setSelectedTier(tier);
    setEditingTier({ ...tier });
    setIsEditTierOpen(true);
  };

  const handleSaveTier = async () => {
    if (!editingTier.name.trim() || editingTier.monthlyPrice < 0 || editingTier.yearlyPrice < 0) return;
    
    setIsProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    const updatedTiers = licenseTiers.map(tier => 
      tier.id === editingTier.id ? editingTier : tier
    );
    setLicenseTiers(updatedTiers);
    
    setProcessMessage(`${editingTier.name} tier updated successfully. Pricing and features have been saved.`);
    setProcessComplete(true);
    setIsProcessing(false);
    
    setTimeout(() => {
      setIsEditTierOpen(false);
      setProcessComplete(false);
      setSelectedTier(null);
    }, 2000);
  };

  const handleAddFeature = () => {
    setEditingTier({
      ...editingTier,
      features: [...editingTier.features, '']
    });
  };

  const handleUpdateFeature = (index: number, value: string) => {
    const updatedFeatures = [...editingTier.features];
    updatedFeatures[index] = value;
    setEditingTier({
      ...editingTier,
      features: updatedFeatures
    });
  };

  const handleRemoveFeature = (index: number) => {
    const updatedFeatures = editingTier.features.filter((_, i) => i !== index);
    setEditingTier({
      ...editingTier,
      features: updatedFeatures
    });
  };

  // If a customer is selected, show the detail dashboard
  if (selectedCustomer) {
    return (
      <CustomerDetailDashboard 
        customer={selectedCustomer} 
        onBack={handleBackToCustomers}
      />
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900">
      <div className="container mx-auto p-6">
        {/* Header with Logout Button */}
        <div className="mb-8 flex justify-between items-center">
          <div>
            <h1 className="text-4xl font-bold text-white mb-2">Aegis TRC Management Console</h1>
            <p className="text-blue-200">Comprehensive customer and license management platform</p>
          </div>
          <Button 
            onClick={handleLogout}
            variant="outline"
            size="sm"
            className="flex items-center gap-2 text-blue-900 border-slate-600 hover:bg-slate-700"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </Button>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-4 bg-slate-800/50 border border-slate-700">
            <TabsTrigger value="dashboard" className="text-white data-[state=active]:bg-blue-600">
              <BarChart3 className="h-4 w-4 mr-2" />
              Dashboard
            </TabsTrigger>
            <TabsTrigger value="customers" className="text-white data-[state=active]:bg-blue-600">
              <Users className="h-4 w-4 mr-2" />
              Customers
            </TabsTrigger>
            <TabsTrigger value="onboarding" className="text-white data-[state=active]:bg-blue-600">
              <UserPlus className="h-4 w-4 mr-2" />
              New Customer
            </TabsTrigger>
            <TabsTrigger value="settings" className="text-white data-[state=active]:bg-blue-600">
              <Settings className="h-4 w-4 mr-2" />
              Settings
            </TabsTrigger>
          </TabsList>

          <TabsContent value="dashboard" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-slate-200">Total Customers</CardTitle>
                  <Users className="h-4 w-4 text-blue-400" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-white">{stats.totalCustomers}</div>
                  <p className="text-xs text-green-400">+12% from last month</p>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-slate-200">Active Subscriptions</CardTitle>
                  <Shield className="h-4 w-4 text-green-400" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-white">{stats.activeSubscriptions}</div>
                  <p className="text-xs text-green-400">+8% from last month</p>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-slate-200">Pending Onboarding</CardTitle>
                  <UserPlus className="h-4 w-4 text-yellow-400" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-white">{stats.pendingOnboarding}</div>
                  <p className="text-xs text-yellow-400">Requires attention</p>
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium text-slate-200">Monthly Revenue</CardTitle>
                  <BarChart3 className="h-4 w-4 text-blue-400" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-white">${stats.monthlyRevenue.toLocaleString()}</div>
                  <p className="text-xs text-green-400">+15% from last month</p>
                </CardContent>
              </Card>
            </div>

            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Recent Customer Activity</CardTitle>
                <CardDescription className="text-blue-600">Latest customer registrations and status updates</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {recentCustomers.map((customer) => (
                    <div key={customer.id} className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg">
                      <div className="flex items-center space-x-4">
                        <div className="w-10 h-10 bg-blue-600 rounded-full flex items-center justify-center">
                          <Users className="h-5 w-5 text-white" />
                        </div>
                        <div>
                          <h4 className="font-medium text-white">{customer.name}</h4>
                          <p className="text-sm text-slate-400">Joined {customer.joinDate}</p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-3">
                        <Badge variant="secondary" className="text-xs">
                          {customer.plan}
                        </Badge>
                        <Badge 
                          variant={customer.status === 'Active' ? 'default' : customer.status === 'Trial' ? 'secondary' : 'outline'}
                          className="text-xs"
                        >
                          {customer.status}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="customers" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-white">Customer Management</CardTitle>
                    <CardDescription className="text-blue-600">Manage all customer accounts and subscriptions</CardDescription>
                  </div>
                  <div className="flex space-x-2">
                    <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                      <Filter className="h-4 w-4 mr-2" />
                      Filter
                    </Button>
                    <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                      <Download className="h-4 w-4 mr-2" />
                      Export
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex items-center space-x-4 mb-6">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      placeholder="Search customers..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-10 bg-slate-700/50 border-slate-600 text-white"
                    />
                  </div>
                </div>

                <div className="space-y-4">
                  {recentCustomers
                    .filter(customer => 
                      customer.name.toLowerCase().includes(searchTerm.toLowerCase())
                    )
                    .map((customer) => (
                    <div key={customer.id} className="flex items-center justify-between p-4 bg-slate-700/30 rounded-lg hover:bg-slate-700/50 transition-colors">
                      <div className="flex items-center space-x-4">
                        <div className="w-12 h-12 bg-blue-600 rounded-full flex items-center justify-center">
                          <Users className="h-6 w-6 text-white" />
                        </div>
                        <div>
                          <h4 className="font-medium text-white">{customer.name}</h4>
                          <p className="text-sm text-slate-400">Customer ID: {customer.id.toString().padStart(6, '0')}</p>
                          <p className="text-sm text-slate-400">Joined {customer.joinDate}</p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-4">
                        <div className="text-right">
                          <Badge variant="secondary" className="text-xs mb-1">
                            {customer.plan}
                          </Badge>
                          <div>
                            <Badge 
                              variant={customer.status === 'Active' ? 'default' : customer.status === 'Trial' ? 'secondary' : 'outline'}
                              className="text-xs"
                            >
                              {customer.status}
                            </Badge>
                          </div>
                        </div>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          className="text-blue-900 border-slate-600"
                          onClick={() => handleManageCustomer(customer)}
                        >
                          Manage
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="onboarding" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardContent className="p-6">
                <CustomerOnboarding />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="settings" className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">System Configuration</CardTitle>
                  <CardDescription className="text-blue-600">Manage system-wide settings and preferences</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-white">Auto-approve new customers</span>
                    <Dialog open={isAutoApproveOpen} onOpenChange={setIsAutoApproveOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          Configure
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle>Auto-Approval Configuration</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Configure automatic customer approval settings
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Enable Auto-Approval</Label>
                                <input 
                                  type="checkbox" 
                                  checked={autoApproveSettings.enabled}
                                  onChange={(e) => setAutoApproveSettings({...autoApproveSettings, enabled: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Require Manual Review</Label>
                                <input 
                                  type="checkbox" 
                                  checked={autoApproveSettings.requiresApproval}
                                  onChange={(e) => setAutoApproveSettings({...autoApproveSettings, requiresApproval: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Notify Administrators</Label>
                                <input 
                                  type="checkbox" 
                                  checked={autoApproveSettings.notifyAdmins}
                                  onChange={(e) => setAutoApproveSettings({...autoApproveSettings, notifyAdmins: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                            </div>
                            <div>
                              <Label className="text-blue-600">Default Tier Assignment</Label>
                              <Select value={autoApproveSettings.autoAssignTier} onValueChange={(value) => setAutoApproveSettings({...autoApproveSettings, autoAssignTier: value})}>
                                <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-slate-700 border-slate-600">
                                  <SelectItem value="essential" className="text-white">Essential</SelectItem>
                                  <SelectItem value="professional" className="text-white">Professional</SelectItem>
                                  <SelectItem value="trial" className="text-white">Trial Period</SelectItem>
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
                              onClick={handleAutoApproveSettings}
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
                    <span className="text-white">Email notifications</span>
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
                            Configure system-wide email notification preferences
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">New Customer Notifications</Label>
                                <input 
                                  type="checkbox" 
                                  checked={emailNotificationSettings.newCustomers}
                                  onChange={(e) => setEmailNotificationSettings({...emailNotificationSettings, newCustomers: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Subscription Changes</Label>
                                <input 
                                  type="checkbox" 
                                  checked={emailNotificationSettings.subscriptionChanges}
                                  onChange={(e) => setEmailNotificationSettings({...emailNotificationSettings, subscriptionChanges: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Payment Failures</Label>
                                <input 
                                  type="checkbox" 
                                  checked={emailNotificationSettings.paymentFailures}
                                  onChange={(e) => setEmailNotificationSettings({...emailNotificationSettings, paymentFailures: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">System Alerts</Label>
                                <input 
                                  type="checkbox" 
                                  checked={emailNotificationSettings.systemAlerts}
                                  onChange={(e) => setEmailNotificationSettings({...emailNotificationSettings, systemAlerts: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                            </div>
                            <div>
                              <Label className="text-blue-600">Notification Frequency</Label>
                              <Select value={emailNotificationSettings.frequency} onValueChange={(value) => setEmailNotificationSettings({...emailNotificationSettings, frequency: value})}>
                                <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-slate-700 border-slate-600">
                                  <SelectItem value="immediate" className="text-white">Immediate</SelectItem>
                                  <SelectItem value="hourly" className="text-white">Hourly Digest</SelectItem>
                                  <SelectItem value="daily" className="text-white">Daily Summary</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label className="text-blue-600">Administrator Emails</Label>
                              <Input
                                value={emailNotificationSettings.adminEmails}
                                onChange={(e) => setEmailNotificationSettings({...emailNotificationSettings, adminEmails: e.target.value})}
                                placeholder="admin@company.com, manager@company.com"
                                className="bg-slate-700 border-slate-600 text-white"
                              />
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
                              onClick={handleEmailNotificationSettings}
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
                    <span className="text-white">Backup settings</span>
                    <Dialog open={isBackupSettingsOpen} onOpenChange={setIsBackupSettingsOpen}>
                      <DialogTrigger asChild>
                        <Button variant="outline" size="sm" className="text-blue-900 border-slate-600">
                          Configure
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="bg-slate-800 border-slate-700 text-white">
                        <DialogHeader>
                          <DialogTitle>Backup Configuration</DialogTitle>
                          <DialogDescription className="text-blue-600">
                            Configure automated backup settings and retention policies
                          </DialogDescription>
                        </DialogHeader>
                        
                        {!processComplete ? (
                          <div className="space-y-4">
                            <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Enable Automated Backups</Label>
                                <input 
                                  type="checkbox" 
                                  checked={backupSettings.enabled}
                                  onChange={(e) => setBackupSettings({...backupSettings, enabled: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Enable Encryption</Label>
                                <input 
                                  type="checkbox" 
                                  checked={backupSettings.encryption}
                                  onChange={(e) => setBackupSettings({...backupSettings, encryption: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                              <div className="flex items-center justify-between">
                                <Label className="text-blue-600">Enable Compression</Label>
                                <input 
                                  type="checkbox" 
                                  checked={backupSettings.compression}
                                  onChange={(e) => setBackupSettings({...backupSettings, compression: e.target.checked})}
                                  className="rounded"
                                />
                              </div>
                            </div>
                            <div>
                              <Label className="text-blue-600">Backup Frequency</Label>
                              <Select value={backupSettings.frequency} onValueChange={(value) => setBackupSettings({...backupSettings, frequency: value})}>
                                <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-slate-700 border-slate-600">
                                  <SelectItem value="hourly" className="text-white">Every Hour</SelectItem>
                                  <SelectItem value="daily" className="text-white">Daily</SelectItem>
                                  <SelectItem value="weekly" className="text-white">Weekly</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label className="text-blue-600">Storage Location</Label>
                              <Select value={backupSettings.location} onValueChange={(value) => setBackupSettings({...backupSettings, location: value})}>
                                <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-slate-700 border-slate-600">
                                  <SelectItem value="aws-s3" className="text-white">AWS S3</SelectItem>
                                  <SelectItem value="azure-blob" className="text-white">Azure Blob Storage</SelectItem>
                                  <SelectItem value="google-cloud" className="text-white">Google Cloud Storage</SelectItem>
                                  <SelectItem value="local" className="text-white">Local Storage</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label className="text-blue-600">Retention Period (days)</Label>
                              <Input
                                value={backupSettings.retention}
                                onChange={(e) => setBackupSettings({...backupSettings, retention: e.target.value})}
                                type="number"
                                className="bg-slate-700 border-slate-600 text-white"
                              />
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
                              onClick={handleBackupSettings}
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
                </CardContent>
              </Card>

              <Card className="bg-slate-800/50 border-slate-700">
                <CardHeader>
                  <CardTitle className="text-white">License Management</CardTitle>
                  <CardDescription className="text-blue-600">Configure your 5-tier license system and pricing</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {licenseTiers.map((tier) => (
                    <div key={tier.id} className="flex items-center justify-between">
                      <div className="flex flex-col">
                        <span className="text-white">{tier.name}</span>
                        <span className="text-xs text-slate-400">
                          ${tier.monthlyPrice}/month • ${tier.yearlyPrice}/year
                        </span>
                      </div>
                      <Button 
                        variant="outline" 
                        size="sm" 
                        className="text-blue-900 border-slate-600"
                        onClick={() => handleEditTier(tier)}
                      >
                        Edit
                      </Button>
                    </div>
                  ))}
                  
                  <Button className="w-full bg-blue-600 hover:bg-blue-700 text-white">
                    <Plus className="h-4 w-4 mr-2" />
                    Add New Tier
                  </Button>
                </CardContent>
              </Card>
            </div>

            {/* Edit Tier Dialog */}
            <Dialog open={isEditTierOpen} onOpenChange={setIsEditTierOpen}>
              <DialogContent className="bg-slate-800 border-slate-700 text-white max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Edit License Tier</DialogTitle>
                  <DialogDescription className="text-blue-600">
                    Configure pricing, features, and limits for {selectedTier?.name}
                  </DialogDescription>
                </DialogHeader>
                
                {!processComplete ? (
                  <div className="space-y-4 max-h-96 overflow-y-auto">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label className="text-blue-600">Tier Name</Label>
                        <Input
                          value={editingTier.name}
                          onChange={(e) => setEditingTier({...editingTier, name: e.target.value})}
                          className="bg-slate-700 border-slate-600 text-white"
                        />
                      </div>
                      <div>
                        <Label className="text-blue-600">Max Users</Label>
                        <Input
                          value={editingTier.maxUsers}
                          onChange={(e) => setEditingTier({...editingTier, maxUsers: parseInt(e.target.value) || 0})}
                          type="number"
                          className="bg-slate-700 border-slate-600 text-white"
                        />
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label className="text-blue-600">Monthly Price ($)</Label>
                        <Input
                          value={editingTier.monthlyPrice}
                          onChange={(e) => setEditingTier({...editingTier, monthlyPrice: parseInt(e.target.value) || 0})}
                          type="number"
                          className="bg-slate-700 border-slate-600 text-white"
                        />
                      </div>
                      <div>
                        <Label className="text-blue-600">Yearly Price ($)</Label>
                        <Input
                          value={editingTier.yearlyPrice}
                          onChange={(e) => setEditingTier({...editingTier, yearlyPrice: parseInt(e.target.value) || 0})}
                          type="number"
                          className="bg-slate-700 border-slate-600 text-white"
                        />
                      </div>
                    </div>
                    
                    <div>
                      <Label className="text-blue-600">Support Level</Label>
                      <Input
                        value={editingTier.support}
                        onChange={(e) => setEditingTier({...editingTier, support: e.target.value})}
                        placeholder="e.g., 24/7 Phone + Email Support"
                        className="bg-slate-700 border-slate-600 text-white"
                      />
                    </div>
                    
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <Label className="text-blue-600">Features</Label>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleAddFeature}
                          className="text-blue-900 border-slate-600"
                        >
                          <Plus className="h-4 w-4 mr-1" />
                          Add Feature
                        </Button>
                      </div>
                      <div className="space-y-2">
                        {editingTier.features.map((feature, index) => (
                          <div key={index} className="flex items-center space-x-2">
                            <Input
                              value={feature}
                              onChange={(e) => handleUpdateFeature(index, e.target.value)}
                              placeholder="Feature description"
                              className="bg-slate-700 border-slate-600 text-white flex-1"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleRemoveFeature(index)}
                              className="text-red-400 border-red-400"
                            >
                              Remove
                            </Button>
                          </div>
                        ))}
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
                      onClick={handleSaveTier}
                      disabled={!editingTier.name.trim() || isProcessing}
                      className="bg-blue-600 hover:bg-blue-700"
                    >
                      {isProcessing ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        'Save Changes'
                      )}
                    </Button>
                  )}
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

// Also export as default for compatibility
export default LicenseManagementConsole;