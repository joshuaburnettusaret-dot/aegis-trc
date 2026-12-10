import { toast } from 'sonner';

export interface ExportMetadata {
  model_version: string;
  model_hash: string;
  timestamp: string;
  tenant_id: string;
  export_id: string;
  redaction_applied: boolean;
  watermark_applied: boolean;
  user_id?: string;
}

export interface ExportJob {
  id: string;
  format: string;
  reportType: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  downloadUrl?: string;
  createdAt: string;
  expiresAt?: string;
  filename?: string;
  error?: string;
  metadata?: ExportMetadata;
}

export interface ReportContent {
  title: string;
  generatedAt: string;
  watermark: string;
  redactPII: boolean;
  sections: Array<{
    name: string;
    content: string;
  }>;
  metadata: ExportMetadata;
}

export class ServerSideExportService {
  private static readonly MODEL_VERSION = '2.1.3';
  private static readonly MODEL_HASH = 'sha256:a8f5f167f44f4964e6c998dee827110c';
  
  static generateMetadata(tenantId: string, redactionApplied: boolean, watermarkApplied: boolean, userId?: string): ExportMetadata {
    return {
      model_version: this.MODEL_VERSION,
      model_hash: this.MODEL_HASH,
      timestamp: new Date().toISOString(),
      tenant_id: tenantId,
      export_id: Math.random().toString(36).substr(2, 16),
      redaction_applied: redactionApplied,
      watermark_applied: watermarkApplied,
      user_id: userId
    };
  }

  static generateReportContent(
    reportType: string, 
    redactPII: boolean, 
    watermark: string,
    tenantId: string = 'demo-tenant',
    userId?: string
  ): ReportContent | null {
    const timestamp = new Date().toISOString();
    const metadata = this.generateMetadata(tenantId, redactPII, !!watermark, userId);

    const baseContent = {
      generatedAt: timestamp,
      watermark,
      redactPII,
      metadata
    };

    switch (reportType) {
      case 'current':
        return {
          ...baseContent,
          title: 'Current Dashboard Report',
          sections: [
            {
              name: 'Executive Summary',
              content: redactPII 
                ? 'Overview of current security posture and key metrics from the dashboard. [PII REDACTED]'
                : 'Overview of current security posture and key metrics from the dashboard. Contact: admin@company.com'
            },
            {
              name: 'Critical Threats',
              content: 'Analysis of 12 critical threats currently active in the environment.'
            },
            {
              name: 'Active Incidents',
              content: 'Details of 3 active security incidents requiring immediate attention.'
            },
            {
              name: 'Asset Monitoring',
              content: 'Status of 1,247 monitored assets across the infrastructure.'
            },
            {
              name: 'Risk Score Analysis',
              content: 'Current risk score: 73/100 (Medium risk level) with trending data.'
            },
            {
              name: 'Recommendations',
              content: 'Prioritized action items based on current threat landscape.'
            },
            {
              name: 'Export Metadata',
              content: `Report generated with model version ${metadata.model_version} (${metadata.model_hash}) at ${metadata.timestamp} for tenant ${metadata.tenant_id}. Export ID: ${metadata.export_id}. Redaction: ${metadata.redaction_applied ? 'ENABLED' : 'DISABLED'}.`
            }
          ]
        };
      
      case 'compliance':
        return {
          ...baseContent,
          title: 'Compliance Report',
          sections: [
            {
              name: 'Regulatory Framework',
              content: 'Compliance status across NIST CSF, ISO 27001, SOC 2, and GDPR frameworks.'
            },
            {
              name: 'Control Assessment',
              content: 'Evaluation of 156 security controls with 94% compliance rate.'
            },
            {
              name: 'Audit Findings',
              content: '8 findings identified: 2 high priority, 4 medium priority, 2 low priority.'
            },
            {
              name: 'Policy Adherence',
              content: redactPII 
                ? 'Analysis of policy compliance across all organizational units. [CONTACT INFO REDACTED]'
                : 'Analysis of policy compliance across all organizational units. Contact DPO: privacy@company.com'
            },
            {
              name: 'Remediation Plan',
              content: 'Timeline and action items for addressing compliance gaps.'
            },
            {
              name: 'Certification Status',
              content: 'Current certifications and upcoming renewal requirements.'
            },
            {
              name: 'Export Metadata',
              content: `Report generated with model version ${metadata.model_version} (${metadata.model_hash}) at ${metadata.timestamp} for tenant ${metadata.tenant_id}. Export ID: ${metadata.export_id}. Redaction: ${metadata.redaction_applied ? 'ENABLED' : 'DISABLED'}.`
            }
          ]
        };
      
      case 'security':
        return {
          ...baseContent,
          title: 'Security Summary Report',
          sections: [
            {
              name: 'Threat Landscape',
              content: 'Analysis of threat trends over the past 30 days with severity breakdown.'
            },
            {
              name: 'Vulnerability Assessment',
              content: 'Summary of identified vulnerabilities: 45 critical, 128 high, 267 medium.'
            },
            {
              name: 'Incident Response',
              content: 'Overview of incident response activities and mean time to resolution.'
            },
            {
              name: 'Security Operations',
              content: redactPII 
                ? 'SOC performance metrics including alert volume and false positive rate. [ANALYST DETAILS REDACTED]'
                : 'SOC performance metrics including alert volume and false positive rate. Lead Analyst: john.doe@company.com'
            },
            {
              name: 'Access Control Review',
              content: 'Analysis of user access patterns and privilege escalation events.'
            },
            {
              name: 'Security Posture Score',
              content: 'Overall security posture: 7.8/10 with improvement recommendations.'
            },
            {
              name: 'Export Metadata',
              content: `Report generated with model version ${metadata.model_version} (${metadata.model_hash}) at ${metadata.timestamp} for tenant ${metadata.tenant_id}. Export ID: ${metadata.export_id}. Redaction: ${metadata.redaction_applied ? 'ENABLED' : 'DISABLED'}.`
            }
          ]
        };
      
      default:
        return null;
    }
  }

  static async validateExportRequest(redactPII: boolean, userRole: string): Promise<boolean> {
    // If redaction is disabled and user is not admin, require confirmation
    if (!redactPII && userRole !== 'admin') {
      toast.error('Access Denied', {
        description: 'Only administrators can disable PII redaction. Export will proceed with redaction enabled.',
      });
      return false;
    }
    
    return true;
  }

  static logExportActivity(exportJob: ExportJob, userId?: string): void {
    // In a real implementation, this would send to audit service
    console.log('AUDIT LOG - Export Activity:', {
      timestamp: new Date().toISOString(),
      event: 'report_export',
      export_id: exportJob.id,
      user_id: userId,
      tenant_id: exportJob.metadata?.tenant_id,
      redaction_status: exportJob.metadata?.redaction_applied ? 'enabled' : 'disabled',
      report_type: exportJob.reportType,
      format: exportJob.format,
      model_version: exportJob.metadata?.model_version,
      model_hash: exportJob.metadata?.model_hash
    });
  }
}