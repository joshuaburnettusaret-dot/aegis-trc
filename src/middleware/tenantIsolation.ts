import { Request, Response, NextFunction } from 'express';
import { DatabaseService } from '../services/database/DatabaseService';

export interface TenantContext {
  tenantId: string;
  userId: string;
  userRole: string;
  permissions: string[];
}

// eslint-disable-next-line @typescript-eslint/no-namespace
declare global {
  namespace Express {
    interface Request {
      tenant?: TenantContext;
    }
  }
}

export class TenantIsolationMiddleware {
  private db: DatabaseService;

  constructor(db: DatabaseService) {
    this.db = db;
  }

  // Extract tenant context from JWT or session
  async extractTenantContext(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Extract user ID from JWT token (assuming it's already validated)
      const userId = req.user?.id || req.headers['x-user-id'] as string;
      
      if (!userId) {
        res.status(401).json({ error: 'User authentication required' });
        return;
      }

      // Get user's tenant and role information
      const userResult = await this.db.query(`
        SELECT 
          u.id as user_id,
          u.tenant_id,
          u.role_id,
          r.name as role_name,
          t.subscription_tier,
          t.multi_tenant_enabled
        FROM users u
        JOIN roles r ON u.role_id = r.id
        JOIN tenants t ON u.tenant_id = t.id
        WHERE u.id = $1 AND u.active = true AND t.active = true
      `, [userId]);

      if (userResult.rows.length === 0) {
        res.status(403).json({ error: 'User not found or inactive' });
        return;
      }

      const user = userResult.rows[0];

      // Check if multi-tenancy is enabled for this tenant's tier
      if (!user.multi_tenant_enabled && user.subscription_tier !== 'enterprise') {
        res.status(403).json({ 
          error: 'Multi-tenant access requires Enterprise subscription',
          upgrade_required: true 
        });
        return;
      }

      // Get user permissions
      const permissionsResult = await this.db.query(`
        SELECT DISTINCT p.name as permission_name
        FROM role_permissions rp
        JOIN permissions p ON rp.permission_id = p.id
        WHERE rp.role_id = $1 AND rp.tenant_id = $2
      `, [user.role_id, user.tenant_id]);

      const permissions = permissionsResult.rows.map((row: any) => row.permission_name);

      // Set tenant context
      req.tenant = {
        tenantId: user.tenant_id,
        userId: user.user_id,
        userRole: user.role_name,
        permissions: permissions
      };

      next();
    } catch (error) {
      console.error('Tenant isolation middleware error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }

  // Require specific permission
  requirePermission(permission: string) {
    return (req: Request, res: Response, next: NextFunction) => {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context not found' });
        return;
      }

      if (!req.tenant.permissions.includes(permission)) {
        res.status(403).json({ 
          error: 'Insufficient permissions',
          required_permission: permission,
          user_permissions: req.tenant.permissions
        });
        return;
      }

      next();
    };
  }

  // Require specific role
  requireRole(role: string) {
    return (req: Request, res: Response, next: NextFunction) => {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context not found' });
        return;
      }

      if (req.tenant.userRole !== role) {
        res.status(403).json({ 
          error: 'Insufficient role',
          required_role: role,
          user_role: req.tenant.userRole
        });
        return;
      }

      next();
    };
  }

  // Validate tenant access to resource
  async validateTenantResource(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context not found' });
        return;
      }

      const resourceId = req.params.id || req.params.resourceId;
      const resourceType = req.params.resourceType || this.extractResourceTypeFromPath(req.path);

      if (resourceId && resourceType) {
        const hasAccess = await this.checkTenantResourceAccess(
          req.tenant.tenantId,
          resourceType,
          resourceId
        );

        if (!hasAccess) {
          res.status(404).json({ error: 'Resource not found' }); // Don't reveal existence
          return;
        }
      }

      next();
    } catch (error) {
      console.error('Tenant resource validation error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  }

  private extractResourceTypeFromPath(path: string): string {
    const pathParts = path.split('/');
    // Extract resource type from API path like /api/incidents/123 -> incidents
    return pathParts[2] || 'unknown';
  }

  private async checkTenantResourceAccess(
    tenantId: string, 
    resourceType: string, 
    resourceId: string
  ): Promise<boolean> {
    try {
      // Dynamic query based on resource type
      const tableName = this.getTableNameForResource(resourceType);
      
      const result = await this.db.query(`
        SELECT 1 FROM ${tableName} 
        WHERE id = $1 AND tenant_id = $2 
        LIMIT 1
      `, [resourceId, tenantId]);

      return result.rows.length > 0;
    } catch (error) {
      console.error('Error checking tenant resource access:', error);
      return false;
    }
  }

  private getTableNameForResource(resourceType: string): string {
    const resourceTableMap: Record<string, string> = {
      'incidents': 'incidents',
      'assets': 'assets',
      'vulnerabilities': 'vulnerabilities',
      'compliance_reports': 'compliance_reports',
      'users': 'users',
      'connectors': 'connector_configs',
      'dashboards': 'dashboards',
      'reports': 'reports'
    };

    return resourceTableMap[resourceType] || resourceType;
  }
}