import pino from 'pino';
import { join } from 'path';

export interface AuditEvent {
  eventType: 'login' | 'logout' | 'config_change' | 'tier_change' | 'webhook_failure' | 'quant_job' | 'access_denied' | 'data_export';
  userId?: string;
  tenantId?: string;
  sessionId?: string;
  ipAddress?: string;
  userAgent?: string;
  resource?: string;
  action?: string;
  oldValue?: any;
  newValue?: any;
  success: boolean;
  errorCode?: string;
  errorMessage?: string;
  duration?: number;
  metadata?: Record<string, any>;
}

export interface ComplianceMetrics {
  errorRate: number;
  webhookFailures: number;
  quantJobP95: number;
  loginAttempts: number;
  configChanges: number;
  tierChanges: number;
}

class AuditLogger {
  private logger: pino.Logger;
  private siemLogger: pino.Logger;
  private metricsLogger: pino.Logger;
  private auditLogPath: string;
  private siemLogPath: string;
  private metricsLogPath: string;

  constructor() {
    // Create audit log directories
    this.auditLogPath = join(process.cwd(), 'logs', 'audit.jsonl');
    this.siemLogPath = join(process.cwd(), 'logs', 'siem.jsonl');
    this.metricsLogPath = join(process.cwd(), 'logs', 'metrics.jsonl');

    // Ensure log directory exists
    const fs = require('fs');
    const logDir = join(process.cwd(), 'logs');
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }

    // Initialize structured audit logger (append-only)
    this.logger = pino({
      level: 'info',
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: {
        level: (label) => ({ level: label }),
      },
      redact: {
        paths: ['password', 'token', 'secret', 'key', 'authorization'],
        censor: '[REDACTED]'
      }
    }, pino.destination({
      dest: this.auditLogPath,
      append: true,
      sync: false
    }));

    // Initialize SIEM logger for security events
    this.siemLogger = pino({
      level: 'info',
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: {
        level: (label) => ({ level: label }),
      },
      base: {
        service: 'aegis-dashboard',
        environment: process.env.NODE_ENV || 'development',
        version: process.env.APP_VERSION || '1.0.0'
      }
    }, pino.destination({
      dest: this.siemLogPath,
      append: true,
      sync: false
    }));

