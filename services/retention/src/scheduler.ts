import * as cron from 'node-cron';
import { RetentionService } from './index';
import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';

const logger = pino({ level: 'info' });

export class RetentionScheduler {
  private retentionService: RetentionService;
  private scheduledTask: cron.ScheduledTask | null = null;
  private isActive: boolean = false;

  constructor(retentionService: RetentionService) {
    this.retentionService = retentionService;
  }

  start(): void {
    if (this.scheduledTask) {
      logger.warn('Retention scheduler already running');
      return;
    }

    // Run every night at 1:00 AM UTC to enforce retention policies
    this.scheduledTask = cron.schedule('0 1 * * *', async () => {
      await this.performScheduledRetention();
    }, {
      scheduled: false,
      timezone: 'UTC'
    });

    this.scheduledTask.start();
    this.isActive = true;
    
    logger.info('Retention scheduler started - runs nightly at 1:00 AM UTC');
  }

  stop(): void {
    if (this.scheduledTask) {
      this.scheduledTask.stop();
      this.scheduledTask = null;
      this.isActive = false;
      logger.info('Retention scheduler stopped');
    }
  }

  isRunning(): boolean {
    return this.isActive && this.scheduledTask !== null;
  }

  // Manual trigger for testing or emergency retention
  async triggerRetention(): Promise<void> {
    logger.info('Manual retention trigger initiated');
    await this.performScheduledRetention();
  }

  private async performScheduledRetention(): Promise<void> {
    const sessionId = uuidv4();
    logger.info({ session_id: sessionId }, 'Starting scheduled retention execution');

    try {
      const results = await this.retentionService.executeRetentionPolicies();

      const summary = {
        total_policies: results.length,
        successful: results.filter(r => r.execution_status === 'completed').length,
        failed: results.filter(r => r.execution_status === 'failed').length,
        partial: results.filter(r => r.execution_status === 'partial').length,
        total_records_deleted: results.reduce((sum, r) => sum + r.records_deleted, 0),
        total_records_anonymized: results.reduce((sum, r) => sum + r.records_anonymized, 0),
        errors: results.filter(r => r.error_message).map(r => ({
          policy_id: r.policy_id,
          dataset: r.dataset,
          error: r.error_message
        }))
      };

      logger.info({ 
        session_id: sessionId,
        summary 
      }, 'Scheduled retention execution completed');

      // Send alerts if there were failures
      if (summary.failed > 0 || summary.partial > 0) {
        await this.sendRetentionAlert(sessionId, summary);
      }

      // Generate retention report
      await this.generateRetentionReport(sessionId, summary, results);

    } catch (error: any) {
      logger.error({ 
        session_id: sessionId,
        error: error.message,
        stack: error.stack 
      }, 'Scheduled retention execution failed');

      // Send critical alert
      await this.sendCriticalAlert(sessionId, error);
    }
  }

  private async sendRetentionAlert(sessionId: string, summary: any): Promise<void> {
    logger.warn({ 
      session_id: sessionId,
      failed_policies: summary.failed,
      partial_policies: summary.partial,
      errors: summary.errors 
    }, 'Retention execution issues detected - alerts should be sent');

    try {
      const alertPayload = {
        alert_type: 'retention_execution_issues',
        severity: summary.failed > summary.successful ? 'high' : 'medium',
        session_id: sessionId,
        failed_count: summary.failed,
        partial_count: summary.partial,
        total_count: summary.total_policies,
        errors: summary.errors.slice(0, 5), // Limit error details
        timestamp: new Date().toISOString()
      };

      logger.error({ alert: alertPayload }, 'RETENTION EXECUTION ALERT');
      
      // TODO: Implement actual alerting mechanism
      // await alertingService.sendAlert(alertPayload);
      
    } catch (error: any) {
      logger.error({ 
        session_id: sessionId,
        error: error.message 
      }, 'Failed to send retention alert');
    }
  }

  private async sendCriticalAlert(sessionId: string, error: any): Promise<void> {
    logger.error({ 
      session_id: sessionId,
      error: error.message 
    }, 'CRITICAL: Retention scheduler failed completely');

    try {
      const alertPayload = {
        alert_type: 'retention_scheduler_failure',
        severity: 'critical',
        session_id: sessionId,
        error_message: error.message,
        timestamp: new Date().toISOString()
      };

      logger.error({ alert: alertPayload }, 'CRITICAL RETENTION ALERT');
      
      // TODO: Implement actual alerting mechanism
      // await alertingService.sendCriticalAlert(alertPayload);
      
    } catch (alertError: any) {
      logger.error({ 
        session_id: sessionId,
        error: alertError.message 
      }, 'Failed to send critical retention alert');
    }
  }

