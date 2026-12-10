import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { 
  Shield, 
  CheckCircle, 
  AlertTriangle, 
  XCircle, 
  Clock,
  Download,
  Upload,
  FileText
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { toast } from 'sonner';

interface ComplianceFramework {
  id: string;
  name: string;
  version: string;
  description: string;
}

interface ControlStatus {
  id: string;
  control_id: string;
  status: 'compliant' | 'partial' | 'non_compliant' | 'not_applicable' | 'pending';
  owner_name?: string;
  due_date?: string;
  last_evaluated_at?: string;
  evidence_count: number;
  evaluation_notes?: string;
  title: string;
  family: string;
  framework_name: string;
}

interface ComplianceEvidence {
  id: string;
  control_id: string;
  evidence_type: string;
  file_name: string;
  file_size_bytes: number;
  version: number;
  uploaded_at: string;
  uploaded_by_name: string;
  notes?: string;
  tags: string[];
  control_title: string;
  framework_name: string;
}

interface DashboardData {
  status_summary: Record<string, Record<string, number>>;
  overdue_controls: ControlStatus[];
  recent_evidence: ComplianceEvidence[];
  compliance_trends: any[];
  last_updated: string;
}

export function ComplianceDashboard() {
  const [frameworks, setFrameworks] = useState<ComplianceFramework[]>([]);
  const [controlStatus, setControlStatus] = useState<ControlStatus[]>([]);
  const [evidence, setEvidence] = useState<ComplianceEvidence[]>([]);
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [selectedFramework, setSelectedFramework] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [exportingCompliance, setExportingCompliance] = useState(false);

  const { user } = useAuth();
  const tenantId = (user as any)?.tenant_id || 'demo-tenant';

  useEffect(() => {
    loadData();
  }, [tenantId]);

  useEffect(() => {
    if (selectedFramework) {
      loadControlsAndStatus();
    }
  }, [selectedFramework, tenantId]);

  const loadData = async () => {
    try {
      setLoading(true);

      // Load frameworks
      const frameworksResponse = await fetch('/api/compliance/frameworks');
      const frameworksData = await frameworksResponse.json();
      if (frameworksData.success) {
        setFrameworks(frameworksData.frameworks);
        if (frameworksData.frameworks.length > 0 && !selectedFramework) {
          setSelectedFramework(frameworksData.frameworks[0].name);
        }
      }

      // Load dashboard data
      const dashboardResponse = await fetch(`/api/compliance/dashboard/${tenantId}`);
      const dashboardResult = await dashboardResponse.json();
      if (dashboardResult.success) {
        setDashboardData(dashboardResult.dashboard);
      }

      // Load evidence
      const evidenceResponse = await fetch(`/api/compliance/evidence/${tenantId}`);
      const evidenceData = await evidenceResponse.json();
      if (evidenceData.success) {
        setEvidence(evidenceData.evidence);
      }

    } catch (error: any) {
      console.error('Failed to load compliance data:', error);
      toast.error('Failed to load compliance data');
    } finally {
      setLoading(false);
    }
  };

  const loadControlsAndStatus = async () => {
    if (!selectedFramework) return;

    try {
      // Load control status
      const statusResponse = await fetch(`/api/compliance/status/${tenantId}?framework=${selectedFramework}`);
      const statusData = await statusResponse.json();
      if (statusData.success) {
        setControlStatus(statusData.control_status);
      }

    } catch (error: any) {
      console.error('Failed to load controls and status:', error);
      toast.error('Failed to load controls and status');
    }
  };

  const updateControlStatus = async (controlId: string, status: string, ownerName?: string, dueDate?: string, notes?: string) => {
    try {
      const response = await fetch(`/api/compliance/status/${tenantId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': (user as any)?.id || 'demo-user',
        },
        body: JSON.stringify({
          control_id: controlId,
          status,
          owner_name: ownerName,
          due_date: dueDate,
          evaluation_notes: notes,
        }),
      });

      const result = await response.json();
      if (result.success) {
        toast.success('Control status updated successfully');
        await loadControlsAndStatus();
        await loadData(); // Refresh dashboard
      } else {
        throw new Error(result.message || 'Failed to update control status');
      }
    } catch (error: any) {
      console.error('Failed to update control status:', error);
      toast.error('Failed to update control status');
    }
  };

  const uploadEvidence = async (controlId: string, file: File, evidenceType: string, notes?: string) => {
    try {
      setUploadingEvidence(true);

      const formData = new FormData();
      formData.append('file', file);
      formData.append('control_id', controlId);
      formData.append('evidence_type', evidenceType);
      if (notes) formData.append('notes', notes);

      const response = await fetch(`/api/compliance/evidence/${tenantId}`, {
        method: 'POST',
        headers: {
          'x-user-id': (user as any)?.id || 'demo-user',
        },
        body: formData,
      });

      const result = await response.json();
      if (result.success) {
        toast.success('Evidence uploaded successfully');
        await loadControlsAndStatus();
        await loadData(); // Refresh dashboard
      } else {
        throw new Error(result.message || 'Failed to upload evidence');
      }
    } catch (error: any) {
      console.error('Failed to upload evidence:', error);
      toast.error('Failed to upload evidence');
    } finally {
      setUploadingEvidence(false);
    }
  };

  const exportCompliance = async (framework: string) => {
    try {
      setExportingCompliance(true);

      const response = await fetch(`/api/compliance/export/${tenantId}?framework=${framework}`, {
        headers: {
          'x-user-id': (user as any)?.id || 'demo-user',
        },
      });

      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${framework}_compliance_export_${new Date().toISOString().split('T')[0]}.zip`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
        
        toast.success('Compliance export generated successfully');
      } else {
        throw new Error('Failed to generate export');
      }
    } catch (error: any) {
      console.error('Failed to export compliance:', error);
      toast.error('Failed to export compliance data');
    } finally {
      setExportingCompliance(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'compliant':
        return 'bg-green-500/20 text-green-400 border-green-500';
      case 'partial':
        return 'bg-yellow-500/20 text-yellow-400 border-yellow-500';
      case 'non_compliant':
        return 'bg-red-500/20 text-red-400 border-red-500';
      case 'not_applicable':
        return 'bg-gray-500/20 text-gray-400 border-gray-500';
      case 'pending':
        return 'bg-blue-500/20 text-blue-400 border-blue-500';
      default:
        return 'bg-slate-500/20 text-slate-400 border-slate-500';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'compliant':
        return <CheckCircle className="h-4 w-4" />;
      case 'partial':
        return <AlertTriangle className="h-4 w-4" />;
      case 'non_compliant':
        return <XCircle className="h-4 w-4" />;
      case 'not_applicable':
        return <Clock className="h-4 w-4" />;
      case 'pending':
        return <Clock className="h-4 w-4" />;
      default:
        return <Clock className="h-4 w-4" />;
    }
  };

  const calculateComplianceScore = (frameworkName: string) => {
    if (!dashboardData?.status_summary[frameworkName]) return 0;
    
    const summary = dashboardData.status_summary[frameworkName];
    const total = Object.values(summary).reduce((sum, count) => sum + count, 0);
    const compliant = summary.compliant || 0;
    
    return total > 0 ? Math.round((compliant / total) * 100) : 0;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 p-6">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center justify-center h-64">
            <div className="text-white">Loading compliance dashboard...</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <img src="/assets/icononly_transparent_nobuffer.png" alt="Aegis Cyber Logo" className="h-8 w-8" />
            <div>
              <h1 className="text-3xl font-bold text-white">Compliance Management</h1>
              <p className="text-slate-400">SOC 2, ISO 27001, and framework compliance tracking</p>
            </div>
          </div>
          <div className="flex items-center space-x-4">
            <Select value={selectedFramework} onValueChange={setSelectedFramework}>
              <SelectTrigger className="w-48 bg-slate-800/50 border-slate-600 text-white">
                <SelectValue placeholder="Select framework" />
              </SelectTrigger>
              <SelectContent className="bg-slate-800 border-slate-700">
                {frameworks.map(framework => (
                  <SelectItem key={framework.id} value={framework.name}>
                    {framework.name} v{framework.version}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button 
              onClick={() => selectedFramework && exportCompliance(selectedFramework)}
              disabled={exportingCompliance || !selectedFramework}
              className="bg-blue-600 hover:bg-blue-700"
            >
              <Download className="h-4 w-4 mr-2" />
              {exportingCompliance ? 'Exporting...' : 'Export'}
            </Button>
          </div>
        </div>

        {/* Overview Cards */}
        {dashboardData && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {frameworks.map(framework => {
              const score = calculateComplianceScore(framework.name);
              const summary = dashboardData.status_summary[framework.name] || {};
              const total = Object.values(summary).reduce((sum, count) => sum + count, 0);

              return (
                <Card key={framework.id} className="bg-slate-800/50 border-slate-700">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-blue-600">{framework.name}</CardTitle>
                    <Shield className="h-4 w-4 text-blue-400" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-white">{score}%</div>
                    <p className="text-xs text-slate-400">{total} controls total</p>
                    <Progress value={score} className="mt-2" />
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Main Content */}
        <Tabs defaultValue="dashboard" className="space-y-6">
          <TabsList className="grid w-full grid-cols-4 bg-slate-800/50 border border-slate-700">
            <TabsTrigger value="dashboard" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Dashboard
            </TabsTrigger>
            <TabsTrigger value="controls" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Controls
            </TabsTrigger>
            <TabsTrigger value="evidence" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Evidence
            </TabsTrigger>
            <TabsTrigger value="reports" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">
              Reports
            </TabsTrigger>
          </TabsList>

          <TabsContent value="dashboard" className="space-y-6">
            {dashboardData && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Overdue Controls */}
                <Card className="bg-slate-800/50 border-slate-700">
                  <CardHeader>
                    <CardTitle className="text-white flex items-center">
                      <AlertTriangle className="h-5 w-5 mr-2 text-yellow-400" />
                      Overdue Controls
                    </CardTitle>
                    <CardDescription className="text-slate-400">
                      Controls past their due date
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4">
                      {dashboardData.overdue_controls.slice(0, 5).map((control) => (
                        <div key={control.id} className="flex items-center justify-between p-3 bg-slate-800/50 rounded-lg">
                          <div className="space-y-1">
                            <p className="text-white font-medium">{control.control_id}</p>
                            <p className="text-slate-400 text-sm">{control.title}</p>
                            <div className="flex items-center space-x-2">
                              <Badge variant="outline" className={getStatusColor(control.status)}>
                                {getStatusIcon(control.status)}
                                <span className="ml-1">{control.status.replace('_', ' ')}</span>
                              </Badge>
                              <span className="text-slate-400 text-xs">
                                Due: {new Date(control.due_date!).toLocaleDateString()}
                              </span>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-blue-600 text-sm">{control.owner_name || 'Unassigned'}</p>
                            <p className="text-slate-400 text-xs">{control.framework_name}</p>
                          </div>
                        </div>
                      ))}
                      {dashboardData.overdue_controls.length === 0 && (
                        <p className="text-slate-400 text-center py-4">No overdue controls</p>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Recent Evidence */}
                <Card className="bg-slate-800/50 border-slate-700">
                  <CardHeader>
                    <CardTitle className="text-white flex items-center">
                      <FileText className="h-5 w-5 mr-2 text-green-400" />
                      Recent Evidence
                    </CardTitle>
                    <CardDescription className="text-slate-400">
                      Latest evidence uploads
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4">
                      {dashboardData.recent_evidence.slice(0, 5).map((evidence) => (
                        <div key={evidence.id} className="flex items-center justify-between p-3 bg-slate-800/50 rounded-lg">
                          <div className="space-y-1">
                            <p className="text-white font-medium">{evidence.file_name}</p>
                            <p className="text-slate-400 text-sm">{evidence.control_title}</p>
                            <div className="flex items-center space-x-2">
                              <Badge variant="outline" className="bg-blue-500/20 text-blue-400 border-blue-500">
                                {evidence.evidence_type}
                              </Badge>
                              <span className="text-slate-400 text-xs">
                                v{evidence.version}
                              </span>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-blue-600 text-sm">{evidence.uploaded_by_name}</p>
                            <p className="text-slate-400 text-xs">
                              {new Date(evidence.uploaded_at).toLocaleDateString()}
                            </p>
                          </div>
                        </div>
                      ))}
                      {dashboardData.recent_evidence.length === 0 && (
                        <p className="text-slate-400 text-center py-4">No recent evidence</p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </TabsContent>

          <TabsContent value="controls" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Control Status Management</CardTitle>
                <CardDescription className="text-slate-400">
                  Manage compliance control status and assignments
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-slate-700">
                        <TableHead className="text-blue-600">Control ID</TableHead>
                        <TableHead className="text-blue-600">Title</TableHead>
                        <TableHead className="text-blue-600">Family</TableHead>
                        <TableHead className="text-blue-600">Status</TableHead>
                        <TableHead className="text-blue-600">Owner</TableHead>
                        <TableHead className="text-blue-600">Due Date</TableHead>
                        <TableHead className="text-blue-600">Evidence</TableHead>
                        <TableHead className="text-blue-600">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {controlStatus.map((control) => (
                        <TableRow key={control.id} className="border-slate-700">
                          <TableCell className="text-blue-600 font-mono">
                            {control.control_id}
                          </TableCell>
                          <TableCell className="text-blue-600 max-w-xs">
                            <div className="truncate" title={control.title}>
                              {control.title}
                            </div>
                          </TableCell>
                          <TableCell className="text-blue-600">
                            {control.family}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={getStatusColor(control.status)}>
                              {getStatusIcon(control.status)}
                              <span className="ml-1">{control.status.replace('_', ' ')}</span>
                            </Badge>
                          </TableCell>
                          <TableCell className="text-blue-600">
                            {control.owner_name || 'Unassigned'}
                          </TableCell>
                          <TableCell className="text-blue-600">
                            {control.due_date ? new Date(control.due_date).toLocaleDateString() : '-'}
                          </TableCell>
                          <TableCell className="text-blue-600">
                            <Badge variant="outline" className="bg-purple-500/20 text-purple-400 border-purple-500">
                              {control.evidence_count} files
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex space-x-2">
                              <Button
                                size="sm"
                                variant="outline"
                                className="border-blue-600 text-blue-400 hover:bg-blue-900/20"
                                onClick={() => {
                                  // TODO: Open status update modal
                                  const newStatus = prompt('Enter new status (compliant, partial, non_compliant, not_applicable, pending):');
                                  if (newStatus) {
                                    updateControlStatus(control.control_id, newStatus);
                                  }
                                }}
                              >
                                Update
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="border-green-600 text-green-400 hover:bg-green-900/20"
                                onClick={() => {
                                  // TODO: Open evidence upload modal
                                  const fileInput = document.createElement('input');
                                  fileInput.type = 'file';
                                  fileInput.onchange = (e) => {
                                    const file = (e.target as HTMLInputElement).files?.[0];
                                    if (file) {
                                      uploadEvidence(control.control_id, file, 'document');
                                    }
                                  };
                                  fileInput.click();
                                }}
                                disabled={uploadingEvidence}
                              >
                                <Upload className="h-3 w-3 mr-1" />
                                Evidence
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="evidence" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Evidence Repository</CardTitle>
                <CardDescription className="text-slate-400">
                  View and manage compliance evidence files
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-slate-700">
                        <TableHead className="text-blue-600">File Name</TableHead>
                        <TableHead className="text-blue-600">Control</TableHead>
                        <TableHead className="text-blue-600">Type</TableHead>
                        <TableHead className="text-blue-600">Size</TableHead>
                        <TableHead className="text-blue-600">Version</TableHead>
                        <TableHead className="text-blue-600">Uploaded By</TableHead>
                        <TableHead className="text-blue-600">Date</TableHead>
                        <TableHead className="text-blue-600">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {evidence.slice(0, 20).map((item) => (
                        <TableRow key={item.id} className="border-slate-700">
                          <TableCell className="text-blue-600">
                            {item.file_name}
                          </TableCell>
                          <TableCell className="text-blue-600 font-mono">
                            {item.control_id}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="bg-blue-500/20 text-blue-400 border-blue-500">
                              {item.evidence_type}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-blue-600">
                            {(item.file_size_bytes / 1024).toFixed(1)} KB
                          </TableCell>
                          <TableCell className="text-blue-600">
                            v{item.version}
                          </TableCell>
                          <TableCell className="text-blue-600">
                            {item.uploaded_by_name}
                          </TableCell>
                          <TableCell className="text-blue-600">
                            {new Date(item.uploaded_at).toLocaleDateString()}
                          </TableCell>
                          <TableCell>
                            <Button
                              size="sm"
                              variant="outline"
                              className="border-green-600 text-green-400 hover:bg-green-900/20"
                              onClick={() => {
                                window.open(`/api/compliance/evidence/${tenantId}/${item.id}/download`, '_blank');
                              }}
                            >
                              <Download className="h-3 w-3 mr-1" />
                              Download
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="reports" className="space-y-6">
            <Card className="bg-slate-800/50 border-slate-700">
              <CardHeader>
                <CardTitle className="text-white">Compliance Reports</CardTitle>
                <CardDescription className="text-slate-400">
                  Generate and export compliance reports
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {frameworks.map(framework => (
                    <Card key={framework.id} className="bg-slate-800/50 border-slate-700">
                      <CardHeader>
                        <CardTitle className="text-white text-lg">{framework.name}</CardTitle>
                        <CardDescription className="text-slate-400">
                          v{framework.version} - {framework.description}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-blue-600">Compliance Score:</span>
                          <span className="text-white font-bold">
                            {calculateComplianceScore(framework.name)}%
                          </span>
                        </div>
                        <Button
                          onClick={() => exportCompliance(framework.name)}
                          disabled={exportingCompliance}
                          className="w-full bg-blue-600 hover:bg-blue-700"
                        >
                          <Download className="h-4 w-4 mr-2" />
                          {exportingCompliance ? 'Generating...' : 'Export Report'}
                        </Button>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

export default ComplianceDashboard;