    // Initialize metrics logger for observability
    this.metricsLogger = pino({
      level: 'info',
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: {
        level: (label) => ({ level: label }),
      }
    }, pino.destination({
      dest: this.metricsLogPath,
      append: true,
      sync: false
    }));
  }

  /**
   * Log compliance audit event
   */
  async logAuditEvent(event: AuditEvent): Promise<void> {
    const auditRecord = {
      timestamp: new Date().toISOString(),
      eventId: this.generateEventId(),
      eventType: event.eventType,
      userId: event.userId,
      tenantId: event.tenantId,
      sessionId: event.sessionId,
      ipAddress: event.ipAddress,
      userAgent: event.userAgent,
      resource: event.resource,
      action: event.action,
      oldValue: event.oldValue,
      newValue: event.newValue,
      success: event.success,
      errorCode: event.errorCode,
      errorMessage: event.errorMessage,
      duration: event.duration,
      metadata: event.metadata,
      compliance: {
        retention: this.getRetentionPeriod(event.eventType),
        classification: this.getDataClassification(event.eventType)
      }
    };

    // Log to audit trail
    this.logger.info(auditRecord, `Audit event: ${event.eventType}`);

    // Ship security events to SIEM
    if (this.isSecurityEvent(event.eventType)) {
      this.siemLogger.info({
        ...auditRecord,
        severity: this.getSeverity(event),
        category: 'security',
        tags: this.getSecurityTags(event)
      }, `Security event: ${event.eventType}`);
    }

    // Log metrics for observability
    this.logMetrics(event);
  }

  /**
   * Log authentication events
   */
  async logLogin(userId: string, tenantId: string, sessionId: string, ipAddress: string, userAgent: string, success: boolean, errorMessage?: string): Promise<void> {
    await this.logAuditEvent({
      eventType: 'login',
      userId,
      tenantId,
      sessionId,
      ipAddress,
      userAgent,
      action: 'authenticate',
      success,
      errorMessage,
      metadata: {
        authMethod: 'password',
        mfaEnabled: false // TODO: Add MFA support
      }
    });
  }

  /**
   * Log configuration changes
   */
  async logConfigChange(userId: string, tenantId: string, resource: string, oldValue: any, newValue: any, success: boolean): Promise<void> {
    await this.logAuditEvent({
      eventType: 'config_change',
      userId,
      tenantId,
      resource,
      action: 'update',
      oldValue,
      newValue,
      success,
      metadata: {
        changeType: 'configuration',
        impact: this.assessConfigImpact(resource)
      }
    });
  }

  /**
   * Log tier/subscription changes
   */
  async logTierChange(userId: string, tenantId: string, oldTier: string, newTier: string, success: boolean): Promise<void> {
    await this.logAuditEvent({
      eventType: 'tier_change',
      userId,
      tenantId,
      resource: 'subscription',
      action: 'upgrade',
      oldValue: { tier: oldTier },
      newValue: { tier: newTier },
      success,
      metadata: {
        billingImpact: true,
        featureChanges: this.getTierFeatureDiff(oldTier, newTier)
      }
    });
  }

  /**
   * Log webhook failures
   */
  async logWebhookFailure(source: string, endpoint: string, errorCode: string, errorMessage: string, duration: number): Promise<void> {
    await this.logAuditEvent({
      eventType: 'webhook_failure',
      resource: endpoint,
      action: 'webhook_delivery',
      success: false,
      errorCode,
      errorMessage,
      duration,
      metadata: {
        source,
        retryCount: 0,
        nextRetry: new Date(Date.now() + 60000).toISOString()
      }
    });
  }

  /**
   * Log quantitative job metrics
   */
  async logQuantJob(jobId: string, jobType: string, duration: number, success: boolean, errorMessage?: string): Promise<void> {
    await this.logAuditEvent({
      eventType: 'quant_job',
      resource: jobId,
      action: jobType,
      success,
      duration,
      errorMessage,
      metadata: {
        jobType,
        performanceClass: this.getPerformanceClass(duration),
        resourceUsage: await this.getResourceUsage()
      }
    });
  }

  /**
   * Get compliance metrics for dashboards
   */
  async getComplianceMetrics(timeRange: string = '24h'): Promise<ComplianceMetrics> {
    const since = this.getTimeRangeSince(timeRange);
    const events = await this.getAuditEvents(since);

    const errorEvents = events.filter(e => !e.success);
    const webhookFailures = events.filter(e => e.eventType === 'webhook_failure');
    const quantJobs = events.filter(e => e.eventType === 'quant_job');
    const loginEvents = events.filter(e => e.eventType === 'login');
    const configEvents = events.filter(e => e.eventType === 'config_change');
    const tierEvents = events.filter(e => e.eventType === 'tier_change');

    // Calculate P95 for quant jobs
    const quantDurations = quantJobs.map(j => j.duration || 0).sort((a, b) => a - b);
    const p95Index = Math.ceil(quantDurations.length * 0.95) - 1;
    const quantJobP95 = quantDurations[p95Index] || 0;

    return {
      errorRate: events.length > 0 ? (errorEvents.length / events.length) * 100 : 0,
      webhookFailures: webhookFailures.length,
      quantJobP95,
      loginAttempts: loginEvents.length,
      configChanges: configEvents.length,
      tierChanges: tierEvents.length
    };
  }

  /**
   * Export audit logs for compliance
   */
  async exportAuditLogs(startDate: Date, endDate: Date, format: 'json' | 'csv' = 'json'): Promise<string> {
    const events = await this.getAuditEvents(startDate, endDate);
    
    if (format === 'csv') {
      return this.convertToCSV(events);
    }
    
    return JSON.stringify(events, null, 2);
  }

  private generateEventId(): string {
    return `audit_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private getRetentionPeriod(eventType: string): string {
    const retentionPolicies: Record<string, string> = {
      login: '7y',
      config_change: '7y',
      tier_change: '7y',
      webhook_failure: '1y',
      quant_job: '90d'
    };
    return retentionPolicies[eventType] || '1y';
  }

  private getDataClassification(eventType: string): string {
    const classifications: Record<string, string> = {
      login: 'confidential',
      config_change: 'internal',
      tier_change: 'internal',
      webhook_failure: 'internal',
      quant_job: 'internal'
    };
    return classifications[eventType] || 'internal';
  }

  private isSecurityEvent(eventType: string): boolean {
    return ['login', 'logout', 'access_denied', 'config_change', 'tier_change'].includes(eventType);
  }

  private getSeverity(event: AuditEvent): string {
    if (!event.success) {
      if (event.eventType === 'login') return 'high';
      if (event.eventType === 'config_change') return 'medium';
    }
    return 'low';
  }

  private getSecurityTags(event: AuditEvent): string[] {
    const tags = ['audit', event.eventType];
    if (!event.success) tags.push('failure');
    if (event.eventType === 'login') tags.push('authentication');
    if (event.eventType === 'config_change') tags.push('configuration');
    return tags;
  }

  private logMetrics(event: AuditEvent): void {
    const metrics = {
      timestamp: new Date().toISOString(),
      eventType: event.eventType,
      success: event.success,
      duration: event.duration,
      errorCode: event.errorCode,
      tenantId: event.tenantId
    };

    this.metricsLogger.info(metrics, 'Event metrics');
  }

  private assessConfigImpact(resource: string): string {
    // Assess the impact of configuration changes
    if (resource.includes('security') || resource.includes('auth')) return 'high';
    if (resource.includes('billing') || resource.includes('tier')) return 'medium';
    return 'low';
  }

  private getTierFeatureDiff(oldTier: string, newTier: string): string[] {
    // Return feature differences between tiers
    const tierFeatures: Record<string, string[]> = {
      basic: ['dashboard', 'reports'],
      professional: ['dashboard', 'reports', 'api', 'webhooks'],
      enterprise: ['dashboard', 'reports', 'api', 'webhooks', 'sso', 'audit']
    };
    
    const oldFeatures = tierFeatures[oldTier] || [];
    const newFeatures = tierFeatures[newTier] || [];
    
    return newFeatures.filter((f: string) => !oldFeatures.includes(f));
  }

  private getPerformanceClass(duration: number): string {
    if (duration < 1000) return 'fast';
    if (duration < 5000) return 'normal';
    if (duration < 10000) return 'slow';
    return 'critical';
  }

  private async getResourceUsage(): Promise<any> {
    // Get current resource usage metrics
    const usage = process.memoryUsage();
    return {
      memory: {
        rss: usage.rss,
        heapUsed: usage.heapUsed,
        heapTotal: usage.heapTotal
      },
      cpu: process.cpuUsage()
    };
  }

  private getTimeRangeSince(timeRange: string): Date {
    const now = new Date();
    const ranges: Record<string, number> = {
      '1h': 60 * 60 * 1000,
      '24h': 24 * 60 * 60 * 1000,
      '7d': 7 * 24 * 60 * 60 * 1000,
      '30d': 30 * 24 * 60 * 60 * 1000
    };
    
    const ms = ranges[timeRange] || ranges['24h'];
    return new Date(now.getTime() - ms);
  }

  private async getAuditEvents(_since: Date, _until?: Date): Promise<any[]> {
    // In a real implementation, this would read from the audit log files
    // For now, return empty array - this would be implemented with log parsing
    return [];
  }

  private convertToCSV(events: any[]): string {
    if (events.length === 0) return '';
    
    const headers = Object.keys(events[0]);
    const csvRows = [
      headers.join(','),
      ...events.map(event => 
        headers.map(header => {
          const value = event[header];
          return typeof value === 'object' ? JSON.stringify(value) : value;
        }).join(',')
      )
    ];
    
    return csvRows.join('\n');
  }
}

export const auditLogger = new AuditLogger();
export default AuditLogger;