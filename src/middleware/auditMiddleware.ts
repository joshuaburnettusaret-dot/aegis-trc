import { Request, Response, NextFunction } from 'express';
import { auditLogger } from '@/services/audit/AuditLogger';

/**
 * Middleware to automatically log audit events for API requests
 */
export const auditMiddleware = (eventType: 'config_change' | 'tier_change' | 'webhook_failure' | 'quant_job') => {
  return async (req: Request, res: Response, next: NextFunction) => {
    const startTime = Date.now();
    const originalSend = res.send;
    
    // Capture response data
    res.send = function(data: any) {
      const duration = Date.now() - startTime;
      const success = res.statusCode >= 200 && res.statusCode < 400;
      
      // Log the audit event
      auditLogger.logAuditEvent({
        eventType,
        userId: (req as any).user?.username || (req as any).user?.email,
        tenantId: (req as any).user?.tenant_id,
        sessionId: req.sessionID,
        ipAddress: req.ip || req.connection.remoteAddress,
        userAgent: req.get('User-Agent'),
        resource: req.originalUrl,
        action: req.method,
        success,
        duration,
        errorCode: success ? undefined : res.statusCode.toString(),
        errorMessage: success ? undefined : data?.message || 'Request failed',
        metadata: {
          method: req.method,
          url: req.originalUrl,
          body: req.method !== 'GET' ? req.body : undefined,
          query: req.query,
          statusCode: res.statusCode
        }
      }).catch(err => {
        console.error('Failed to log audit event:', err);
      });
      
      return originalSend.call(this, data);
    };
    
    next();
  };
};

/**
 * Middleware to log authentication events
 */
export const authAuditMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  const originalSend = res.send;
  
  res.send = function(data: any) {
    const success = res.statusCode >= 200 && res.statusCode < 400;
    
    if (req.originalUrl.includes('/login') || req.originalUrl.includes('/auth')) {
      auditLogger.logLogin(
        req.body?.email || (req as any).user?.username || 'unknown',
        (req as any).user?.tenant_id || 'unknown',
        req.sessionID || 'unknown',
        req.ip || req.connection.remoteAddress || 'unknown',
        req.get('User-Agent') || 'unknown',
        success,
        success ? undefined : data?.message || 'Authentication failed'
      ).catch(err => {
        console.error('Failed to log authentication event:', err);
      });
    }
    
    return originalSend.call(this, data);
  };
  
  next();
};

/**
 * Middleware to log configuration changes
 */
export const configAuditMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'PUT' || req.method === 'PATCH' || req.method === 'POST') {
    const originalSend = res.send;
    
    res.send = function(data: any) {
      const success = res.statusCode >= 200 && res.statusCode < 400;
      
      if (success && (req as any).user) {
        auditLogger.logConfigChange(
          (req as any).user.username || (req as any).user.email || 'unknown',
          (req as any).user.tenant_id || 'unknown',
          req.originalUrl,
          req.body?.oldValue || null,
          req.body?.newValue || req.body,
          success
        ).catch(err => {
          console.error('Failed to log config change:', err);
        });
      }
      
      return originalSend.call(this, data);
    };
  }
  
  next();
};

/**
 * Middleware to log tier changes
 */
export const tierAuditMiddleware = async (req: Request, res: Response, next: NextFunction) => {
  if (req.originalUrl.includes('/subscription') || req.originalUrl.includes('/tier')) {
    const originalSend = res.send;
    
    res.send = function(data: any) {
      const success = res.statusCode >= 200 && res.statusCode < 400;
      
      if (success && (req as any).user && (req.method === 'PUT' || req.method === 'PATCH')) {
        auditLogger.logTierChange(
          (req as any).user.username || (req as any).user.email || 'unknown',
          (req as any).user.tenant_id || 'unknown',
          req.body?.oldTier || 'unknown',
          req.body?.newTier || req.body?.tier || 'unknown',
          success
        ).catch(err => {
          console.error('Failed to log tier change:', err);
        });
      }
      
      return originalSend.call(this, data);
    };
  }
  
  next();
};

/**
 * Global error handler with audit logging
 */
export const errorAuditMiddleware = (err: any, req: Request, _res: Response, next: NextFunction) => {
  // Log the error event
  auditLogger.logAuditEvent({
    eventType: 'webhook_failure', // Using webhook_failure as generic error type
    userId: (req as any).user?.username || (req as any).user?.email,
    tenantId: (req as any).user?.tenant_id,
    sessionId: req.sessionID,
    ipAddress: req.ip || req.connection.remoteAddress,
    userAgent: req.get('User-Agent'),
    resource: req.originalUrl,
    action: req.method,
    success: false,
    errorCode: err.status?.toString() || '500',
    errorMessage: err.message || 'Internal server error',
    metadata: {
      stack: err.stack,
      method: req.method,
      url: req.originalUrl,
      body: req.body,
      query: req.query
    }
  }).catch(logErr => {
    console.error('Failed to log error event:', logErr);
  });
  
  next(err);
};

export default {
  auditMiddleware,
  authAuditMiddleware,
  configAuditMiddleware,
  tierAuditMiddleware,
  errorAuditMiddleware
};