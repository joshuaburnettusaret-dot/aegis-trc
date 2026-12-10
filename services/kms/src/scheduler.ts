import * as cron from 'node-cron';
import { KMSService } from './index';
import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';

const logger = pino({ level: 'info' });

export class RotationScheduler {
  private kmsService: KMSService;
  private scheduledTask: cron.ScheduledTask | null = null;
  private isActive: boolean = false;

  constructor(kmsService: KMSService) {
    this.kmsService = kmsService;
  }

  start(): void {
    if (this.scheduledTask) {
      logger.warn('Rotation scheduler already running');
      return;
    }

    // Run every day at 2:00 AM UTC to check for keys needing rotation
    this.scheduledTask = cron.schedule('0 2 * * *', async () => {
      await this.performScheduledRotation();
    }, {
      scheduled: false,
      timezone: 'UTC'
    });

    this.scheduledTask.start();
    this.isActive = true;
    
    logger.info('Key rotation scheduler started - runs daily at 2:00 AM UTC');
  }

  stop(): void {
    if (this.scheduledTask) {
      this.scheduledTask.stop();
      this.scheduledTask = null;
      this.isActive = false;
      logger.info('Key rotation scheduler stopped');
    }
  }

  isRunning(): boolean {
    return this.isActive && this.scheduledTask !== null;
  }

  // Manual trigger for testing or emergency rotation
  async triggerRotation(): Promise<void> {
    logger.info('Manual rotation trigger initiated');
    await this.performScheduledRotation();
  }

  private async performScheduledRotation(): Promise<void> {
    const sessionId = uuidv4();
    logger.info({ session_id: sessionId }, 'Starting scheduled key rotation check');

    try {
      // Get keys that need rotation (expiring within 7 days)
      const keysToRotate = await this.kmsService.getKeysForRotation(7);
      
      if (keysToRotate.length === 0) {
        logger.info({ session_id: sessionId }, 'No keys require rotation');
        return;
      }

      logger.info({ 
        session_id: sessionId,
        keys_to_rotate: keysToRotate.length 
      }, 'Found keys requiring rotation');

      const rotationResults = {
        total: keysToRotate.length,
        successful: 0,
        failed: 0,
        errors: [] as string[]
      };

      // Process each tenant's key rotation
      for (const key of keysToRotate) {
        try {
          logger.info({ 
            session_id: sessionId,
            tenant_id: key.tenant_id,
            key_id: key.id,
            expires_at: key.expires_at 
          }, 'Rotating tenant key');

          const result = await this.kmsService.rotateTenantKey(
            key.tenant_id, 
            'scheduled'
          );

          if (result.success) {
            rotationResults.successful++;
            logger.info({ 
              session_id: sessionId,
              tenant_id: key.tenant_id,
              records_re_encrypted: result.records_re_encrypted 
            }, 'Key rotation completed successfully');
          } else {
            rotationResults.failed++;
            rotationResults.errors.push(`${key.tenant_id}: ${result.error}`);
            logger.error({ 
              session_id: sessionId,
              tenant_id: key.tenant_id,
              error: result.error 
            }, 'Key rotation failed');
          }

          // Add delay between rotations to avoid overwhelming the system
          await this.sleep(5000); // 5 second delay

        } catch (error: any) {
          rotationResults.failed++;
          rotationResults.errors.push(`${key.tenant_id}: ${error.message}`);
          logger.error({ 
            session_id: sessionId,
            tenant_id: key.tenant_id,
            error: error.message 
          }, 'Key rotation error');
        }
      }

      // Log rotation summary
      logger.info({ 
        session_id: sessionId,
        total: rotationResults.total,
        successful: rotationResults.successful,
        failed: rotationResults.failed,
        errors: rotationResults.errors 
      }, 'Scheduled key rotation completed');

      // Store rotation summary in audit log
      await this.auditRotationSummary(sessionId, rotationResults);

      // Send alerts if there were failures
      if (rotationResults.failed > 0) {
        await this.sendRotationAlert(sessionId, rotationResults);
      }

    } catch (error: any) {
      logger.error({ 
        session_id: sessionId,
        error: error.message,
        stack: error.stack 
      }, 'Scheduled rotation check failed');
    }
  }

  private async auditRotationSummary(sessionId: string, results: any): Promise<void> {
    try {
      await this.kmsService.db.query(`
        INSERT INTO security_audit_log (
          event_type, resource_type, action, actor_type, success, details
        ) VALUES ($1, $2, $3, $4, $5, $6)
      `, [
        'scheduled_rotation',
        'rotation_batch',
        'rotate_keys',
        'scheduler',
        results.failed === 0,
        JSON.stringify({
          session_id: sessionId,
          total_keys: results.total,
          successful_rotations: results.successful,
          failed_rotations: results.failed,
          errors: results.errors,
          timestamp: new Date().toISOString()
        })
      ]);
    } catch (error: any) {
      logger.error({ 
        session_id: sessionId,
        error: error.message 
      }, 'Failed to audit rotation summary');
    }
  }

  private async sendRotationAlert(sessionId: string, results: any): Promise<void> {
    // In a real implementation, this would send alerts via email, Slack, etc.
    logger.warn({ 
      session_id: sessionId,
      failed_rotations: results.failed,
      errors: results.errors 
    }, 'Key rotation failures detected - alerts should be sent');

    // Example: Send to monitoring system
    try {
      // This could integrate with PagerDuty, Slack, email, etc.
      const alertPayload = {
        alert_type: 'key_rotation_failure',
        severity: results.failed > results.successful ? 'high' : 'medium',
        session_id: sessionId,
        failed_count: results.failed,
        total_count: results.total,
        errors: results.errors.slice(0, 5), // Limit error details
        timestamp: new Date().toISOString()
      };

      logger.error({ alert: alertPayload }, 'KEY ROTATION ALERT');
      
      // TODO: Implement actual alerting mechanism
      // await alertingService.sendAlert(alertPayload);
      
    } catch (error: any) {
      logger.error({ 
        session_id: sessionId,
        error: error.message 
      }, 'Failed to send rotation alert');
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Get scheduler status and statistics
  async getSchedulerStatus(): Promise<any> {
    try {
      // Get recent rotation statistics
      const recentRotations = await this.kmsService.db.query(`
        SELECT 
          DATE(started_at) as rotation_date,
          COUNT(*) as total_rotations,
          SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as successful,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed
        FROM key_rotation_log 
        WHERE started_at >= NOW() - INTERVAL '30 days'
        GROUP BY DATE(started_at)
        ORDER BY rotation_date DESC
        LIMIT 30
      `);

      // Get keys needing rotation soon
      const upcomingRotations = await this.kmsService.getKeysForRotation(14);

      return {
        scheduler_active: this.isActive,
        next_scheduled_run: this.scheduledTask?.nextDate()?.toISOString(),
        recent_rotation_stats: recentRotations.rows,
        upcoming_rotations: upcomingRotations.length,
        keys_expiring_soon: upcomingRotations.map(key => ({
          tenant_id: key.tenant_id,
          expires_at: key.expires_at,
          days_until_expiry: Math.ceil((new Date(key.expires_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
        }))
      };
    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to get scheduler status');
      throw error;
    }
  }
}

export default RotationScheduler;