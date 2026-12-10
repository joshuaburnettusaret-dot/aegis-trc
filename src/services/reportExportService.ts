import jsPDF from 'jspdf';
import * as XLSX from 'xlsx';

export interface ExportJob {
  id: string;
  type: 'pdf' | 'json' | 'excel';
  status: 'pending' | 'processing' | 'completed' | 'failed';
  progress: number;
  downloadUrl?: string;
  createdAt: Date;
  completedAt?: Date;
  error?: string;
}

export interface CRQReportData {
  summary: {
    totalAssets: number;
    averageCRQScore: number;
    highRiskAssets: number;
    criticalVulnerabilities: number;
  };
  assets: Array<{
    id: string;
    name: string;
    type: string;
    crqScore: number;
    riskLevel: string;
    vulnerabilities: number;
    threats: number;
    lastAssessment: Date;
  }>;
  vulnerabilities: Array<{
    cveId: string;
    severity: string;
    cvssScore: number;
    affectedAssets: string[];
    description: string;
  }>;
  threats: Array<{
    type: string;
    severity: string;
    affectedAssets: string[];
    mitigated: boolean;
    lastDetected: Date;
  }>;
}

class ReportExportService {
  private jobs: Map<string, ExportJob> = new Map();
  private queue: string[] = [];
  private processing = false;

