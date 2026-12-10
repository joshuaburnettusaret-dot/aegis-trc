import { DatabaseService } from '../database/DatabaseService';

export interface Role {
  id: string;
  name: string;
  description: string;
  tenant_id: string;
  is_system_role: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface Permission {
  id: string;
  name: string;
  resource: string;
  action: string;
  description: string;
  created_at: Date;
}

export interface RolePermission {
  role_id: string;
  permission_id: string;
  tenant_id: string;
  granted_at: Date;
  granted_by: string;
}

export interface UserRole {
  user_id: string;
  role_id: string;
  tenant_id: string;
  assigned_at: Date;
  assigned_by: string;
  expires_at?: Date;
}

export class RBACService {
  private db: DatabaseService;

  constructor(db: DatabaseService) {
    this.db = db;
  }

  // Role Management
  async createRole(
    tenantId: string, 
    name: string, 
    description: string, 
    createdBy: string,
    isSystemRole: boolean = false
  ): Promise<Role> {
    const result = await this.db.query(`
      INSERT INTO roles (id, name, description, tenant_id, is_system_role, created_by)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)
      RETURNING *
    `, [name, description, tenantId, isSystemRole, createdBy]);

    return result.rows[0];
  }

  async getRolesByTenant(tenantId: string): Promise<Role[]> {
    const result = await this.db.query(`
      SELECT * FROM roles 
      WHERE tenant_id = $1 OR is_system_role = true
      ORDER BY is_system_role DESC, name ASC
    `, [tenantId]);

    return result.rows;
  }

  async updateRole(
    roleId: string, 
    tenantId: string, 
    updates: Partial<Role>,
    updatedBy: string
  ): Promise<Role> {
    const setClause = Object.keys(updates)
      .map((key, index) => `${key} = $${index + 4}`)
      .join(', ');
    
    const values = Object.values(updates);

    const result = await this.db.query(`
      UPDATE roles 
      SET ${setClause}, updated_at = NOW(), updated_by = $3
      WHERE id = $1 AND tenant_id = $2 AND is_system_role = false
      RETURNING *
    `, [roleId, tenantId, updatedBy, ...values]);

    if (result.rows.length === 0) {
      throw new Error('Role not found or cannot be modified');
    }

    return result.rows[0];
  }

  async deleteRole(roleId: string, tenantId: string): Promise<void> {
    // Check if role is in use
    const usageResult = await this.db.query(`
      SELECT COUNT(*) as count FROM user_roles 
      WHERE role_id = $1 AND tenant_id = $2
    `, [roleId, tenantId]);

    if (parseInt(usageResult.rows[0].count) > 0) {
      throw new Error('Cannot delete role that is assigned to users');
    }

    const result = await this.db.query(`
      DELETE FROM roles 
      WHERE id = $1 AND tenant_id = $2 AND is_system_role = false
    `, [roleId, tenantId]);

    if (result.rowCount === 0) {
      throw new Error('Role not found or cannot be deleted');
    }
  }

  // Permission Management
  async getAllPermissions(): Promise<Permission[]> {
    const result = await this.db.query(`
      SELECT * FROM permissions 
      ORDER BY resource, action
    `);

    return result.rows;
  }

  async getPermissionsByRole(roleId: string, tenantId: string): Promise<Permission[]> {
    const result = await this.db.query(`
      SELECT p.* FROM permissions p
      JOIN role_permissions rp ON p.id = rp.permission_id
      WHERE rp.role_id = $1 AND rp.tenant_id = $2
      ORDER BY p.resource, p.action
    `, [roleId, tenantId]);

    return result.rows;
  }

  async grantPermissionToRole(
    roleId: string, 
    permissionId: string, 
    tenantId: string,
    grantedBy: string
  ): Promise<void> {
    await this.db.query(`
      INSERT INTO role_permissions (role_id, permission_id, tenant_id, granted_by)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (role_id, permission_id, tenant_id) DO NOTHING
    `, [roleId, permissionId, tenantId, grantedBy]);
  }

  async revokePermissionFromRole(
    roleId: string, 
    permissionId: string, 
    tenantId: string
  ): Promise<void> {
    await this.db.query(`
      DELETE FROM role_permissions 
      WHERE role_id = $1 AND permission_id = $2 AND tenant_id = $3
    `, [roleId, permissionId, tenantId]);
  }

