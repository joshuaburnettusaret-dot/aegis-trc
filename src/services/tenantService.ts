import { User, Tenant } from '@/types/auth';

export class TenantService {
  private static instance: TenantService;
  private currentUser: User | null = null;
  private tenants: Map<string, Tenant> = new Map();

  static getInstance(): TenantService {
    if (!TenantService.instance) {
      TenantService.instance = new TenantService();
      TenantService.instance.initializeData();
    }
    return TenantService.instance;
  }

  private initializeData(): void {
    // Initialize mock tenants
    this.tenants.set('tenant_001', {
      id: 'tenant_001',
      name: 'Demo Corporation',
      domain: 'demo.com',
      subscription_tier: 'professional',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });

    this.tenants.set('system', {
      id: 'system',
      name: 'System Administration',
      domain: 'aegiscyber.com',
      subscription_tier: 'enterprise_plus',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
  }

  setCurrentUser(user: User): void {
    this.currentUser = user;
  }

  getCurrentUser(): User | null {
    return this.currentUser;
  }

  getTenant(tenantId: string): Tenant | undefined {
    return this.tenants.get(tenantId);
  }

  // Check if user has specific permission
  hasPermission(permission: string): boolean {
    if (!this.currentUser) return false;
    
    const userPermissions = this.currentUser.permissions || [];
    return userPermissions.includes(permission);
  }

  // Get JWT scopes for current user
  getJWTScopes(): string[] {
    if (!this.currentUser || !this.currentUser.jwt_scopes) return [];
    return this.currentUser.jwt_scopes;
  }

  // Check if user has specific JWT scope
  hasJWTScope(scope: string): boolean {
    const scopes = this.getJWTScopes();
    return scopes.includes(scope);
  }

  // Get all tenants (for admin use)
  getAllTenants(): Tenant[] {
    return Array.from(this.tenants.values());
  }

  // Create new tenant
  createTenant(tenant: Omit<Tenant, 'id' | 'created_at' | 'updated_at'>): Tenant {
    const newTenant: Tenant = {
      ...tenant,
      id: `tenant_${Date.now()}`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    
    this.tenants.set(newTenant.id, newTenant);
    return newTenant;
  }

  // Update tenant
  updateTenant(tenantId: string, updates: Partial<Tenant>): Tenant | null {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) return null;

    const updatedTenant: Tenant = {
      ...tenant,
      ...updates,
      updated_at: new Date().toISOString()
    };

    this.tenants.set(tenantId, updatedTenant);
    return updatedTenant;
  }

  // Delete tenant
  deleteTenant(tenantId: string): boolean {
    return this.tenants.delete(tenantId);
  }

  // Check if current user belongs to specific tenant
  belongsToTenant(tenantId: string): boolean {
    return this.currentUser?.tenant_id === tenantId;
  }

  // Get users for current tenant (mock implementation)
  getTenantUsers(tenantId?: string): User[] {
    const targetTenantId = tenantId || this.currentUser?.tenant_id;
    if (!targetTenantId) return [];

    // Mock users for demonstration
    return [
      {
        id: 'usr_001',
        username: 'John Smith',
        email: 'john.smith@company.com',
        tenant_id: targetTenantId,
        role: 'CISO',
        permissions: ['view_all_data', 'manage_users', 'configure_system'],
        jwt_scopes: ['admin', 'read', 'write'],
        created_at: '2024-01-15T10:00:00Z'
      },
      {
        id: 'usr_002',
        username: 'Sarah Johnson',
        email: 'sarah.johnson@company.com',
        tenant_id: targetTenantId,
        role: 'Security_Analyst',
        permissions: ['view_threats', 'manage_incidents', 'view_assets'],
        jwt_scopes: ['read', 'write', 'incidents'],
        created_at: '2024-01-20T14:30:00Z'
      }
    ];
  }

  // Validate tenant access
  validateTenantAccess(tenantId: string, requiredPermission?: string): boolean {
    if (!this.belongsToTenant(tenantId)) {
      return false;
    }

    if (requiredPermission && !this.hasPermission(requiredPermission)) {
      return false;
    }

    return true;
  }
}

export const tenantService = TenantService.getInstance();