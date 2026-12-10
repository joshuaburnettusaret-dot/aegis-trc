import { DatabaseService } from './DatabaseService';

export abstract class TenantAwareRepository<T> {
  protected db: DatabaseService;
  protected tableName: string;

  constructor(db: DatabaseService, tableName: string) {
    this.db = db;
    this.tableName = tableName;
  }

  // Set tenant context for all subsequent queries in this connection
  async setTenantContext(tenantId: string): Promise<void> {
    await this.db.query('SELECT set_tenant_context($1)', [tenantId]);
  }

  // Find by ID with automatic tenant isolation
  async findById(id: string, tenantId: string): Promise<T | null> {
    await this.setTenantContext(tenantId);
    
    const result = await this.db.query(
      `SELECT * FROM ${this.tableName} WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );

    return result.rows.length > 0 ? this.mapRowToEntity(result.rows[0]) : null;
  }

  // Find all with tenant isolation and pagination
  async findAll(
    tenantId: string, 
    options?: {
      limit?: number;
      offset?: number;
      orderBy?: string;
      orderDirection?: 'ASC' | 'DESC';
      filters?: Record<string, any>;
    }
  ): Promise<{ data: T[]; total: number }> {
    await this.setTenantContext(tenantId);

    const { limit = 50, offset = 0, orderBy = 'created_at', orderDirection = 'DESC', filters = {} } = options || {};

    // Build WHERE clause for additional filters
    const filterConditions: string[] = ['tenant_id = $1'];
    const filterValues: any[] = [tenantId];
    
    Object.entries(filters).forEach(([key, value], index) => {
      if (value !== undefined && value !== null) {
        filterConditions.push(`${key} = $${index + 2}`);
        filterValues.push(value);
      }
    });

    const whereClause = filterConditions.join(' AND ');
    
    // Get total count
    const countResult = await this.db.query(
      `SELECT COUNT(*) as total FROM ${this.tableName} WHERE ${whereClause}`,
      filterValues
    );

    // Get paginated data
    const dataResult = await this.db.query(
      `SELECT * FROM ${this.tableName} 
       WHERE ${whereClause} 
       ORDER BY ${orderBy} ${orderDirection} 
       LIMIT $${filterValues.length + 1} OFFSET $${filterValues.length + 2}`,
      [...filterValues, limit, offset]
    );

    return {
      data: dataResult.rows.map((row: any) => this.mapRowToEntity(row)),
      total: parseInt(countResult.rows[0].total)
    };
  }

  // Create with automatic tenant assignment
  async create(entity: Omit<T, 'id' | 'created_at' | 'updated_at'>, tenantId: string): Promise<T> {
    await this.setTenantContext(tenantId);

    const fields = Object.keys(entity);
    const values = Object.values(entity);
    
    // Add tenant_id to the entity
    fields.push('tenant_id');
    values.push(tenantId);

    const placeholders = values.map((_, index) => `$${index + 1}`).join(', ');
    const fieldNames = fields.join(', ');

    const result = await this.db.query(
      `INSERT INTO ${this.tableName} (id, ${fieldNames}, created_at, updated_at) 
       VALUES (gen_random_uuid(), ${placeholders}, NOW(), NOW()) 
       RETURNING *`,
      values
    );

    return this.mapRowToEntity(result.rows[0]);
  }

  // Update with tenant isolation
  async update(
    id: string, 
    updates: Partial<T>, 
    tenantId: string
  ): Promise<T | null> {
    await this.setTenantContext(tenantId);

    const fields = Object.keys(updates);
    const values = Object.values(updates);
    
    if (fields.length === 0) {
      return this.findById(id, tenantId);
    }

    const setClause = fields.map((field, index) => `${field} = $${index + 3}`).join(', ');

    const result = await this.db.query(
      `UPDATE ${this.tableName} 
       SET ${setClause}, updated_at = NOW() 
       WHERE id = $1 AND tenant_id = $2 
       RETURNING *`,
      [id, tenantId, ...values]
    );

    return result.rows.length > 0 ? this.mapRowToEntity(result.rows[0]) : null;
  }

  // Delete with tenant isolation
  async delete(id: string, tenantId: string): Promise<boolean> {
    await this.setTenantContext(tenantId);

    const result = await this.db.query(
      `DELETE FROM ${this.tableName} WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );

    return (result.rowCount || 0) > 0;
  }