  // Generate unique job ID
  private generateJobId(): string {
    return `export_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  // Add job to queue
  async createExportJob(type: 'pdf' | 'json' | 'excel', data: CRQReportData): Promise<string> {
    const jobId = this.generateJobId();
    const job: ExportJob = {
      id: jobId,
      type,
      status: 'pending',
      progress: 0,
      createdAt: new Date()
    };

    this.jobs.set(jobId, job);
    this.queue.push(jobId);
    
    // Store data for processing
    (job as any).data = data;
    
    // Start processing if not already running
    if (!this.processing) {
      this.processQueue();
    }

    return jobId;
  }

  // Get job status
  getJobStatus(jobId: string): ExportJob | null {
    return this.jobs.get(jobId) || null;
  }

  // Process export queue
  private async processQueue() {
    if (this.processing || this.queue.length === 0) return;
    
    this.processing = true;
    
    while (this.queue.length > 0) {
      const jobId = this.queue.shift()!;
      const job = this.jobs.get(jobId);
      
      if (!job) continue;
      
      try {
        job.status = 'processing';
        job.progress = 10;
        
        const data = (job as any).data as CRQReportData;
        
        switch (job.type) {
          case 'pdf':
            await this.generatePDF(job, data);
            break;
          case 'json':
            await this.generateJSON(job, data);
            break;
          case 'excel':
            await this.generateExcel(job, data);
            break;
        }
        
        job.status = 'completed';
        job.progress = 100;
        job.completedAt = new Date();
        
      } catch (error) {
        job.status = 'failed';
        job.error = error instanceof Error ? error.message : 'Unknown error';
      }
    }
    
    this.processing = false;
  }

  // Generate PDF report
  private async generatePDF(job: ExportJob, data: CRQReportData): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(() => {
        const doc = new jsPDF();
        
        // Header with branding
        doc.setFontSize(20);
        doc.setTextColor(59, 130, 246); // Blue color matching dashboard
        doc.text('Aegis Cyber Security Report', 20, 30);
        
        doc.setFontSize(12);
        doc.setTextColor(0, 0, 0);
        doc.text(`Generated: ${new Date().toLocaleDateString()}`, 20, 45);
        
        // Summary section
        job.progress = 30;
        doc.setFontSize(16);
        doc.text('Executive Summary', 20, 65);
        
        doc.setFontSize(12);
        doc.text(`Total Assets: ${data.summary.totalAssets}`, 20, 80);
        doc.text(`Average CRQ Score: ${data.summary.averageCRQScore.toFixed(1)}`, 20, 95);
        doc.text(`High Risk Assets: ${data.summary.highRiskAssets}`, 20, 110);
        doc.text(`Critical Vulnerabilities: ${data.summary.criticalVulnerabilities}`, 20, 125);
        
        // Assets section
        job.progress = 60;
        doc.addPage();
        doc.setFontSize(16);
        doc.text('Asset Risk Assessment', 20, 30);
        
        let yPos = 50;
        data.assets.slice(0, 20).forEach((asset) => {
          if (yPos > 250) {
            doc.addPage();
            yPos = 30;
          }
          
          doc.setFontSize(12);
          doc.text(`${asset.name} (${asset.type})`, 20, yPos);
          doc.text(`CRQ Score: ${asset.crqScore} | Risk: ${asset.riskLevel}`, 20, yPos + 15);
          doc.text(`Vulnerabilities: ${asset.vulnerabilities} | Threats: ${asset.threats}`, 20, yPos + 30);
          yPos += 45;
        });
        
        // Vulnerabilities section
        job.progress = 80;
        doc.addPage();
        doc.setFontSize(16);
        doc.text('Critical Vulnerabilities', 20, 30);
        
        yPos = 50;
        data.vulnerabilities.slice(0, 10).forEach((vuln) => {
          if (yPos > 250) {
            doc.addPage();
            yPos = 30;
          }
          
          doc.setFontSize(12);
          doc.text(`${vuln.cveId} (${vuln.severity})`, 20, yPos);
          doc.text(`CVSS: ${vuln.cvssScore} | Affected Assets: ${vuln.affectedAssets.length}`, 20, yPos + 15);
          yPos += 30;
        });
        
        // Generate blob and create download URL
        const pdfBlob = doc.output('blob');
        const url = URL.createObjectURL(pdfBlob);
        job.downloadUrl = url;
        
        job.progress = 90;
        resolve();
      }, 1000); // Simulate processing time
    });
  }

  // Generate JSON report
  private async generateJSON(job: ExportJob, data: CRQReportData): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(() => {
        job.progress = 50;
        
        const reportData = {
          metadata: {
            generatedAt: new Date().toISOString(),
            reportType: 'CRQ_ASSESSMENT',
            version: '1.0'
          },
          ...data
        };
        
        const jsonBlob = new Blob([JSON.stringify(reportData, null, 2)], {
          type: 'application/json'
        });
        
        const url = URL.createObjectURL(jsonBlob);
        job.downloadUrl = url;
        
        job.progress = 90;
        resolve();
      }, 500);
    });
  }

  // Generate Excel report
  private async generateExcel(job: ExportJob, data: CRQReportData): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(() => {
        job.progress = 30;
        
        const workbook = XLSX.utils.book_new();
        
        // Summary sheet
        const summaryData = [
          ['Metric', 'Value'],
          ['Total Assets', data.summary.totalAssets.toString()],
          ['Average CRQ Score', data.summary.averageCRQScore.toString()],
          ['High Risk Assets', data.summary.highRiskAssets.toString()],
          ['Critical Vulnerabilities', data.summary.criticalVulnerabilities.toString()],
          ['Report Generated', new Date().toLocaleDateString()]
        ];
        
        const summarySheet = XLSX.utils.aoa_to_sheet(summaryData);
        XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');
        
        job.progress = 50;
        
        // Assets sheet
        const assetsData = [
          ['Asset ID', 'Name', 'Type', 'CRQ Score', 'Risk Level', 'Vulnerabilities', 'Threats', 'Last Assessment']
        ];
        
        data.assets.forEach(asset => {
          assetsData.push([
            asset.id,
            asset.name,
            asset.type,
            asset.crqScore.toString(),
            asset.riskLevel,
            asset.vulnerabilities.toString(),
            asset.threats.toString(),
            asset.lastAssessment.toLocaleDateString()
          ]);
        });
        
        const assetsSheet = XLSX.utils.aoa_to_sheet(assetsData);
        XLSX.utils.book_append_sheet(workbook, assetsSheet, 'Assets');
        
        job.progress = 70;
        
        // Vulnerabilities sheet
        const vulnData = [
          ['CVE ID', 'Severity', 'CVSS Score', 'Affected Assets', 'Description']
        ];
        
        data.vulnerabilities.forEach(vuln => {
          vulnData.push([
            vuln.cveId,
            vuln.severity,
            vuln.cvssScore.toString(),
            vuln.affectedAssets.length.toString(),
            vuln.description.substring(0, 100) + '...'
          ]);
        });
        
        const vulnSheet = XLSX.utils.aoa_to_sheet(vulnData);
        XLSX.utils.book_append_sheet(workbook, vulnSheet, 'Vulnerabilities');
        
        job.progress = 85;
        
        // Generate Excel file
        const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
        const excelBlob = new Blob([excelBuffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
        
        const url = URL.createObjectURL(excelBlob);
        job.downloadUrl = url;
        
        job.progress = 90;
        resolve();
      }, 1500); // Simulate processing time
    });
  }

  // Clean up completed jobs (call periodically)
  cleanupJobs() {
    const now = new Date();
    for (const [jobId, job] of this.jobs.entries()) {
      if (job.status === 'completed' || job.status === 'failed') {
        const ageHours = (now.getTime() - job.createdAt.getTime()) / (1000 * 60 * 60);
        if (ageHours > 24) { // Clean up jobs older than 24 hours
          if (job.downloadUrl) {
            URL.revokeObjectURL(job.downloadUrl);
          }
          this.jobs.delete(jobId);
        }
      }
    }
  }
}

export const reportExportService = new ReportExportService();

// Clean up old jobs every hour
setInterval(() => {
  reportExportService.cleanupJobs();
}, 60 * 60 * 1000);