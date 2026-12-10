import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Download, FileText, Image, Shield, Clock, AlertTriangle, CheckCircle, Lock, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { ServerSideExportService, ExportJob } from '@/services/ServerSideExportService';

export function ReportExportPanel() {
  const [exportJobs, setExportJobs] = useState<ExportJob[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<'pdf' | 'png' | 'jpeg'>('pdf');
  const [redactPII, setRedactPII] = useState(true); // Default redaction ON
  const [watermark, setWatermark] = useState('CONFIDENTIAL');
  const [customWatermark, setCustomWatermark] = useState('');
  const [showRedactionDialog, setShowRedactionDialog] = useState(false);
  const [pendingRedactionChange, setPendingRedactionChange] = useState(false);
  
  // Mock user role - in real implementation, this would come from auth context
  const [userRole] = useState<'admin' | 'user'>('user'); // Change to 'admin' to test admin flow

  useEffect(() => {
    loadExportJobs();
    const interval = setInterval(refreshJobs, 5000);
    return () => clearInterval(interval);
  }, []);

  const loadExportJobs = async () => {
    // Load from localStorage for demo
    const saved = localStorage.getItem('aegis_export_jobs');
    if (saved) {
      setExportJobs(JSON.parse(saved));
    }
  };

  const refreshJobs = async () => {
    // In a real implementation, this would poll the server for job status
    const jobs = [...exportJobs];
    let updated = false;

    jobs.forEach(job => {
      if (job.status === 'pending' || job.status === 'processing') {
        // Simulate job completion after 10 seconds
        const age = Date.now() - new Date(job.createdAt).getTime();
        if (age > 10000) {
          job.status = 'completed';
          job.downloadUrl = `/api/exports/download/${job.id}`;
          job.expiresAt = new Date(Date.now() + 3600000).toISOString(); // 1 hour
          updated = true;
        } else if (age > 5000 && job.status === 'pending') {
          job.status = 'processing';
          updated = true;
        }
      }
    });

    if (updated) {
      setExportJobs(jobs);
      localStorage.setItem('aegis_export_jobs', JSON.stringify(jobs));
    }
  };

  const handleRedactionToggle = (checked: boolean | 'indeterminate') => {
    const isChecked = checked === true;
    
    if (!isChecked && userRole !== 'admin') {
      // Non-admin trying to disable redaction - show warning and prevent
      toast.error('Access Denied', {
        description: 'Only administrators can disable PII redaction for security compliance.',
      });
      return;
    }
    
    if (!isChecked && userRole === 'admin') {
      // Admin trying to disable redaction - require confirmation
      setPendingRedactionChange(isChecked);
      setShowRedactionDialog(true);
      return;
    }
    
    // Enabling redaction is always allowed
    setRedactPII(isChecked);
  };

  const confirmRedactionDisable = () => {
    setRedactPII(pendingRedactionChange);
    setShowRedactionDialog(false);
    toast.warning('PII Redaction Disabled', {
      description: 'Reports will include unredacted sensitive information. Use with extreme caution.',
    });
  };

  const cancelRedactionDisable = () => {
    setShowRedactionDialog(false);
    setPendingRedactionChange(false);
  };

  const handleExport = async (reportType: string) => {
    setIsExporting(true);

    try {
      // Validate export request
      await ServerSideExportService.validateExportRequest(redactPII, userRole);
      const finalRedactPII = !redactPII && userRole !== 'admin' ? true : redactPII;

      // Generate report content with metadata
      const reportContent = ServerSideExportService.generateReportContent(
        reportType,
        finalRedactPII,
        customWatermark || watermark,
        'demo-tenant-001', // In real app, get from auth context
        'user-123' // In real app, get from auth context
      );
      
      if (!reportContent) {
        throw new Error('Invalid report type');
      }

      // Show initial toast with security status
      toast.info('Export Started', {
        description: `Generating ${reportContent.title} in ${exportFormat.toUpperCase()} format with ${finalRedactPII ? 'PII redaction enabled' : 'PII redaction DISABLED'}...`,
      });

      // Create new export job with metadata
      const newJob: ExportJob = {
        id: Math.random().toString(36).substr(2, 9),
        format: exportFormat,
        reportType,
        status: 'pending',
        createdAt: new Date().toISOString(),
        filename: `${reportType}-report-${Date.now()}.${exportFormat}`,
        metadata: reportContent.metadata
      };

      // Log export activity for audit
      ServerSideExportService.logExportActivity(newJob, 'user-123');

      const updatedJobs = [newJob, ...exportJobs];
      setExportJobs(updatedJobs);
      localStorage.setItem('aegis_export_jobs', JSON.stringify(updatedJobs));

      // Simulate export processing
      setTimeout(() => {
        // Update job to processing
        const jobs = [...updatedJobs];
        const job = jobs.find(j => j.id === newJob.id);
        if (job) {
          job.status = 'processing';
          setExportJobs(jobs);
          localStorage.setItem('aegis_export_jobs', JSON.stringify(jobs));
          
          toast.info('Processing Report', {
            description: 'Applying watermarks, security settings, and audit metadata...',
          });
        }
      }, 2000);

      // Simulate export completion
      setTimeout(() => {
        // Generate the actual file content with metadata footer
        const fileContent = JSON.stringify(reportContent, null, 2);
        const blob = new Blob([fileContent], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        // Update job to completed
        const jobs = [...updatedJobs];
        const job = jobs.find(j => j.id === newJob.id);
        if (job) {
          job.status = 'completed';
          job.downloadUrl = url;
          job.expiresAt = new Date(Date.now() + 3600000).toISOString(); // 1 hour
          setExportJobs(jobs);
          localStorage.setItem('aegis_export_jobs', JSON.stringify(jobs));
          
          toast.success('Export Complete', {
            description: `${reportContent.title} is ready for download with audit metadata. Link expires in 1 hour.`,
            action: {
              label: 'Download',
              onClick: () => handleDownload(job)
            }
          });
        }
      }, 5000);

    } catch (error) {
      console.error('Export failed:', error);
      
      const failedJob: ExportJob = {
        id: Math.random().toString(36).substr(2, 9),
        format: exportFormat,
        reportType,
        status: 'failed',
        createdAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Export failed'
      };

      const updatedJobs = [failedJob, ...exportJobs];
      setExportJobs(updatedJobs);
      localStorage.setItem('aegis_export_jobs', JSON.stringify(updatedJobs));

      toast.error('Export Failed', {
        description: error instanceof Error ? error.message : 'An error occurred during export',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownload = async (job: ExportJob) => {
    if (!job.downloadUrl) {
      toast.error('Download Failed', {
        description: 'Download URL is not available',
      });
      return;
    }

    try {
      // For demo purposes, we'll download the JSON content
      // In production, this would fetch from the actual download URL
      const reportContent = ServerSideExportService.generateReportContent(
        job.reportType,
        job.metadata?.redaction_applied ?? true,
        'CONFIDENTIAL',
        job.metadata?.tenant_id ?? 'demo-tenant',
        job.metadata?.user_id
      );
      
      if (!reportContent) {
        throw new Error('Report content not found');
      }

      const fileContent = JSON.stringify(reportContent, null, 2);
      const blob = new Blob([fileContent], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      const a = document.createElement('a');
      a.href = url;
      a.download = job.filename || `report.${job.format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast.success('Download Started', {
        description: `${job.filename} with audit metadata is being downloaded`,
      });

    } catch (error) {
      console.error('Download failed:', error);
      toast.error('Download Failed', {
        description: error instanceof Error ? error.message : 'An error occurred during download',
      });
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return <CheckCircle className="h-4 w-4 text-green-600" />;
      case 'processing':
        return <Clock className="h-4 w-4 text-blue-600 animate-spin" />;
      case 'failed':
        return <AlertTriangle className="h-4 w-4 text-red-600" />;
      default:
        return <Clock className="h-4 w-4 text-gray-600" />;
    }
  };

  const getStatusBadge = (status: string) => {
    const variants = {
      pending: 'secondary',
      processing: 'default',
      completed: 'default',
      failed: 'destructive'
    } as const;

    return (
      <Badge variant={variants[status as keyof typeof variants] || 'secondary'}>
        {status.charAt(0).toUpperCase() + status.slice(1)}
      </Badge>
    );
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-white">
            <FileText className="h-5 w-5" />
            Secure Report Export
          </CardTitle>
          <CardDescription className="text-slate-400">
            Export reports with mandatory PII redaction, watermarks, audit metadata, and secure download links
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="export" className="w-full">
            <TabsList className="grid w-full grid-cols-2 bg-slate-800/50 border border-slate-700">
              <TabsTrigger value="export" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">Export Settings</TabsTrigger>
              <TabsTrigger value="jobs" className="data-[state=active]:bg-blue-600 data-[state=active]:text-white">Export History</TabsTrigger>
            </TabsList>

            <TabsContent value="export" className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="format" className="text-blue-600">Export Format</Label>
                  <Select value={exportFormat} onValueChange={(value) => setExportFormat(value as 'pdf' | 'png' | 'jpeg')}>
                    <SelectTrigger className="bg-slate-800/50 border-slate-600 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-800 border-slate-700">
                      <SelectItem value="pdf">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4" />
                          PDF Document
                        </div>
                      </SelectItem>
                      <SelectItem value="png">
                        <div className="flex items-center gap-2">
                          <Image className="h-4 w-4" />
                          PNG Image
                        </div>
                      </SelectItem>
                      <SelectItem value="jpeg">
                        <div className="flex items-center gap-2">
                          <Image className="h-4 w-4" />
                          JPEG Image
                        </div>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="watermark" className="text-blue-600">Watermark</Label>
                  <Select value={watermark} onValueChange={setWatermark}>
                    <SelectTrigger className="bg-slate-800/50 border-slate-600 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-800 border-slate-700">
                      <SelectItem value="CONFIDENTIAL">CONFIDENTIAL</SelectItem>
                      <SelectItem value="INTERNAL USE ONLY">INTERNAL USE ONLY</SelectItem>
                      <SelectItem value="DRAFT">DRAFT</SelectItem>
                      <SelectItem value="custom">Custom Watermark</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {watermark === 'custom' && (
                <div className="space-y-2">
                  <Label htmlFor="customWatermark" className="text-blue-600">Custom Watermark Text</Label>
                  <Input
                    id="customWatermark"
                    value={customWatermark}
                    onChange={(e) => setCustomWatermark(e.target.value)}
                    placeholder="Enter custom watermark text"
                    className="bg-slate-800/50 border-slate-600 text-white"
                  />
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between p-3 bg-slate-800/30 rounded-lg border border-slate-600">
                  <div className="flex items-center space-x-3">
                    <Checkbox
                      id="redactPII"
                      checked={redactPII}
                      onCheckedChange={handleRedactionToggle}
                    />
                    <Label htmlFor="redactPII" className="flex items-center gap-2 text-blue-600">
                      {redactPII ? (
                        <Lock className="h-4 w-4 text-green-500" />
                      ) : (
                        <Unlock className="h-4 w-4 text-red-500" />
                      )}
                      Redact PII (SSN, Credit Cards, Emails, Phone Numbers)
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={redactPII ? "default" : "destructive"}>
                      {redactPII ? "SECURE" : "UNREDACTED"}
                    </Badge>
                    {userRole !== 'admin' && (
                      <Badge variant="secondary" className="text-xs">
                        Admin Required to Disable
                      </Badge>
                    )}
                  </div>
                </div>
                
                <div className="text-xs text-slate-400 pl-7">
                  {redactPII 
                    ? "✓ PII redaction is enabled for compliance and security"
                    : "⚠️ PII redaction is disabled - sensitive data will be included in exports"
                  }
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-blue-600">Export Reports</Label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <Button
                    onClick={() => handleExport('current')}
                    disabled={isExporting}
                    variant="outline"
                    className="border-blue-600 text-blue-400 hover:bg-blue-900/20"
                  >
                    <FileText className="h-4 w-4 mr-2" />
                    Current Dashboard
                  </Button>
                  <Button
                    onClick={() => handleExport('compliance')}
                    disabled={isExporting}
                    variant="outline"
                    className="border-blue-600 text-blue-400 hover:bg-blue-900/20"
                  >
                    <Shield className="h-4 w-4 mr-2" />
                    Compliance Report
                  </Button>
                  <Button
                    onClick={() => handleExport('security')}
                    disabled={isExporting}
                    variant="outline"
                    className="border-blue-600 text-blue-400 hover:bg-blue-900/20"
                  >
                    <AlertTriangle className="h-4 w-4 mr-2" />
                    Security Summary
                  </Button>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="jobs" className="space-y-4">
              <div className="space-y-2">
                {exportJobs.length === 0 ? (
                  <div className="text-center py-8 text-slate-400">
                    No export jobs yet. Create your first export from the Export Settings tab.
                  </div>
                ) : (
                  exportJobs.map((job) => (
                    <Card key={job.id} className="bg-slate-800/50 border-slate-700">
                      <CardContent className="pt-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            {getStatusIcon(job.status)}
                            <div>
                              <div className="font-medium text-white">
                                {job.filename || `Report.${job.format}`}
                              </div>
                              <div className="text-sm text-slate-400">
                                Created: {new Date(job.createdAt).toLocaleString()}
                                {job.expiresAt && (
                                  <span className="ml-2">
                                    • Expires: {new Date(job.expiresAt).toLocaleString()}
                                  </span>
                                )}
                              </div>
                              {job.metadata && (
                                <div className="text-xs text-slate-500 mt-1">
                                  Model: {job.metadata.model_version} • 
                                  Tenant: {job.metadata.tenant_id} • 
                                  Redacted: {job.metadata.redaction_applied ? 'Yes' : 'No'} •
                                  Export ID: {job.metadata.export_id}
                                </div>
                              )}
                              {job.error && (
                                <div className="text-sm text-red-600 mt-1">
                                  Error: {job.error}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {job.metadata?.redaction_applied && (
                              <Badge variant="default" className="text-xs bg-green-600">
                                <Lock className="h-3 w-3 mr-1" />
                                SECURE
                              </Badge>
                            )}
                            {getStatusBadge(job.status)}
                            {job.status === 'completed' && job.downloadUrl && (
                              <Button
                                size="sm"
                                onClick={() => handleDownload(job)}
                                className="bg-blue-600 hover:bg-blue-700"
                              >
                                <Download className="h-4 w-4 mr-1" />
                                Download
                              </Button>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* Admin Confirmation Dialog for Disabling Redaction */}
      <AlertDialog open={showRedactionDialog} onOpenChange={setShowRedactionDialog}>
        <AlertDialogContent className="bg-slate-800 border-slate-700">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-white flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-500" />
              Disable PII Redaction?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-slate-300">
              <strong>WARNING:</strong> You are about to disable PII redaction for report exports. 
              This means sensitive information including SSNs, credit card numbers, email addresses, 
              and phone numbers will be included in exported reports without redaction.
              <br /><br />
              <strong>Security Implications:</strong>
              <ul className="list-disc list-inside mt-2 space-y-1">
                <li>Exported reports will contain unredacted sensitive data</li>
                <li>This action will be logged for audit purposes</li>
                <li>Reports must be handled according to data protection policies</li>
                <li>Consider if this is necessary for your use case</li>
              </ul>
              <br />
              Are you sure you want to proceed?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={cancelRedactionDisable} className="bg-slate-700 text-white border-slate-600">
              Cancel - Keep Redaction Enabled
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={confirmRedactionDisable}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <Unlock className="h-4 w-4 mr-2" />
              Disable Redaction
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default ReportExportPanel;