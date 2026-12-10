import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  Server, 
  Shield, 
  AlertTriangle, 
  DollarSign, 
  Activity, 
  Network, 
  FileText, 
  Clock,
  X,
  TrendingUp,
  Database,
  Cpu,
  HardDrive
} from 'lucide-react';

interface AssetDetails {
  // Core Identification
  uniqueId: string;
  name: string;
  owner: string;
  type: string;
  location: string;
  
  // Technical Details
  model: string;
  operatingSystem: string;
  cpuCores: number;
  ramGB: number;
  diskSpaceGB: number;
  ipAddress: string;
  configuration: string[];
  
  // Financial Information
  purchaseDate: Date;
  purchaseCost: number;
  status: 'active' | 'maintenance' | 'retired';
  warrantyExpiry: Date;
  depreciation: number;
  monthlyCosts: number;
  
  // Relationships
  dependencies: string[];
  dependentAssets: string[];
  connectedServices: string[];
  licenses: string[];
  
  // Performance & Maintenance
  uptime: number;
  utilizationCpu: number;
  utilizationMemory: number;
  lastMaintenance: Date;
  maintenanceHistory: MaintenanceRecord[];
  
  // Security & Risk
  vulnerabilities: VulnerabilityRecord[];
  threats: ThreatRecord[];
  crqScore: number;
  techDebt: TechDebtRecord[];
}

interface MaintenanceRecord {
  id: string;
  date: Date;
  type: string;
  description: string;
  cost: number;
  technician: string;
}

interface VulnerabilityRecord {
  id: string;
  cveId: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  cvssScore: number;
  description: string;
  patchAvailable: boolean;
  discoveredDate: Date;
}

interface ThreatRecord {
  id: string;
  threatType: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  lastDetected: Date;
  mitigated: boolean;
}

interface TechDebtRecord {
  id: string;
  category: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  estimatedCost: number;
  estimatedHours: number;
  assignee: string;
}

interface AssetDetailViewProps {
  assetId: string;
  onClose: () => void;
}

