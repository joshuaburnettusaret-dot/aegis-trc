import { Pool } from 'pg';
import { KMSService } from '../../kms/src/index';
import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import archiver from 'archiver';
import { PDFDocument, rgb } from 'pdf-lib';
import { createObjectCsvWriter } from 'csv-writer';

const logger = pino({ level: 'info' });

export interface ComplianceFramework {
  id: string;
  name: string;
  version: string;
  description: string;
  active: boolean;
}

export interface ComplianceControl {
  id: string;
  framework_id: string;
  control_id: string;
  family: string;
  title: string;
  description: string;
  control_type: 'preventive' | 'detective' | 'corrective';
  maturity_level: 'basic' | 'intermediate' | 'advanced';
  telemetry_rules?: any;
}

export interface ControlStatus {
  id: string;
  tenant_id: string;
  control_id: string;
  status: 'compliant' | 'partial' | 'non_compliant' | 'not_applicable' | 'pending';
  owner_id?: string;
  owner_name?: string;
  due_date?: Date;
  last_evaluated_at?: Date;
  evaluation_notes?: string;
  evidence_count: number;
  created_at: Date;
  updated_at: Date;
}

export interface ComplianceEvidence {
  id: string;
  tenant_id: string;
  control_id: string;
  evidence_type: 'document' | 'screenshot' | 'log_export' | 'policy' | 'procedure';
  file_name: string;
  file_url: string;
  file_hash: string;
  file_size_bytes: number;
  mime_type?: string;
  encryption_key_version: number;
  version: number;
  uploaded_by: string;
  uploaded_by_name: string;
  uploaded_at: Date;
  notes?: string;
  tags: string[];
  virus_scan_status: 'pending' | 'clean' | 'infected' | 'error';
}

export interface ControlStatusRequest {
  control_id: string;
  status: ControlStatus['status'];
  owner_id?: string;
  owner_name?: string;
  due_date?: Date;
  evaluation_notes?: string;
}

export interface EvidenceUploadRequest {
  control_id: string;
  evidence_type: ComplianceEvidence['evidence_type'];
  file: Express.Multer.File;
  notes?: string;
  tags?: string[];
}

export class ComplianceService {
  private db: Pool;
  private kmsService: KMSService;
  private evidenceStoragePath: string;

  constructor() {
    this.db = new Pool({
      connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/aegis_cyber',
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    });

    this.kmsService = new KMSService();
    this.evidenceStoragePath = process.env.EVIDENCE_STORAGE_PATH || './storage/evidence';

    // Ensure evidence storage directory exists
    if (!fs.existsSync(this.evidenceStoragePath)) {
      fs.mkdirSync(this.evidenceStoragePath, { recursive: true });
    }
  }

  // Get compliance frameworks
  async getFrameworks(): Promise<ComplianceFramework[]> {
    const result = await this.db.query(`
      SELECT * FROM compliance_frameworks 
      WHERE active = true 
      ORDER BY name
    `);

    return result.rows;
  }

  // Get controls for a framework
  async getControls(frameworkName?: string): Promise<ComplianceControl[]> {
    let query = `
      SELECT cc.*, cf.name as framework_name 
      FROM compliance_controls cc
      JOIN compliance_frameworks cf ON cc.framework_id = cf.id
      WHERE cf.active = true
    `;
    const params = [];

    if (frameworkName) {
      query += ' AND cf.name = $1';
      params.push(frameworkName);
    }

    query += ' ORDER BY cc.family, cc.control_id';

    const result = await this.db.query(query, params);
    return result.rows;
  }

  // Get control status for tenant
  async getControlStatus(tenantId: string, frameworkName?: string): Promise<any[]> {
    let query = `
      SELECT 
        cs.*,
        cc.control_id,
        cc.family,
        cc.title,
        cc.description,
        cc.control_type,
        cf.name as framework_name
      FROM control_status cs
      JOIN compliance_controls cc ON cs.control_id = cc.id
      JOIN compliance_frameworks cf ON cc.framework_id = cf.id
      WHERE cs.tenant_id = $1
    `;
    const params = [tenantId];

    if (frameworkName) {
      query += ' AND cf.name = $2';
      params.push(frameworkName);
    }

    query += ' ORDER BY cc.family, cc.control_id';

    const result = await this.db.query(query, params);
    return result.rows;
  }

