import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { 
  FileText, 
  Download, 
  Calendar, 
  TrendingUp, 
  AlertTriangle,
  CheckCircle,
  Clock
} from 'lucide-react';
import { ReportExportPanel } from '@/components/ReportExportPanel';
import { toast } from 'sonner';

export function ReportsView() {
  // Mock report data with detailed content
  const reports = [
    {
      id: '1',
      name: 'Monthly Security Assessment',
      type: 'Security Report',
      generated: new Date('2024-01-15'),
      status: 'completed',
      size: '2.4 MB',
      format: 'PDF',
      content: {
        title: 'Monthly Security Assessment Report',
        period: 'January 2024',
        generatedAt: new Date('2024-01-15').toISOString(),
        sections: [
          {
            name: 'Executive Summary',
            content: 'Comprehensive security assessment for January 2024 covering all critical systems and infrastructure.'
          },
          {
            name: 'Threat Analysis',
            content: 'Identified 47 potential threats: 8 critical, 15 high, 18 medium, 6 low priority.'
          },
          {
            name: 'Vulnerability Assessment',
            content: 'Scanned 1,247 assets, discovered 89 vulnerabilities requiring remediation.'
          },
          {
            name: 'Incident Summary',
            content: 'Responded to 12 security incidents with average resolution time of 4.2 hours.'
          },
          {
            name: 'Security Posture',
            content: 'Overall security score: 8.2/10, improved from 7.8/10 last month.'
          },
          {
            name: 'Recommendations',
            content: 'Priority actions: Patch 8 critical vulnerabilities, update firewall rules, enhance monitoring coverage.'
          }
        ],
        metrics: {
          threatsDetected: 47,
          incidentsResolved: 12,
          vulnerabilitiesFound: 89,
          assetsScanned: 1247,
          securityScore: 8.2
        }
      }
    },
    {
      id: '2',
      name: 'Asset Risk Analysis',
      type: 'Risk Report',
      generated: new Date('2024-01-10'),
      status: 'completed',
      size: '1.8 MB',
      format: 'Excel',
      content: {
        title: 'Asset Risk Analysis Report',
        period: 'Q1 2024',
        generatedAt: new Date('2024-01-10').toISOString(),
        sections: [
          {
            name: 'Risk Overview',
            content: 'Comprehensive risk analysis across 1,247 organizational assets.'
          },
          {
            name: 'High-Risk Assets',
            content: '23 assets identified as high-risk requiring immediate attention and remediation.'
          },
          {
            name: 'Risk Distribution',
            content: 'Critical: 23 assets, High: 156 assets, Medium: 487 assets, Low: 581 assets.'
          },
          {
            name: 'Vulnerability Correlation',
            content: 'Analysis of vulnerabilities mapped to asset criticality and business impact.'
          },
          {
            name: 'Risk Trends',
            content: 'Risk score trending downward from 7.5 to 6.8 over the past quarter.'
          },
          {
            name: 'Mitigation Strategies',
            content: 'Recommended controls and security measures to reduce organizational risk exposure.'
          }
        ],
        metrics: {
          totalAssets: 1247,
          criticalRiskAssets: 23,
          highRiskAssets: 156,
          mediumRiskAssets: 487,
          lowRiskAssets: 581,
          overallRiskScore: 6.8
        }
      }
    },
    {
      id: '3',
      name: 'Compliance Audit Report',
      type: 'Compliance Report',
      generated: new Date('2024-01-05'),
      status: 'completed',
      size: '3.2 MB',
      format: 'PDF',
      content: {
        title: 'Compliance Audit Report',
        period: 'Annual 2024',
        generatedAt: new Date('2024-01-05').toISOString(),
        sections: [
          {
            name: 'Audit Scope',
            content: 'Comprehensive audit covering SOC 2, ISO 27001, NIST CSF, and GDPR compliance frameworks.'
          },
          {
            name: 'Compliance Status',
            content: 'Overall compliance rate: 94% across all frameworks with 156 controls evaluated.'
          },
          {
            name: 'Findings Summary',
            content: '12 findings identified: 2 critical, 5 high priority, 3 medium priority, 2 low priority.'
          },
          {
            name: 'Control Effectiveness',
            content: 'Analysis of control implementation and operational effectiveness across all domains.'
          },
          {
            name: 'Gap Analysis',
            content: 'Identified gaps in access control management and incident response procedures.'
          },
          {
            name: 'Remediation Plan',
            content: 'Detailed action plan with timelines for addressing all identified compliance gaps.'
          }
        ],
        metrics: {
          frameworksAudited: 4,
          controlsEvaluated: 156,
          complianceRate: 94,
          findingsTotal: 12,
          criticalFindings: 2,
          highPriorityFindings: 5
        }
      }
    }
  ];

  const handleDownload = (report: typeof reports[0]) => {
    try {
      // Show initial toast
      toast.info('Download Started', {
        description: `Preparing ${report.name} for download...`,
      });

      // Generate the report content as JSON
      const reportData = {
        ...report.content,
        metadata: {
          reportId: report.id,
          reportName: report.name,
          reportType: report.type,
          generatedDate: report.generated.toISOString(),
          downloadedAt: new Date().toISOString(),
          downloadedBy: 'Current User',
          format: report.format,
          fileSize: report.size
        }
      };

      // Create blob and download
      const jsonContent = JSON.stringify(reportData, null, 2);
      const blob = new Blob([jsonContent], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      const a = document.createElement('a');
      a.href = url;
      a.download = `${report.name.replace(/\s+/g, '_')}_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      // Show success toast
      toast.success('Download Complete', {
        description: `${report.name} has been downloaded successfully.`,
      });

      // Log download activity
      console.log('Report downloaded:', {
        reportId: report.id,
        reportName: report.name,
        timestamp: new Date().toISOString(),
        user: 'Current User'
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
        return <CheckCircle className="h-4 w-4 text-green-400" />;
      case 'processing':
        return <Clock className="h-4 w-4 text-blue-400" />;
      case 'failed':
        return <AlertTriangle className="h-4 w-4 text-red-400" />;
      default:
        return <Clock className="h-4 w-4 text-gray-400" />;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
        return 'text-green-400 border-green-500';
      case 'processing':
        return 'text-blue-400 border-blue-500';
      case 'failed':
        return 'text-red-400 border-red-500';
      default:
        return 'text-gray-400 border-gray-500';
    }
  };

  return (
    <div className="space-y-6">
      {/* Report Export Panel */}
      <ReportExportPanel />

      {/* Recent Reports */}
      <Card className="bg-slate-800 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white flex items-center gap-2">
            <FileText className="h-5 w-5 text-blue-400" />
            Recent Reports
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {reports.map((report) => (
              <div
                key={report.id}
                className="p-4 bg-slate-900/50 rounded border border-slate-700 hover:border-slate-600 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <FileText className="h-8 w-8 text-blue-400" />
                    <div>
                      <h3 className="text-white font-medium">{report.name}</h3>
                      <p className="text-slate-400 text-sm">{report.type}</p>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-4">
                    <div className="text-right text-sm">
                      <div className="text-blue-600">{report.size}</div>
                      <div className="text-slate-400">{report.format}</div>
                    </div>
                    
                    <Badge variant="outline" className={getStatusColor(report.status)}>
                      {getStatusIcon(report.status)}
                      <span className="ml-1">{report.status}</span>
                    </Badge>
                    
                    <Button
                      size="sm"
                      onClick={() => handleDownload(report)}
                      className="bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      <Download className="h-4 w-4 mr-1" />
                      Download
                    </Button>
                  </div>
                </div>
                
                <div className="mt-3 flex items-center gap-4 text-sm text-slate-400">
                  <div className="flex items-center gap-1">
                    <Calendar className="h-4 w-4" />
                    Generated: {report.generated.toLocaleDateString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Report Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="bg-slate-800 border-slate-700">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-blue-600">Total Reports</CardTitle>
            <FileText className="h-4 w-4 text-blue-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-white">247</div>
            <p className="text-xs text-slate-400">+12 this month</p>
          </CardContent>
        </Card>

        <Card className="bg-slate-800 border-slate-700">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-blue-600">Export Success Rate</CardTitle>
            <TrendingUp className="h-4 w-4 text-green-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-white">98.5%</div>
            <Progress value={98.5} className="h-2 mt-2" />
          </CardContent>
        </Card>

        <Card className="bg-slate-800 border-slate-700">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-blue-600">Avg Generation Time</CardTitle>
            <Clock className="h-4 w-4 text-yellow-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-white">18s</div>
            <p className="text-xs text-slate-400">Under 30s target</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default ReportsView;