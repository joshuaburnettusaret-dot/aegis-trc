import { Request, Response, NextFunction } from 'express';
import { TenantIsolationMiddleware } from '../../src/middleware/tenantIsolation';
import { DatabaseService } from '../../src/services/database/DatabaseService';

// Mock DatabaseService
jest.mock('../../src/services/database/DatabaseService');

describe('TenantIsolationMiddleware', () => {
  let middleware: TenantIsolationMiddleware;
  let mockDb: jest.Mocked<DatabaseService>;
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  beforeEach(() => {
    mockDb = {
      query: jest.fn(),
    } as any;

    middleware = new TenantIsolationMiddleware(mockDb);
    
    req = {
      user: { id: 'user-123' },
      headers: {},
      tenant: undefined
    };
    
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    
    next = jest.fn();
    
    jest.clearAllMocks();
  });

  describe('extractTenantContext', () => {
    it('should extract tenant context successfully for enterprise user', async () => {
      const mockUserResult = {
        rows: [{
          user_id: 'user-123',
          tenant_id: 'tenant-456',
          role_id: 'role-789',
          role_name: 'admin',
          subscription_tier: 'enterprise',
          multi_tenant_enabled: true
        }]
      };

      const mockPermissionsResult = {
        rows: [
          { permission_name: 'incidents.read' },
          { permission_name: 'incidents.create' },
          { permission_name: 'users.read' }
        ]
      };

      mockDb.query
        .mockResolvedValueOnce(mockUserResult)
        .mockResolvedValueOnce(mockPermissionsResult);

      await middleware.extractTenantContext(req as Request, res as Response, next);

      expect(req.tenant).toEqual({
        tenantId: 'tenant-456',
        userId: 'user-123',
        userRole: 'admin',
        permissions: ['incidents.read', 'incidents.create', 'users.read']
      });
      expect(next).toHaveBeenCalled();
    });

    it('should reject non-enterprise user without multi-tenant enabled', async () => {
      const mockUserResult = {
        rows: [{
          user_id: 'user-123',
          tenant_id: 'tenant-456',
          role_id: 'role-789',
          role_name: 'user',
          subscription_tier: 'professional',
          multi_tenant_enabled: false
        }]
      };

      mockDb.query.mockResolvedValueOnce(mockUserResult);

      await middleware.extractTenantContext(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Multi-tenant access requires Enterprise subscription',
        upgrade_required: true
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('should reject request without user ID', async () => {
      req.user = undefined;
      req.headers = {};

      await middleware.extractTenantContext(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: 'User authentication required'
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('should reject inactive user', async () => {
      mockDb.query.mockResolvedValueOnce({ rows: [] });

      await middleware.extractTenantContext(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        error: 'User not found or inactive'
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('should handle database errors gracefully', async () => {
      mockDb.query.mockRejectedValueOnce(new Error('Database connection failed'));

      await middleware.extractTenantContext(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Internal server error'
      });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('requirePermission', () => {
    beforeEach(() => {
      req.tenant = {
        tenantId: 'tenant-456',
        userId: 'user-123',
        userRole: 'admin',
        permissions: ['incidents.read', 'incidents.create', 'users.read']
      };
    });

    it('should allow access with required permission', () => {
      const permissionMiddleware = middleware.requirePermission('incidents.read');
      
      permissionMiddleware(req as Request, res as Response, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should deny access without required permission', () => {
      const permissionMiddleware = middleware.requirePermission('admin.system');
      
      permissionMiddleware(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Insufficient permissions',
        required_permission: 'admin.system',
        user_permissions: ['incidents.read', 'incidents.create', 'users.read']
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('should deny access without tenant context', () => {
      req.tenant = undefined;
      const permissionMiddleware = middleware.requirePermission('incidents.read');
      
      permissionMiddleware(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Tenant context not found'
      });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('requireRole', () => {
    beforeEach(() => {
      req.tenant = {
        tenantId: 'tenant-456',
        userId: 'user-123',
        userRole: 'admin',
        permissions: ['incidents.read', 'incidents.create', 'users.read']
      };
    });

    it('should allow access with required role', () => {
      const roleMiddleware = middleware.requireRole('admin');
      
      roleMiddleware(req as Request, res as Response, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should deny access without required role', () => {
      const roleMiddleware = middleware.requireRole('super_admin');
      
      roleMiddleware(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Insufficient role',
        required_role: 'super_admin',
        user_role: 'admin'
      });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('validateTenantResource', () => {
    beforeEach(() => {
      req.tenant = {
        tenantId: 'tenant-456',
        userId: 'user-123',
        userRole: 'admin',
        permissions: ['incidents.read']
      };
      req.params = { id: 'resource-123' };
      req.path = '/api/incidents/resource-123';
    });

    it('should allow access to tenant resource', async () => {
      mockDb.query.mockResolvedValueOnce({ rows: [{ id: 'resource-123' }] });

      await middleware.validateTenantResource(req as Request, res as Response, next);

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('SELECT 1 FROM incidents'),
        ['resource-123', 'tenant-456']
      );
      expect(next).toHaveBeenCalled();
    });

    it('should deny access to resource from different tenant', async () => {
      mockDb.query.mockResolvedValueOnce({ rows: [] });

      await middleware.validateTenantResource(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        error: 'Resource not found'
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('should continue without validation when no resource ID provided', async () => {
      req.params = {};

      await middleware.validateTenantResource(req as Request, res as Response, next);

      expect(mockDb.query).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalled();
    });

    it('should handle database errors during resource validation', async () => {
      mockDb.query.mockRejectedValueOnce(new Error('Database error'));

      await middleware.validateTenantResource(req as Request, res as Response, next);

      expect(res.status).toHaveBeenCalledWith(expect.any(Number)); // 500 or appropriate error code
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.any(String)
        })
      );
      expect(next).not.toHaveBeenCalled();
    });
  });
});