  // Update control status
  async updateControlStatus(tenantId: string, request: ControlStatusRequest, updatedBy: string): Promise<ControlStatus> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: tenantId,
      control_id: request.control_id,
      status: request.status,
      updated_by: updatedBy,
      request_id: requestId 
    }, 'Updating control status');

    try {
      // Verify control exists
      const controlResult = await this.db.query(`
        SELECT id FROM compliance_controls WHERE id = $1
      `, [request.control_id]);

      if (controlResult.rows.length === 0) {
        throw new Error('Control not found');
      }

      // Upsert control status
      const result = await this.db.query(`
        INSERT INTO control_status (
          tenant_id, control_id, status, owner_id, owner_name, 
          due_date, evaluation_notes, created_by, last_evaluated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
        ON CONFLICT (tenant_id, control_id) 
        DO UPDATE SET
          status = EXCLUDED.status,
          owner_id = EXCLUDED.owner_id,
          owner_name = EXCLUDED.owner_name,
          due_date = EXCLUDED.due_date,
          evaluation_notes = EXCLUDED.evaluation_notes,
          last_evaluated_at = NOW(),
          updated_at = NOW()
        RETURNING *
      `, [
        tenantId,
        request.control_id,
        request.status,
        request.owner_id,
        request.owner_name,
        request.due_date,
        request.evaluation_notes,
        updatedBy
      ]);

      const controlStatus = result.rows[0];

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'control_status_update',
        resource_type: 'control_status',
        resource_id: controlStatus.id,
        action: 'update',
        actor_id: updatedBy,
        actor_type: 'user',
        success: true,
        details: {
          control_id: request.control_id,
          old_status: 'unknown', // Could fetch from history
          new_status: request.status,
          owner: request.owner_name,
          due_date: request.due_date,
        },
      });

      logger.info({ 
        tenant_id: tenantId,
        control_status_id: controlStatus.id,
        control_id: request.control_id,
        status: request.status,
        request_id: requestId 
      }, 'Control status updated successfully');

      return controlStatus;
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId,
        control_id: request.control_id,
        error: error.message,
        request_id: requestId 
      }, 'Failed to update control status');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'control_status_update',
        resource_type: 'control_status',
        action: 'update',
        actor_id: updatedBy,
        actor_type: 'user',
        success: false,
        error_message: error.message,
        details: {
          control_id: request.control_id,
          status: request.status,
        },
      });

      throw error;
    }
  }

  // Upload evidence
  async uploadEvidence(tenantId: string, request: EvidenceUploadRequest, uploadedBy: string): Promise<ComplianceEvidence> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: tenantId,
      control_id: request.control_id,
      file_name: request.file.originalname,
      file_size: request.file.size,
      uploaded_by: uploadedBy,
      request_id: requestId 
    }, 'Uploading compliance evidence');

    try {
      // Verify control exists
      const controlResult = await this.db.query(`
        SELECT id FROM compliance_controls WHERE id = $1
      `, [request.control_id]);

      if (controlResult.rows.length === 0) {
        throw new Error('Control not found');
      }

      // Calculate file hash
      const fileHash = crypto.createHash('sha256').update(request.file.buffer).digest('hex');

      // Encrypt file content
      const encryptionResult = await this.kmsService.encryptData(tenantId, request.file.buffer.toString('base64'));

      // Generate secure file path
      const fileExtension = path.extname(request.file.originalname);
      const secureFileName = `${tenantId}/${request.control_id}/${uuidv4()}${fileExtension}`;
      const filePath = path.join(this.evidenceStoragePath, secureFileName);

      // Ensure directory exists
      const fileDir = path.dirname(filePath);
      if (!fs.existsSync(fileDir)) {
        fs.mkdirSync(fileDir, { recursive: true });
      }

      // Write encrypted file
      fs.writeFileSync(filePath, encryptionResult.encrypted_data);

      // Get next version number
      const versionResult = await this.db.query(`
        SELECT COALESCE(MAX(version), 0) + 1 as next_version
        FROM compliance_evidence 
        WHERE tenant_id = $1 AND control_id = $2
      `, [tenantId, request.control_id]);

      const nextVersion = versionResult.rows[0].next_version;

      // Store evidence metadata
      const result = await this.db.query(`
        INSERT INTO compliance_evidence (
          tenant_id, control_id, evidence_type, file_name, file_url,
          file_hash, file_size_bytes, mime_type, encryption_key_version,
          version, uploaded_by, uploaded_by_name, notes, tags
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        RETURNING *
      `, [
        tenantId,
        request.control_id,
        request.evidence_type,
        request.file.originalname,
        secureFileName,
        fileHash,
        request.file.size,
        request.file.mimetype,
        encryptionResult.key_version,
        nextVersion,
        uploadedBy,
        uploadedBy, // Assume uploaded_by_name same as ID for now
        request.notes,
        JSON.stringify(request.tags || [])
      ]);

      const evidence = result.rows[0];

      // Store version record
      await this.db.query(`
        INSERT INTO evidence_versions (
          evidence_id, version, file_url, file_hash, uploaded_by, uploaded_by_name
        ) VALUES ($1, $2, $3, $4, $5, $6)
      `, [
        evidence.id,
        nextVersion,
        secureFileName,
        fileHash,
        uploadedBy,
        uploadedBy
      ]);

      // Update evidence count in control status
      await this.db.query(`
        UPDATE control_status 
        SET evidence_count = evidence_count + 1, updated_at = NOW()
        WHERE tenant_id = $1 AND control_id = $2
      `, [tenantId, request.control_id]);

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'evidence_upload',
        resource_type: 'compliance_evidence',
        resource_id: evidence.id,
        action: 'create',
        actor_id: uploadedBy,
        actor_type: 'user',
        success: true,
        details: {
          control_id: request.control_id,
          evidence_type: request.evidence_type,
          file_name: request.file.originalname,
          file_size: request.file.size,
          version: nextVersion,
        },
      });

      logger.info({ 
        tenant_id: tenantId,
        evidence_id: evidence.id,
        control_id: request.control_id,
        version: nextVersion,
        request_id: requestId 
      }, 'Evidence uploaded successfully');

      return evidence;
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId,
        control_id: request.control_id,
        file_name: request.file.originalname,
        error: error.message,
        request_id: requestId 
      }, 'Failed to upload evidence');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'evidence_upload',
        resource_type: 'compliance_evidence',
        action: 'create',
        actor_id: uploadedBy,
        actor_type: 'user',
        success: false,
        error_message: error.message,
        details: {
          control_id: request.control_id,
          file_name: request.file.originalname,
        },
      });

      throw error;
    }
  }

  // Get evidence for control
  async getEvidence(tenantId: string, controlId?: string): Promise<ComplianceEvidence[]> {
    let query = `
      SELECT 
        ce.*,
        cc.control_id,
        cc.title as control_title
      FROM compliance_evidence ce
      JOIN compliance_controls cc ON ce.control_id = cc.id
      WHERE ce.tenant_id = $1
    `;
    const params = [tenantId];

    if (controlId) {
      query += ' AND ce.control_id = $2';
      params.push(controlId);
    }

    query += ' ORDER BY ce.uploaded_at DESC';

    const result = await this.db.query(query, params);
    return result.rows;
  }

  // Download evidence file
  async downloadEvidence(tenantId: string, evidenceId: string): Promise<{ content: Buffer; fileName: string; mimeType: string }> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: tenantId,
      evidence_id: evidenceId,
      request_id: requestId 
    }, 'Downloading evidence');

    try {
      // Get evidence metadata
      const result = await this.db.query(`
        SELECT * FROM compliance_evidence 
        WHERE id = $1 AND tenant_id = $2
      `, [evidenceId, tenantId]);

      if (result.rows.length === 0) {
        throw new Error('Evidence not found');
      }

      const evidence = result.rows[0];
      const filePath = path.join(this.evidenceStoragePath, evidence.file_url);

      if (!fs.existsSync(filePath)) {
        throw new Error('Evidence file not found on disk');
      }

      // Read encrypted file
      const encryptedContent = fs.readFileSync(filePath, 'utf8');

      // Decrypt file content
      const decryptionResult = await this.kmsService.decryptData(
        tenantId,
        encryptedContent,
        evidence.encryption_key_version
      );

      const fileContent = Buffer.from(decryptionResult.decrypted_data, 'base64');

      // Verify file integrity
      const fileHash = crypto.createHash('sha256').update(fileContent).digest('hex');
      if (fileHash !== evidence.file_hash) {
        throw new Error('File integrity check failed');
      }

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'evidence_download',
        resource_type: 'compliance_evidence',
        resource_id: evidenceId,
        action: 'read',
        actor_type: 'system',
        success: true,
        details: {
          file_name: evidence.file_name,
          file_size: evidence.file_size_bytes,
        },
      });

      logger.info({ 
        tenant_id: tenantId,
        evidence_id: evidenceId,
        file_name: evidence.file_name,
        request_id: requestId 
      }, 'Evidence downloaded successfully');

      return {
        content: fileContent,
        fileName: evidence.file_name,
        mimeType: evidence.mime_type || 'application/octet-stream'
      };
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId,
        evidence_id: evidenceId,
        error: error.message,
        request_id: requestId 
      }, 'Failed to download evidence');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'evidence_download',
        resource_type: 'compliance_evidence',
        resource_id: evidenceId,
        action: 'read',
        actor_type: 'system',
        success: false,
        error_message: error.message,
      });

      throw error;
    }
  }

  // Generate compliance export
  async generateComplianceExport(tenantId: string, frameworkName: string, exportedBy: string): Promise<{ filePath: string; fileName: string }> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: tenantId,
      framework: frameworkName,
      exported_by: exportedBy,
      request_id: requestId 
    }, 'Generating compliance export');

    try {
      const startTime = Date.now();

      // Get framework
      const frameworkResult = await this.db.query(`
        SELECT * FROM compliance_frameworks WHERE name = $1
      `, [frameworkName]);

      if (frameworkResult.rows.length === 0) {
        throw new Error('Framework not found');
      }

      const framework = frameworkResult.rows[0];

      // Get control status and evidence
      const controlsData = await this.getControlStatus(tenantId, frameworkName);
      const evidenceData = await this.getEvidence(tenantId);

      // Create export directory
      const exportDir = path.join('./storage/exports', tenantId, requestId);
      if (!fs.existsSync(exportDir)) {
        fs.mkdirSync(exportDir, { recursive: true });
      }

      // Generate CSV report
      const csvPath = path.join(exportDir, `${frameworkName}_controls_status.csv`);
      await this.generateControlsCSV(controlsData, csvPath);

      // Generate PDF summary
      const pdfPath = path.join(exportDir, `${frameworkName}_compliance_summary.pdf`);
      await this.generateCompliancePDF(framework, controlsData, pdfPath);

      // Generate evidence manifest
      const manifestPath = path.join(exportDir, 'evidence_manifest.json');
      await this.generateEvidenceManifest(evidenceData, manifestPath);

      // Create ZIP archive
      const zipFileName = `${frameworkName}_compliance_export_${new Date().toISOString().split('T')[0]}.zip`;
      const zipPath = path.join('./storage/exports', tenantId, zipFileName);
      await this.createZipArchive(exportDir, zipPath);

      // Calculate file hash
      const zipContent = fs.readFileSync(zipPath);
      const fileHash = crypto.createHash('sha256').update(zipContent).digest('hex');

      // Log export
      await this.db.query(`
        INSERT INTO compliance_exports (
          tenant_id, framework_id, export_type, file_path, file_hash,
          controls_included, evidence_items_included, generated_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [
        tenantId,
        framework.id,
        'full_report',
        zipPath,
        fileHash,
        controlsData.length,
        evidenceData.length,
        exportedBy
      ]);

      const endTime = Date.now();
      const duration = endTime - startTime;

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'compliance_export',
        resource_type: 'compliance_export',
        action: 'generate',
        actor_id: exportedBy,
        actor_type: 'user',
        success: true,
        details: {
          framework: frameworkName,
          controls_count: controlsData.length,
          evidence_count: evidenceData.length,
          generation_time_ms: duration,
        },
      });

      logger.info({ 
        tenant_id: tenantId,
        framework: frameworkName,
        controls_count: controlsData.length,
        evidence_count: evidenceData.length,
        generation_time_ms: duration,
        request_id: requestId 
      }, 'Compliance export generated successfully');

      // Clean up temporary directory
      fs.rmSync(exportDir, { recursive: true, force: true });

      return {
        filePath: zipPath,
        fileName: zipFileName
      };
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId,
        framework: frameworkName,
        error: error.message,
        request_id: requestId 
      }, 'Failed to generate compliance export');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'compliance_export',
        resource_type: 'compliance_export',
        action: 'generate',
        actor_id: exportedBy,
        actor_type: 'user',
        success: false,
        error_message: error.message,
        details: {
          framework: frameworkName,
        },
      });

      throw error;
    }
  }

  // Get compliance dashboard data
  async getComplianceDashboard(tenantId: string): Promise<any> {
    const requestId = uuidv4();
    logger.info({ tenant_id: tenantId, request_id: requestId }, 'Getting compliance dashboard data');

    try {
      // Get status summary by framework
      const statusSummary = await this.db.query(`
        SELECT 
          cf.name as framework_name,
          cs.status,
          COUNT(*) as count
        FROM control_status cs
        JOIN compliance_controls cc ON cs.control_id = cc.id
        JOIN compliance_frameworks cf ON cc.framework_id = cf.id
        WHERE cs.tenant_id = $1
        GROUP BY cf.name, cs.status
        ORDER BY cf.name, cs.status
      `, [tenantId]);

      // Get overdue controls
      const overdueControls = await this.db.query(`
        SELECT 
          cs.*,
          cc.control_id,
          cc.title,
          cf.name as framework_name
        FROM control_status cs
        JOIN compliance_controls cc ON cs.control_id = cc.id
        JOIN compliance_frameworks cf ON cc.framework_id = cf.id
        WHERE cs.tenant_id = $1 
        AND cs.due_date < CURRENT_DATE
        AND cs.status NOT IN ('compliant', 'not_applicable')
        ORDER BY cs.due_date ASC
        LIMIT 10
      `, [tenantId]);

      // Get recent evidence uploads
      const recentEvidence = await this.db.query(`
        SELECT 
          ce.*,
          cc.control_id,
          cc.title as control_title,
          cf.name as framework_name
        FROM compliance_evidence ce
        JOIN compliance_controls cc ON ce.control_id = cc.id
        JOIN compliance_frameworks cf ON cc.framework_id = cf.id
        WHERE ce.tenant_id = $1
        ORDER BY ce.uploaded_at DESC
        LIMIT 10
      `, [tenantId]);

      // Get compliance trends (last 6 months)
      const trends = await this.db.query(`
        SELECT 
          DATE_TRUNC('month', cs.updated_at) as month,
          cf.name as framework_name,
          cs.status,
          COUNT(*) as count
        FROM control_status cs
        JOIN compliance_controls cc ON cs.control_id = cc.id
        JOIN compliance_frameworks cf ON cc.framework_id = cf.id
        WHERE cs.tenant_id = $1 
        AND cs.updated_at >= NOW() - INTERVAL '6 months'
        GROUP BY DATE_TRUNC('month', cs.updated_at), cf.name, cs.status
        ORDER BY month DESC, cf.name, cs.status
      `, [tenantId]);

      const dashboard = {
        status_summary: this.groupByFramework(statusSummary.rows),
        overdue_controls: overdueControls.rows,
        recent_evidence: recentEvidence.rows,
        compliance_trends: trends.rows,
        last_updated: new Date().toISOString()
      };

      logger.info({ 
        tenant_id: tenantId,
        overdue_count: overdueControls.rows.length,
        recent_evidence_count: recentEvidence.rows.length,
        request_id: requestId 
      }, 'Compliance dashboard data retrieved');

      return dashboard;
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId,
        error: error.message,
        request_id: requestId 
      }, 'Failed to get compliance dashboard data');

      throw error;
    }
  }

  // Private helper methods
  private async generateControlsCSV(controlsData: any[], filePath: string): Promise<void> {
    const csvWriter = createObjectCsvWriter({
      path: filePath,
      header: [
        { id: 'control_id', title: 'Control ID' },
        { id: 'family', title: 'Control Family' },
        { id: 'title', title: 'Control Title' },
        { id: 'status', title: 'Status' },
        { id: 'owner_name', title: 'Owner' },
        { id: 'due_date', title: 'Due Date' },
        { id: 'last_evaluated_at', title: 'Last Evaluated' },
        { id: 'evidence_count', title: 'Evidence Count' },
        { id: 'evaluation_notes', title: 'Notes' }
      ]
    });

    await csvWriter.writeRecords(controlsData);
  }

  private async generateCompliancePDF(framework: any, controlsData: any[], filePath: string): Promise<void> {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595.28, 841.89]); // A4 size

    const { width, height } = page.getSize();
    const fontSize = 12;

    // Title
    page.drawText(`${framework.name} Compliance Summary`, {
      x: 50,
      y: height - 50,
      size: 18,
      color: rgb(0, 0, 0),
    });

    // Summary stats
    const statusCounts = controlsData.reduce((acc, control) => {
      acc[control.status] = (acc[control.status] || 0) + 1;
      return acc;
    }, {});

    let yPosition = height - 100;
    page.drawText('Status Summary:', { x: 50, y: yPosition, size: 14 });
    yPosition -= 20;

    Object.entries(statusCounts).forEach(([status, count]) => {
      page.drawText(`${status}: ${count}`, { x: 70, y: yPosition, size: fontSize });
      yPosition -= 15;
    });

    // Save PDF
    const pdfBytes = await pdfDoc.save();
    fs.writeFileSync(filePath, pdfBytes);
  }

  private async generateEvidenceManifest(evidenceData: any[], filePath: string): Promise<void> {
    const manifest = {
      generated_at: new Date().toISOString(),
      evidence_count: evidenceData.length,
      evidence_items: evidenceData.map(evidence => ({
        id: evidence.id,
        control_id: evidence.control_id,
        evidence_type: evidence.evidence_type,
        file_name: evidence.file_name,
        file_hash: evidence.file_hash,
        file_size_bytes: evidence.file_size_bytes,
        uploaded_at: evidence.uploaded_at,
        uploaded_by: evidence.uploaded_by_name,
        version: evidence.version,
        tags: evidence.tags
      }))
    };

    fs.writeFileSync(filePath, JSON.stringify(manifest, null, 2));
  }

  private async createZipArchive(sourceDir: string, zipPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const output = fs.createWriteStream(zipPath);
      const archive = archiver('zip', { zlib: { level: 9 } });

      output.on('close', () => resolve());
      archive.on('error', (err) => reject(err));

      archive.pipe(output);
      archive.directory(sourceDir, false);
      archive.finalize();
    });
  }

  private groupByFramework(statusData: any[]): any {
    return statusData.reduce((acc, item) => {
      if (!acc[item.framework_name]) {
        acc[item.framework_name] = {};
      }
      acc[item.framework_name][item.status] = item.count;
      return acc;
    }, {});
  }

  private async auditLog(entry: {
    tenant_id?: string;
    event_type: string;
    resource_type?: string;
    resource_id?: string;
    action: string;
    actor_id?: string;
    actor_type?: string;
    success: boolean;
    error_message?: string;
    details?: any;
    ip_address?: string;
    user_agent?: string;
  }): Promise<void> {
    try {
      await this.db.query(`
        INSERT INTO security_audit_log (
          tenant_id, event_type, resource_type, resource_id, action,
          actor_id, actor_type, success, error_message, details,
          ip_address, user_agent
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      `, [
        entry.tenant_id,
        entry.event_type,
        entry.resource_type,
        entry.resource_id,
        entry.action,
        entry.actor_id,
        entry.actor_type || 'system',
        entry.success,
        entry.error_message,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.ip_address,
        entry.user_agent,
      ]);
    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to write audit log');
    }
  }

  async close(): Promise<void> {
    await this.db.end();
    await this.kmsService.close();
  }
}

export default ComplianceService;