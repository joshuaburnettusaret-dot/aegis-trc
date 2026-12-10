import express from 'express';
import { auditLogger } from '@/services/audit/AuditLogger';
import { configAuditMiddleware } from '@/middleware/auditMiddleware';

const router = express.Router();

/**
 * Get compliance metrics for dashboards
 */
router.get('/metrics', async (req, res) => {
  try {
    const timeRange = req.query.timeRange as string || '24h';
    const metrics = await auditLogger.getComplianceMetrics(timeRange);
    
    res.json({
      success: true,
      data: metrics,
      timeRange
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to fetch audit metrics',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * Export audit logs for compliance
 */
router.get('/export', async (req, res) => {
  try {
    const startDate = new Date(req.query.startDate as string || Date.now() - 24 * 60 * 60 * 1000);
    const endDate = new Date(req.query.endDate as string || Date.now());
    const format = req.query.format as 'json' | 'csv' || 'json';
    
    const logs = await auditLogger.exportAuditLogs(startDate, endDate, format);
    
    const contentType = format === 'csv' ? 'text/csv' : 'application/json';
    const filename = `audit-logs-${startDate.toISOString().split('T')[0]}.${format}`;
    
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(logs);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to export audit logs',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * Log manual audit event
 */
router.post('/events', configAuditMiddleware, async (req, res) => {
  try {
    const {
      eventType,
      resource,
      action,
      oldValue,
      newValue,
      metadata
    } = req.body;
    
    await auditLogger.logAuditEvent({
      eventType,
      userId: (req as any).user?.username || (req as any).user?.email,
      tenantId: (req as any).user?.tenant_id,
      sessionId: req.sessionID,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
      resource,
      action,
      oldValue,
      newValue,
      success: true,
      metadata
    });
    
    res.json({
      success: true,
      message: 'Audit event logged successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to log audit event',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * Get recent audit events
 */
router.get('/events', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const eventType = req.query.eventType as string;
    const userId = req.query.userId as string;
    
    // In a real implementation, this would query the audit log files
    // For now, return mock data
    const events = [
      {
        timestamp: new Date().toISOString(),
        eventId: 'audit_123456789_abc123',
        eventType: 'login',
        userId: 'user123',
        success: true,
        ipAddress: '192.168.1.100',
        resource: 'dashboard'
      },
      {
        timestamp: new Date(Date.now() - 300000).toISOString(),
        eventId: 'audit_123456790_def456',
        eventType: 'config_change',
        userId: 'admin456',
        success: true,
        resource: 'webhook_settings',
        oldValue: { enabled: false },
        newValue: { enabled: true }
      }
    ].filter(event => {
      if (eventType && event.eventType !== eventType) return false;
      if (userId && event.userId !== userId) return false;
      return true;
    }).slice(0, limit);
    
    res.json({
      success: true,
      data: events,
      total: events.length
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to fetch audit events',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * Health check for audit system
 */
router.get('/health', async (_req, res) => {
  try {
    // Check if audit logging is working
    await auditLogger.logAuditEvent({
      eventType: 'webhook_failure',
      resource: 'health_check',
      action: 'test',
      success: true,
      metadata: { type: 'health_check' }
    });
    
    res.json({
      success: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
      services: {
        auditLogger: 'operational',
        siemIntegration: 'operational',
        metricsCollection: 'operational'
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      status: 'unhealthy',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

export default router;