  // Soft delete with tenant isolation
  async softDelete(id: string, tenantId: string): Promise<boolean> {
    await this.setTenantContext(tenantId);

    const result = await this.db.query(
      `UPDATE ${this.tableName} 
       SET deleted_at = NOW(), updated_at = NOW() 
       WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`,
      [id, tenantId]
    );

    return (result.rowCount || 0) > 0;
  }

  // Bulk operations with tenant isolation
  async bulkCreate(entities: Array<Omit<T, 'id' | 'created_at' | 'updated_at'>>, tenantId: string): Promise<T[]> {
    await this.setTenantContext(tenantId);

    if (entities.length === 0) return [];

    const client = await this.db.getClient();
    const results: T[] = [];

    try {
      await client.query('BEGIN');

      for (const entity of entities) {
        const fields = Object.keys(entity);
        const values = Object.values(entity);
        
        fields.push('tenant_id');
        values.push(tenantId);

        const placeholders = values.map((_, index) => `$${index + 1}`).join(', ');
        const fieldNames = fields.join(', ');

        const result = await client.query(
          `INSERT INTO ${this.tableName} (id, ${fieldNames}, created_at, updated_at) 
           VALUES (gen_random_uuid(), ${placeholders}, NOW(), NOW()) 
           RETURNING *`,
          values
        );

        results.push(this.mapRowToEntity(result.rows[0]));
      }

      await client.query('COMMIT');
      return results;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // Search with tenant isolation
  async search(
    tenantId: string,
    searchTerm: string,
    searchFields: string[],
    options?: {
      limit?: number;
      offset?: number;
      filters?: Record<string, any>;
    }
  ): Promise<{ data: T[]; total: number }> {
    await this.setTenantContext(tenantId);

    const { limit = 50, offset = 0, filters = {} } = options || {};

    // Build search conditions
    const searchConditions = searchFields.map(field => 
      `${field}::text ILIKE '%' || $2 || '%'`
    ).join(' OR ');

    // Build filter conditions
    const filterConditions: string[] = ['tenant_id = $1'];
    const filterValues: any[] = [tenantId, searchTerm];
    
    Object.entries(filters).forEach(([key, value], index) => {
      if (value !== undefined && value !== null) {
        filterConditions.push(`${key} = $${index + 3}`);
        filterValues.push(value);
      }
    });

    const whereClause = `${filterConditions.join(' AND ')} AND (${searchConditions})`;

    // Get total count
    const countResult = await this.db.query(
      `SELECT COUNT(*) as total FROM ${this.tableName} WHERE ${whereClause}`,
      filterValues
    );

    // Get search results
    const dataResult = await this.db.query(
      `SELECT * FROM ${this.tableName} 
       WHERE ${whereClause} 
       ORDER BY created_at DESC 
       LIMIT $${filterValues.length + 1} OFFSET $${filterValues.length + 2}`,
      [...filterValues, limit, offset]
    );

    return {
      data: dataResult.rows.map((row: any) => this.mapRowToEntity(row)),
      total: parseInt(countResult.rows[0].total)
    };
  }

  // Abstract method to map database row to entity
  protected abstract mapRowToEntity(row: any): T;

  // Get tenant statistics
  async getTenantStats(tenantId: string): Promise<{
    total: number;
    createdToday: number;
    createdThisWeek: number;
    createdThisMonth: number;
  }> {
    await this.setTenantContext(tenantId);

    const result = await this.db.query(`
      SELECT 
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE) as created_today,
        COUNT(*) FILTER (WHERE created_at >= DATE_TRUNC('week', CURRENT_DATE)) as created_this_week,
        COUNT(*) FILTER (WHERE created_at >= DATE_TRUNC('month', CURRENT_DATE)) as created_this_month
      FROM ${this.tableName} 
      WHERE tenant_id = $1
    `, [tenantId]);

    const row = result.rows[0];
    return {
      total: parseInt(row.total),
      createdToday: parseInt(row.created_today),
      createdThisWeek: parseInt(row.created_this_week),
      createdThisMonth: parseInt(row.created_this_month)
    };
  }
}