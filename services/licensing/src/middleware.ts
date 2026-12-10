import { Request, Response, NextFunction } from 'express';
import { LicensingService } from './index';
import pino from 'pino';

const logger = pino({ level: 'info' });

export interface EnforcementRequest extends Request {
  enforcement?: {
    allowed: boolean;
    reason?: string;
    current_usage?: number;
    limit?: number;
  };
  tenant_id?: string;
}

export class FeatureGatingMiddleware {
  private licensing: LicensingService;

  constructor(licensing: LicensingService) {
    this.licensing = licensing;
  }

  // Middleware factory for enforcing tier limits
  enforceTier(feature: string) {
    return async (req: EnforcementRequest, res: Response, next: NextFunction) => {
      try {
        const tenantId = req.headers['x-tenant-id'] as string || req.tenant_id;
        
        if (!tenantId) {
          return res.status(400).json({ 
            error: 'Missing tenant ID',
            code: 'MISSING_TENANT_ID' 
          });
        }

        const enforcement = await this.licensing.enforceTierLimit(tenantId, feature);
        
        // Log enforcement attempt
        logger.info('Feature enforcement check', {
          tenant_id: tenantId,
          feature,
          allowed: enforcement.allowed,
          reason: enforcement.reason,
          current_usage: enforcement.current_usage,
          limit: enforcement.limit,
          ip: req.ip,
          user_agent: req.headers['user-agent'],
        });

        if (!enforcement.allowed) {
          // Log to audit trail
          logger.warn('Feature access denied', {
            tenant_id: tenantId,
            feature,
            reason: enforcement.reason,
            current_usage: enforcement.current_usage,
            limit: enforcement.limit,
            ip: req.ip,
            endpoint: req.path,
          });

          return res.status(403).json({
            error: 'Feature not available in current tier',
            code: 'TIER_LIMIT_EXCEEDED',
            feature,
            reason: enforcement.reason,
            current_usage: enforcement.current_usage,
            limit: enforcement.limit,
            upgrade_required: true,
          });
        }

        // Add enforcement info to request for downstream use
        req.enforcement = enforcement;
        req.tenant_id = tenantId;
        next();
      } catch (error: any) {
        logger.error('Error in feature enforcement middleware', {
          error: error.message,
          feature,
          tenant_id: req.headers['x-tenant-id'],
        });
        
        res.status(500).json({ 
          error: 'Internal server error',
          code: 'ENFORCEMENT_ERROR' 
        });
      }
    };
  }

  // Usage tracking middleware
  trackUsage(metric: 'users_active_count' | 'integrations_active_count' | 'api_calls' | 'monte_carlo_runs', value: number = 1) {
    return async (req: EnforcementRequest, res: Response, next: NextFunction) => {
      try {
        const tenantId = req.tenant_id || req.headers['x-tenant-id'] as string;
        
        if (tenantId) {
          await this.licensing.recordUsageEvent({
            tenant_id: tenantId,
            metric,
            value,
            occurred_at: new Date(),
            source: 'api',
            meta: {
              endpoint: req.path,
              method: req.method,
              ip: req.ip,
              user_agent: req.headers['user-agent'],
            },
          });

          logger.debug('Usage event recorded', {
            tenant_id: tenantId,
            metric,
            value,
            endpoint: req.path,
          });
        }

        next();
      } catch (error: any) {
        logger.error('Error tracking usage', {
          error: error.message,
          metric,
          tenant_id: req.tenant_id,
        });
        
        // Don't fail the request if usage tracking fails
        next();
      }
    };
  }

  // Combined enforcement and tracking
  enforceAndTrack(
    feature: string, 
    metric: 'users_active_count' | 'integrations_active_count' | 'api_calls' | 'monte_carlo_runs',
    value: number = 1
  ) {
    return [
      this.enforceTier(feature),
      this.trackUsage(metric, value),
    ];
  }
}

export default FeatureGatingMiddleware;