export function AssetDetailView({ assetId, onClose }: AssetDetailViewProps) {
  const [assetDetails, setAssetDetails] = useState<AssetDetails | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Simulate CMDB API call
    const fetchAssetDetails = async () => {
      setLoading(true);
      
      // Simulate API delay
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      // Mock asset data - in real implementation, this would come from CMDB/API
      const mockAssetDetails: AssetDetails = {
        uniqueId: assetId,
        name: `Asset-${assetId}`,
        owner: 'IT Operations Team',
        type: 'Server',
        location: 'Data Center A - Rack 15',
        
        model: 'Dell PowerEdge R750',
        operatingSystem: 'Ubuntu 22.04.3 LTS',
        cpuCores: 16,
        ramGB: 64,
        diskSpaceGB: 2048,
        ipAddress: '10.0.1.45',
        configuration: ['Apache 2.4.52', 'MySQL 8.0.35', 'PHP 8.1.2', 'SSL Certificate Valid'],
        
        purchaseDate: new Date('2023-03-15'),
        purchaseCost: 8500,
        status: 'active',
        warrantyExpiry: new Date('2026-03-15'),
        depreciation: 0.25,
        monthlyCosts: 450,
        
        dependencies: ['Database-Cluster-01', 'Load-Balancer-02', 'Backup-Storage-03'],
        dependentAssets: ['Web-App-Frontend', 'API-Gateway', 'Monitoring-Service'],
        connectedServices: ['Customer Portal', 'Payment Processing', 'User Authentication'],
        licenses: ['Red Hat Enterprise License', 'Oracle Database License', 'Splunk Universal Forwarder'],
        
        uptime: 99.7,
        utilizationCpu: 68,
        utilizationMemory: 72,
        lastMaintenance: new Date('2024-01-15'),
        maintenanceHistory: [
          { id: '1', date: new Date('2024-01-15'), type: 'Preventive', description: 'System updates and security patches', cost: 200, technician: 'John Smith' },
          { id: '2', date: new Date('2023-11-20'), type: 'Corrective', description: 'Hard drive replacement', cost: 350, technician: 'Sarah Johnson' },
          { id: '3', date: new Date('2023-09-10'), type: 'Preventive', description: 'Quarterly maintenance check', cost: 150, technician: 'Mike Wilson' }
        ],
        
        vulnerabilities: [
          { id: '1', cveId: 'CVE-2024-0001', severity: 'high', cvssScore: 7.8, description: 'Remote code execution vulnerability in Apache', patchAvailable: true, discoveredDate: new Date('2024-01-20') },
          { id: '2', cveId: 'CVE-2023-9999', severity: 'medium', cvssScore: 5.4, description: 'SQL injection vulnerability in MySQL connector', patchAvailable: true, discoveredDate: new Date('2024-01-18') },
          { id: '3', cveId: 'CVE-2023-8888', severity: 'low', cvssScore: 3.2, description: 'Information disclosure in PHP module', patchAvailable: false, discoveredDate: new Date('2024-01-10') }
        ],
        
        threats: [
          { id: '1', threatType: 'Malware', severity: 'high', description: 'Suspicious network activity detected', lastDetected: new Date(), mitigated: false },
          { id: '2', threatType: 'Brute Force', severity: 'medium', description: 'Multiple failed login attempts', lastDetected: new Date(Date.now() - 3600000), mitigated: true },
          { id: '3', threatType: 'DDoS', severity: 'low', description: 'Unusual traffic patterns observed', lastDetected: new Date(Date.now() - 7200000), mitigated: true }
        ],
        
        crqScore: 7.2,
        
        techDebt: [
          { id: '1', category: 'Security', description: 'Upgrade to latest TLS version', priority: 'high', estimatedCost: 2500, estimatedHours: 16, assignee: 'Security Team' },
          { id: '2', category: 'Performance', description: 'Optimize database queries', priority: 'medium', estimatedCost: 1200, estimatedHours: 8, assignee: 'Database Team' },
          { id: '3', category: 'Maintenance', description: 'Update legacy monitoring scripts', priority: 'low', estimatedCost: 800, estimatedHours: 12, assignee: 'DevOps Team' }
        ]
      };
      
      setAssetDetails(mockAssetDetails);
      setLoading(false);
    };

    fetchAssetDetails();
  }, [assetId]);

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'critical': return 'text-red-400 border-red-500';
      case 'high': return 'text-orange-400 border-orange-500';
      case 'medium': return 'text-yellow-400 border-yellow-500';
      default: return 'text-green-400 border-green-500';
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'text-green-400 border-green-500';
      case 'maintenance': return 'text-yellow-400 border-yellow-500';
      default: return 'text-red-400 border-red-500';
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0
    }).format(amount);
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        <Card className="w-full max-w-md bg-slate-800 border-slate-700">
          <CardContent className="p-6 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-400 mx-auto mb-4"></div>
            <p className="text-white">Loading asset details...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!assetDetails) {
    return null;
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <Card className="w-full max-w-6xl max-h-[90vh] overflow-hidden bg-slate-800 border-slate-700">
        <CardHeader className="border-b border-slate-700">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Server className="h-6 w-6 text-blue-400" />
              <div>
                <CardTitle className="text-xl text-white">{assetDetails.name}</CardTitle>
                <CardDescription className="text-slate-400">
                  {assetDetails.type} • {assetDetails.uniqueId}
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className={getStatusColor(assetDetails.status)}>
                {assetDetails.status}
              </Badge>
              <Button variant="ghost" size="sm" onClick={onClose} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardHeader>
        
        <div className="overflow-y-auto max-h-[calc(90vh-120px)]">
          <CardContent className="p-6">
            <Tabs defaultValue="overview" className="space-y-6">
              <TabsList className="grid w-full grid-cols-6 bg-slate-900/50">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="technical">Technical</TabsTrigger>
                <TabsTrigger value="financial">Financial</TabsTrigger>
                <TabsTrigger value="security">Security</TabsTrigger>
                <TabsTrigger value="performance">Performance</TabsTrigger>
                <TabsTrigger value="maintenance">Maintenance</TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {/* Core Information */}
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <Database className="h-5 w-5 text-blue-400" />
                        Core Information
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Owner:</span>
                          <span className="text-white">{assetDetails.owner}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Type:</span>
                          <span className="text-white">{assetDetails.type}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Location:</span>
                          <span className="text-white">{assetDetails.location}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">IP Address:</span>
                          <span className="text-white font-mono">{assetDetails.ipAddress}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Risk Summary */}
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <Shield className="h-5 w-5 text-orange-400" />
                        Risk Summary
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="space-y-2">
                        <div className="flex justify-between text-sm">
                          <span className="text-slate-400">CRQ Score</span>
                          <span className="text-white">{assetDetails.crqScore}/10</span>
                        </div>
                        <Progress value={assetDetails.crqScore * 10} className="h-2" />
                        <div className="grid grid-cols-2 gap-2 text-sm">
                          <div className="text-center">
                            <div className="text-red-400 font-bold">{assetDetails.vulnerabilities.length}</div>
                            <div className="text-slate-400">Vulnerabilities</div>
                          </div>
                          <div className="text-center">
                            <div className="text-orange-400 font-bold">{assetDetails.threats.length}</div>
                            <div className="text-slate-400">Active Threats</div>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Performance Overview */}
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <Activity className="h-5 w-5 text-green-400" />
                        Performance
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Uptime:</span>
                          <span className="text-green-400">{assetDetails.uptime}%</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">CPU Usage:</span>
                          <span className="text-white">{assetDetails.utilizationCpu}%</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Memory Usage:</span>
                          <span className="text-white">{assetDetails.utilizationMemory}%</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Dependencies and Relationships */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <Network className="h-5 w-5 text-purple-400" />
                        Dependencies
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2">
                        {assetDetails.dependencies.map((dep, index) => (
                          <div key={index} className="p-2 bg-slate-800/50 rounded text-sm text-white">
                            {dep}
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <Network className="h-5 w-5 text-blue-400" />
                        Connected Services
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2">
                        {assetDetails.connectedServices.map((service, index) => (
                          <div key={index} className="p-2 bg-slate-800/50 rounded text-sm text-white">
                            {service}
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="technical" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <Cpu className="h-5 w-5 text-blue-400" />
                        Hardware Specifications
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Model:</span>
                          <span className="text-white">{assetDetails.model}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">CPU Cores:</span>
                          <span className="text-white">{assetDetails.cpuCores}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">RAM:</span>
                          <span className="text-white">{assetDetails.ramGB} GB</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Disk Space:</span>
                          <span className="text-white">{assetDetails.diskSpaceGB} GB</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <HardDrive className="h-5 w-5 text-green-400" />
                        Operating System
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-white font-medium mb-3">{assetDetails.operatingSystem}</div>
                      <div className="space-y-2">
                        <h4 className="text-slate-400 text-sm">Installed Software:</h4>
                        {assetDetails.configuration.map((config, index) => (
                          <div key={index} className="p-2 bg-slate-800/50 rounded text-sm text-white">
                            {config}
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white">Software Licenses</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {assetDetails.licenses.map((license, index) => (
                        <div key={index} className="p-3 bg-slate-800/50 rounded border border-slate-700">
                          <div className="text-white text-sm">{license}</div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="financial" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <DollarSign className="h-5 w-5 text-green-400" />
                        Purchase Information
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Purchase Date:</span>
                          <span className="text-white">{assetDetails.purchaseDate.toLocaleDateString()}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Purchase Cost:</span>
                          <span className="text-white">{formatCurrency(assetDetails.purchaseCost)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Depreciation:</span>
                          <span className="text-white">{(assetDetails.depreciation * 100).toFixed(0)}%</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <Shield className="h-5 w-5 text-blue-400" />
                        Warranty & Support
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Warranty Expiry:</span>
                          <span className="text-white">{assetDetails.warrantyExpiry.toLocaleDateString()}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Status:</span>
                          <Badge variant="outline" className={getStatusColor(assetDetails.status)}>
                            {assetDetails.status}
                          </Badge>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white flex items-center gap-2">
                        <TrendingUp className="h-5 w-5 text-purple-400" />
                        Operating Costs
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Monthly Costs:</span>
                          <span className="text-white">{formatCurrency(assetDetails.monthlyCosts)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Annual Costs:</span>
                          <span className="text-white">{formatCurrency(assetDetails.monthlyCosts * 12)}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="security" className="space-y-6">
                {/* Vulnerabilities */}
                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white flex items-center gap-2">
                      <AlertTriangle className="h-5 w-5 text-red-400" />
                      Vulnerabilities ({assetDetails.vulnerabilities.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {assetDetails.vulnerabilities.map(vuln => (
                        <div key={vuln.id} className="p-4 bg-slate-800/50 rounded border border-slate-700">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-white font-medium">{vuln.cveId}</span>
                              <Badge variant="outline" className={getSeverityColor(vuln.severity)}>
                                {vuln.severity}
                              </Badge>
                            </div>
                            <div className="text-white">CVSS: {vuln.cvssScore}</div>
                          </div>
                          <div className="text-blue-600 text-sm mb-2">{vuln.description}</div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-400">Discovered: {vuln.discoveredDate.toLocaleDateString()}</span>
                            <Badge variant="outline" className={vuln.patchAvailable ? 'text-green-400 border-green-500' : 'text-red-400 border-red-500'}>
                              {vuln.patchAvailable ? 'Patch Available' : 'No Patch'}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* Active Threats */}
                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white flex items-center gap-2">
                      <Shield className="h-5 w-5 text-orange-400" />
                      Active Threats ({assetDetails.threats.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {assetDetails.threats.map(threat => (
                        <div key={threat.id} className="p-4 bg-slate-800/50 rounded border border-slate-700">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-white font-medium">{threat.threatType}</span>
                              <Badge variant="outline" className={getSeverityColor(threat.severity)}>
                                {threat.severity}
                              </Badge>
                            </div>
                            <Badge variant="outline" className={threat.mitigated ? 'text-green-400 border-green-500' : 'text-red-400 border-red-500'}>
                              {threat.mitigated ? 'Mitigated' : 'Active'}
                            </Badge>
                          </div>
                          <div className="text-blue-600 text-sm mb-2">{threat.description}</div>
                          <div className="text-xs text-slate-400">
                            Last detected: {threat.lastDetected.toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* Technical Debt */}
                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white flex items-center gap-2">
                      <FileText className="h-5 w-5 text-yellow-400" />
                      Technical Debt ({assetDetails.techDebt.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {assetDetails.techDebt.map(debt => (
                        <div key={debt.id} className="p-4 bg-slate-800/50 rounded border border-slate-700">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-white font-medium">{debt.category}</span>
                              <Badge variant="outline" className={getSeverityColor(debt.priority)}>
                                {debt.priority}
                              </Badge>
                            </div>
                            <div className="text-right text-sm">
                              <div className="text-white">{formatCurrency(debt.estimatedCost)}</div>
                              <div className="text-slate-400">{debt.estimatedHours}h</div>
                            </div>
                          </div>
                          <div className="text-blue-600 text-sm mb-2">{debt.description}</div>
                          <div className="text-xs text-slate-400">
                            Assigned to: {debt.assignee}
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="performance" className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">Uptime</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-3xl font-bold text-green-400 mb-2">{assetDetails.uptime}%</div>
                      <Progress value={assetDetails.uptime} className="h-2" />
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">CPU Utilization</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-3xl font-bold text-blue-400 mb-2">{assetDetails.utilizationCpu}%</div>
                      <Progress value={assetDetails.utilizationCpu} className="h-2" />
                    </CardContent>
                  </Card>

                  <Card className="bg-slate-900/50 border-slate-600">
                    <CardHeader>
                      <CardTitle className="text-white">Memory Utilization</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="text-3xl font-bold text-purple-400 mb-2">{assetDetails.utilizationMemory}%</div>
                      <Progress value={assetDetails.utilizationMemory} className="h-2" />
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="maintenance" className="space-y-6">
                <Card className="bg-slate-900/50 border-slate-600">
                  <CardHeader>
                    <CardTitle className="text-white flex items-center gap-2">
                      <Clock className="h-5 w-5 text-blue-400" />
                      Maintenance History
                    </CardTitle>
                    <CardDescription className="text-slate-400">
                      Last maintenance: {assetDetails.lastMaintenance.toLocaleDateString()}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4">
                      {assetDetails.maintenanceHistory.map(record => (
                        <div key={record.id} className="p-4 bg-slate-800/50 rounded border border-slate-700">
                          <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-white font-medium">{record.type}</span>
                              <span className="text-slate-400 text-sm">{record.date.toLocaleDateString()}</span>
                            </div>
                            <div className="text-white">{formatCurrency(record.cost)}</div>
                          </div>
                          <div className="text-blue-600 text-sm mb-2">{record.description}</div>
                          <div className="text-xs text-slate-400">
                            Technician: {record.technician}
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </CardContent>
        </div>
      </Card>
    </div>
  );
}