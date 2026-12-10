import { licensingService } from '@/services/licensingService';
import { tenantService } from '@/services/tenantService';

export class FeatureGatingMiddleware {
  private static instance: FeatureGatingMiddleware;

  static getInstance(): FeatureGatingMiddleware {
    if (!FeatureGatingMiddleware.instance) {
      FeatureGatingMiddleware.instance = new FeatureGatingMiddleware();
    }
    return FeatureGatingMiddleware.instance;
  }

  // Check if user can access a feature
  canAccessFeature(feature: string, tenantId?: string): boolean {
    const currentUser = tenantService.getCurrentUser();
    const targetTenantId = tenantId || currentUser?.tenant_id;
    
    if (!targetTenantId) {
      return false;
    }

    const flags = licensingService.getFeatureFlags(targetTenantId);

    switch (feature) {
      case 'api_access':
        return flags.api_access;
      case 'monte_carlo_modeling':
        return flags.monte_carlo_modeling;
      case 'advanced_crq':
        return flags.advanced_crq;
      case 'threat_correlation':
        return flags.threat_correlation;
      case 'multi_tenancy':
        return flags.multi_tenancy;
      case 'dashboard_customization':
        return flags.dashboard_customization;
      case 'compliance_frameworks':
        return flags.compliance_frameworks;
      case 'white_label':
        return flags.white_label;
      case 'dedicated_support':
        return flags.dedicated_support;
      case 'integrations': {
        const integrationLimit = licensingService.checkUsageLimit('integrations', targetTenantId);
        return !integrationLimit.exceeded;
      }
      case 'users': {
        const userLimit = licensingService.checkUsageLimit('users', targetTenantId);
        return !userLimit.exceeded;
      }
      default:
        return false;
    }
  }

  // Check usage limits before allowing action
  checkUsageLimit(action: 'add_user' | 'add_integration' | 'api_call' | 'monte_carlo_run', tenantId?: string): {
    allowed: boolean;
    reason?: string;
    current?: number;
    limit?: number | 'unlimited';
  } {
    const currentUser = tenantService.getCurrentUser();
    const targetTenantId = tenantId || currentUser?.tenant_id;
    
    if (!targetTenantId) {
      return { allowed: false, reason: 'No tenant context' };
    }

    switch (action) {
      case 'add_user': {
        const userCheck = licensingService.checkUsageLimit('users', targetTenantId);
        if (userCheck.exceeded) {
          return { 
            allowed: false, 
            reason: 'User limit exceeded', 
            current: userCheck.current, 
            limit: userCheck.limit 
          };
        }
        return { allowed: true };
      }

      case 'add_integration': {
        const integrationCheck = licensingService.checkUsageLimit('integrations', targetTenantId);
        if (integrationCheck.exceeded) {
          return { 
            allowed: false, 
            reason: 'Integration limit exceeded', 
            current: integrationCheck.current, 
            limit: integrationCheck.limit 
          };
        }
        return { allowed: true };
      }

      case 'api_call':
        if (!this.canAccessFeature('api_access', targetTenantId)) {
          return { allowed: false, reason: 'API access not available in current plan' };
        }
        return { allowed: true };

      case 'monte_carlo_run': {
        if (!this.canAccessFeature('monte_carlo_modeling', targetTenantId)) {
          return { allowed: false, reason: 'Monte Carlo modeling not available in current plan' };
        }
        const monteCarloCheck = licensingService.checkUsageLimit('monte_carlo', targetTenantId);
        if (monteCarloCheck.exceeded) {
          return { 
            allowed: false, 
            reason: 'Monte Carlo iteration limit exceeded', 
            current: monteCarloCheck.current, 
            limit: monteCarloCheck.limit 
          };
        }
        return { allowed: true };
      }

      default:
        return { allowed: false, reason: 'Unknown action' };
    }
  }

  // Record usage when action is performed
  recordUsage(action: 'user_added' | 'integration_added' | 'api_called' | 'monte_carlo_run', tenantId?: string): void {
    const currentUser = tenantService.getCurrentUser();
    const targetTenantId = tenantId || currentUser?.tenant_id;
    
    if (!targetTenantId) return;

    switch (action) {
      case 'user_added':
        licensingService.updateUsage(targetTenantId, 'users', 1);
        break;
      case 'integration_added':
        licensingService.updateUsage(targetTenantId, 'integrations', 1);
        break;
      case 'api_called':
        licensingService.updateUsage(targetTenantId, 'api_calls', 1);
        break;
      case 'monte_carlo_run':
        licensingService.updateUsage(targetTenantId, 'monte_carlo', 1);
        break;
    }
  }

  // Get feature restrictions for UI display
  getFeatureRestrictions(tenantId?: string): {
    feature: string;
    available: boolean;
    reason?: string;
    upgradeRequired?: string;
  }[] {
    const currentUser = tenantService.getCurrentUser();
    const targetTenantId = tenantId || currentUser?.tenant_id;
    
    if (!targetTenantId) return [];

    const tier = licensingService.getCurrentLicenseTier(targetTenantId);
    const features = [
      {
        feature: 'API Access',
        available: this.canAccessFeature('api_access', targetTenantId),
        reason: !tier?.api_access ? 'API access not included in current plan' : undefined,
        upgradeRequired: !tier?.api_access ? 'Professional' : undefined
      },
      {
        feature: 'Monte Carlo Modeling',
        available: this.canAccessFeature('monte_carlo_modeling', targetTenantId),
        reason: !this.canAccessFeature('monte_carlo_modeling', targetTenantId) ? 'Monte Carlo modeling not available' : undefined,
        upgradeRequired: !this.canAccessFeature('monte_carlo_modeling', targetTenantId) ? 'Professional' : undefined
      },
      {
        feature: 'Advanced CRQ',
        available: this.canAccessFeature('advanced_crq', targetTenantId),
        reason: !this.canAccessFeature('advanced_crq', targetTenantId) ? 'Advanced CRQ modeling requires upgrade' : undefined,
        upgradeRequired: !this.canAccessFeature('advanced_crq', targetTenantId) ? 'Professional' : undefined
      },
      {
        feature: 'Threat Correlation',
        available: this.canAccessFeature('threat_correlation', targetTenantId),
        reason: !this.canAccessFeature('threat_correlation', targetTenantId) ? 'Threat correlation not available' : undefined,
        upgradeRequired: !this.canAccessFeature('threat_correlation', targetTenantId) ? 'Professional' : undefined
      },
      {
        feature: 'Multi-Tenancy',
        available: this.canAccessFeature('multi_tenancy', targetTenantId),
        reason: !this.canAccessFeature('multi_tenancy', targetTenantId) ? 'Multi-tenancy requires Enterprise plan' : undefined,
        upgradeRequired: !this.canAccessFeature('multi_tenancy', targetTenantId) ? 'Enterprise' : undefined
      }
    ];

    return features;
  }
}

export const featureGating = FeatureGatingMiddleware.getInstance();