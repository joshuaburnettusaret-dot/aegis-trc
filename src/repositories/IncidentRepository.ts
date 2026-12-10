import { TenantAwareRepository } from '../services/database/TenantAwareRepository';
import { DatabaseService } from '../services/database/DatabaseService';

export interface Incident {
  id: string;
  title: string;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  assigned_to?: string;
  reporter_id: string;
  tenant_id: string;
  created_at: Date;
  updated_at: Date;
  resolved_at?: Date;
  tags?: string[];
  metadata?: Record<string, any>;
}

export class IncidentRepository extends TenantAwareRepository<Incident> {
  constructor(db: DatabaseService) {
    super(db, 'incidents');
  }

  protected mapRowToEntity(row: any): Incident {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      severity: row.severity,
      status: row.status,
      assigned_to: row.assigned_to,
      reporter_id: row.reporter_id,
      tenant_id: row.tenant_id,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
      resolved_at: row.resolved_at ? new Date(row.resolved_at) : undefined,
      tags: row.tags || [],
      metadata: row.metadata || {}
    };
  }

  // Get incidents by status with tenant isolation
  async findByStatus(
    tenantId: string, 
    status: Incident['status'],
    options?: { limit?: number; offset?: number }
  ): Promise<{ data: Incident[]; total: number }> {
    return this.findAll(tenantId, {
      ...options,
      filters: { status }
    });
  }

  // Get incidents by severity with tenant isolation
  async findBySeverity(
    tenantId: string, 
    severity: Incident['severity'],
    options?: { limit?: number; offset?: number }
  ): Promise<{ data: Incident[]; total: number }> {
    return this.findAll(tenantId, {
      ...options,
      filters: { severity }
    });
  }

  // Get incidents assigned to a user with tenant isolation
  async findByAssignee(
    tenantId: string, 
    assigneeId: string,
    options?: { limit?: number; offset?: number }
  ): Promise<{ data: Incident[]; total: number }> {
    return this.findAll(tenantId, {
      ...options,
      filters: { assigned_to: assigneeId }
    });
  }

  // Get incidents reported by a user with tenant isolation
  async findByReporter(
    tenantId: string, 
    reporterId: string,
    options?: { limit?: number; offset?: number }
  ): Promise<{ data: Incident[]; total: number }> {
    return this.findAll(tenantId, {
      ...options,
      filters: { reporter_id: reporterId }
    });
  }

  // Update incident status with tenant isolation
  async updateStatus(
    id: string, 
    tenantId: string, 
    status: Incident['status'],
    updatedBy: string
  ): Promise<Incident | null> {
    // Use updatedBy parameter to track who made the update
    console.log(`Incident ${id} status updated to ${status} by ${updatedBy}`);
    
    const updates: Partial<Incident> = { status };
    
    if (status === 'resolved' || status === 'closed') {
      (updates as any).resolved_at = new Date();
    }

    return this.update(id, updates, tenantId);
  }

  // Assign incident to user with tenant isolation
  async assignToUser(
    id: string, 
    tenantId: string, 
    assigneeId: string
  ): Promise<Incident | null> {
    return this.update(id, { assigned_to: assigneeId }, tenantId);
  }

  // Get incident statistics by tenant
  async getIncidentStatsByTenant(tenantId: string): Promise<{
    total: number;
    byStatus: Record<string, number>;
    bySeverity: Record<string, number>;
    avgResolutionTime: number;
    openIncidents: number;
  }> {
    await this.setTenantContext(tenantId);

    const result = await this.db.query(`
      SELECT 
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE status = 'open') as open_incidents,
        COUNT(*) FILTER (WHERE status = 'in_progress') as in_progress,
        COUNT(*) FILTER (WHERE status = 'resolved') as resolved,
        COUNT(*) FILTER (WHERE status = 'closed') as closed,
        COUNT(*) FILTER (WHERE severity = 'low') as low_severity,
        COUNT(*) FILTER (WHERE severity = 'medium') as medium_severity,
        COUNT(*) FILTER (WHERE severity = 'high') as high_severity,
        COUNT(*) FILTER (WHERE severity = 'critical') as critical_severity,
        AVG(
          CASE 
            WHEN resolved_at IS NOT NULL 
            THEN EXTRACT(EPOCH FROM (resolved_at - created_at)) / 3600 
            ELSE NULL 
          END
        ) as avg_resolution_hours
      FROM incidents 
      WHERE tenant_id = $1
    `, [tenantId]);

    const row = result.rows[0];
    
    return {
      total: parseInt(row.total),
      byStatus: {
        open: parseInt(row.open_incidents),
        in_progress: parseInt(row.in_progress),
        resolved: parseInt(row.resolved),
        closed: parseInt(row.closed)
      },
      bySeverity: {
        low: parseInt(row.low_severity),
        medium: parseInt(row.medium_severity),
        high: parseInt(row.high_severity),
        critical: parseInt(row.critical_severity)
      },
      avgResolutionTime: parseFloat(row.avg_resolution_hours) || 0,
      openIncidents: parseInt(row.open_incidents)
    };
  }

  // Get recent incidents with tenant isolation
  async getRecentIncidents(
    tenantId: string, 
    days: number = 7,
    limit: number = 10
  ): Promise<Incident[]> {
    await this.setTenantContext(tenantId);

    const result = await this.db.query(`
      SELECT * FROM incidents 
      WHERE tenant_id = $1 
        AND created_at >= NOW() - INTERVAL '${days} days'
      ORDER BY created_at DESC 
      LIMIT $2
    `, [tenantId, limit]);

    return result.rows.map((row: any) => this.mapRowToEntity(row));
  }

  // Search incidents with full-text search and tenant isolation
  async searchIncidents(
    tenantId: string,
    searchTerm: string,
    options?: {
      limit?: number;
      offset?: number;
      status?: Incident['status'];
      severity?: Incident['severity'];
    }
  ): Promise<{ data: Incident[]; total: number }> {
    const filters: Record<string, any> = {};
    
    if (options?.status) filters.status = options.status;
    if (options?.severity) filters.severity = options.severity;

    return this.search(
      tenantId,
      searchTerm,
      ['title', 'description'],
      {
        limit: options?.limit,
        offset: options?.offset,
        filters
      }
    );
  }
}