  private async generateRetentionReport(sessionId: string, summary: any, results: any[]): Promise<void> {
    try {
      const report = {
        session_id: sessionId,
        execution_date: new Date().toISOString(),
        summary,
        detailed_results: results.map(r => ({
          policy_id: r.policy_id,
          dataset: r.dataset,
          status: r.execution_status,
          records_processed: r.records_processed,
          records_deleted: r.records_deleted,
          records_anonymized: r.records_anonymized,
          error: r.error_message
        })),
        compliance_notes: this.generateComplianceNotes(results)
      };

      logger.info({ 
        session_id: sessionId,
        report_summary: {
          total_policies: summary.total_policies,
          total_records_deleted: summary.total_records_deleted,
          total_records_anonymized: summary.total_records_anonymized
        }
      }, 'Retention execution report generated');

      // TODO: Store report in database or send to compliance system
      // await reportingService.storeRetentionReport(report);

    } catch (error: any) {
      logger.error({ 
        session_id: sessionId,
        error: error.message 
      }, 'Failed to generate retention report');
    }
  }

  private generateComplianceNotes(results: any[]): string[] {
    const notes: string[] = [];

    // Check for compliance-relevant activities
    const evidenceResults = results.filter(r => r.dataset === 'evidence');
    const auditResults = results.filter(r => r.dataset === 'audit_events');

    if (evidenceResults.length > 0) {
      const totalEvidenceDeleted = evidenceResults.reduce((sum, r) => sum + r.records_deleted, 0);
      const totalEvidenceAnonymized = evidenceResults.reduce((sum, r) => sum + r.records_anonymized, 0);
      
      if (totalEvidenceDeleted > 0) {
        notes.push(`Evidence retention: ${totalEvidenceDeleted} evidence records deleted per retention policy`);
      }
      if (totalEvidenceAnonymized > 0) {
        notes.push(`Evidence anonymization: ${totalEvidenceAnonymized} evidence records anonymized per retention policy`);
      }
    }

    if (auditResults.length > 0) {
      const totalAuditDeleted = auditResults.reduce((sum, r) => sum + r.records_deleted, 0);
      if (totalAuditDeleted > 0) {
        notes.push(`Audit log retention: ${totalAuditDeleted} audit records deleted per retention policy`);
      }
    }

    // Add regulatory compliance notes
    notes.push('All retention actions performed in compliance with configured data retention policies');
    notes.push('Anonymization performed using irreversible cryptographic hashing with salt');

    return notes;
  }

  // Get scheduler status and statistics
  async getSchedulerStatus(): Promise<any> {
    try {
      // Get recent retention statistics
      const recentExecutions = await this.retentionService.db.query(`
        SELECT 
          DATE(started_at) as execution_date,
          COUNT(*) as total_executions,
          SUM(CASE WHEN execution_status = 'completed' THEN 1 ELSE 0 END) as successful,
          SUM(CASE WHEN execution_status = 'failed' THEN 1 ELSE 0 END) as failed,
          SUM(records_deleted) as total_deleted,
          SUM(records_anonymized) as total_anonymized
        FROM retention_execution_log 
        WHERE started_at >= NOW() - INTERVAL '30 days'
        GROUP BY DATE(started_at)
        ORDER BY execution_date DESC
        LIMIT 30
      `);

      // Get active policies count
      const activePolicies = await this.retentionService.db.query(`
        SELECT 
          COUNT(*) as total_active_policies,
          COUNT(CASE WHEN action = 'delete' THEN 1 END) as delete_policies,
          COUNT(CASE WHEN action = 'anonymize' THEN 1 END) as anonymize_policies
        FROM retention_policies 
        WHERE enabled = true
      `);

      return {
        scheduler_active: this.isActive,
        next_scheduled_run: this.scheduledTask?.nextDate()?.toISOString(),
        recent_execution_stats: recentExecutions.rows,
        active_policies: activePolicies.rows[0],
        last_status_check: new Date().toISOString()
      };
    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to get scheduler status');
      throw error;
    }
  }
}

export default RetentionScheduler;