  // User Role Assignment
  async assignRoleToUser(
    userId: string, 
    roleId: string, 
    tenantId: string,
    assignedBy: string,
    expiresAt?: Date
  ): Promise<void> {
    await this.db.query(`
      INSERT INTO user_roles (user_id, role_id, tenant_id, assigned_by, expires_at)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (user_id, role_id, tenant_id) 
      DO UPDATE SET 
        assigned_by = $4, 
        assigned_at = NOW(), 
        expires_at = $5
    `, [userId, roleId, tenantId, assignedBy, expiresAt]);
  }

  async removeRoleFromUser(
    userId: string, 
    roleId: string, 
    tenantId: string
  ): Promise<void> {
    await this.db.query(`
      DELETE FROM user_roles 
      WHERE user_id = $1 AND role_id = $2 AND tenant_id = $3
    `, [userId, roleId, tenantId]);
  }

  async getUserRoles(userId: string, tenantId: string): Promise<Role[]> {
    const result = await this.db.query(`
      SELECT r.* FROM roles r
      JOIN user_roles ur ON r.id = ur.role_id
      WHERE ur.user_id = $1 AND ur.tenant_id = $2 
        AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
      ORDER BY r.name
    `, [userId, tenantId]);

    return result.rows;
  }

  async getUserPermissions(userId: string, tenantId: string): Promise<Permission[]> {
    const result = await this.db.query(`
      SELECT DISTINCT p.* FROM permissions p
      JOIN role_permissions rp ON p.id = rp.permission_id
      JOIN user_roles ur ON rp.role_id = ur.role_id
      WHERE ur.user_id = $1 AND ur.tenant_id = $2 AND rp.tenant_id = $2
        AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
      ORDER BY p.resource, p.action
    `, [userId, tenantId]);

    return result.rows;
  }

  // Permission Checking
  async hasPermission(
    userId: string, 
    tenantId: string, 
    resource: string, 
    action: string
  ): Promise<boolean> {
    const result = await this.db.query(`
      SELECT 1 FROM permissions p
      JOIN role_permissions rp ON p.id = rp.permission_id
      JOIN user_roles ur ON rp.role_id = ur.role_id
      WHERE ur.user_id = $1 AND ur.tenant_id = $2 AND rp.tenant_id = $2
        AND p.resource = $3 AND p.action = $4
        AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
      LIMIT 1
    `, [userId, tenantId, resource, action]);

    return result.rows.length > 0;
  }

  async hasRole(userId: string, tenantId: string, roleName: string): Promise<boolean> {
    const result = await this.db.query(`
      SELECT 1 FROM roles r
      JOIN user_roles ur ON r.id = ur.role_id
      WHERE ur.user_id = $1 AND ur.tenant_id = $2 
        AND r.name = $3
        AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
      LIMIT 1
    `, [userId, tenantId, roleName]);

    return result.rows.length > 0;
  }

  // Bulk Operations
  async bulkAssignRoles(
    assignments: Array<{
      userId: string;
      roleId: string;
      tenantId: string;
      expiresAt?: Date;
    }>,
    assignedBy: string
  ): Promise<void> {
    const client = await this.db.getClient();
    
    try {
      await client.query('BEGIN');

      for (const assignment of assignments) {
        await client.query(`
          INSERT INTO user_roles (user_id, role_id, tenant_id, assigned_by, expires_at)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (user_id, role_id, tenant_id) 
          DO UPDATE SET 
            assigned_by = $4, 
            assigned_at = NOW(), 
            expires_at = $5
        `, [
          assignment.userId, 
          assignment.roleId, 
          assignment.tenantId, 
          assignedBy, 
          assignment.expiresAt
        ]);
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // Cleanup expired roles
  async cleanupExpiredRoles(): Promise<number> {
    const result = await this.db.query(`
      DELETE FROM user_roles 
      WHERE expires_at IS NOT NULL AND expires_at <= NOW()
    `);

    return result.rowCount || 0;
  }

  // Audit and Reporting
  async getRoleAssignmentHistory(
    tenantId: string, 
    userId?: string, 
    limit: number = 100
  ): Promise<any[]> {
    let query = `
      SELECT 
        ur.*,
        u.email as user_email,
        r.name as role_name,
        assigned_user.email as assigned_by_email
      FROM user_roles ur
      JOIN users u ON ur.user_id = u.id
      JOIN roles r ON ur.role_id = r.id
      LEFT JOIN users assigned_user ON ur.assigned_by = assigned_user.id
      WHERE ur.tenant_id = $1
    `;
    
    const params = [tenantId];
    
    if (userId) {
      query += ` AND ur.user_id = $2`;
      params.push(userId);
    }
    
    query += ` ORDER BY ur.assigned_at DESC LIMIT $${params.length + 1}`;
    params.push(limit.toString());

    const result = await this.db.query(query, params);
    return result.rows;
  }
}