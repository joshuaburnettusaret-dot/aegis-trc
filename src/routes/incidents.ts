import { Request, Response, NextFunction } from 'express';
import { IncidentRepository } from '../repositories/IncidentRepository';
import { TenantIsolationMiddleware } from '../middleware/tenantIsolation';
import { DatabaseService } from '../services/database/DatabaseService';

export class IncidentRoutes {
  private incidentRepo: IncidentRepository;
  private db: DatabaseService;

  constructor(db: DatabaseService) {
    this.incidentRepo = new IncidentRepository(db);
    this.db = db;
  }

  // Get all incidents with tenant isolation and pagination
  async getIncidents(req: Request, res: Response): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context required' });
        return;
      }

      const { 
        page = 1, 
        limit = 20, 
        status, 
        severity, 
        assigned_to,
        search 
      } = req.query;

      const offset = (parseInt(page as string) - 1) * parseInt(limit as string);
      
      let result;
      
      if (search) {
        result = await this.incidentRepo.searchIncidents(
          req.tenant.tenantId,
          search as string,
          {
            limit: parseInt(limit as string),
            offset,
            status: status as any,
            severity: severity as any
          }
        );
      } else {
        const filters: Record<string, any> = {};
        if (status) filters.status = status;
        if (severity) filters.severity = severity;
        if (assigned_to) filters.assigned_to = assigned_to;

        result = await this.incidentRepo.findAll(req.tenant.tenantId, {
          limit: parseInt(limit as string),
          offset,
          filters
        });
      }

      res.json({
        data: result.data,
        pagination: {
          page: parseInt(page as string),
          limit: parseInt(limit as string),
          total: result.total,
          pages: Math.ceil(result.total / parseInt(limit as string))
        }
      });
    } catch (error) {
      console.error('Get incidents error:', error);
      res.status(500).json({ error: 'Failed to retrieve incidents' });
    }
  }

  // Get incident by ID with tenant isolation
  async getIncidentById(req: Request, res: Response): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context required' });
        return;
      }

      const { id } = req.params;
      const incident = await this.incidentRepo.findById(id, req.tenant.tenantId);

      if (!incident) {
        res.status(404).json({ error: 'Incident not found' });
        return;
      }

      res.json(incident);
    } catch (error) {
      console.error('Get incident by ID error:', error);
      res.status(500).json({ error: 'Failed to retrieve incident' });
    }
  }

  // Create incident with tenant isolation
  async createIncident(req: Request, res: Response): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context required' });
        return;
      }

      const {
        title,
        description,
        severity = 'medium',
        assigned_to,
        tags,
        metadata
      } = req.body;

      if (!title || !description) {
        res.status(400).json({ error: 'Title and description are required' });
        return;
      }

      const incidentData = {
        title,
        description,
        severity,
        status: 'open' as const,
        assigned_to,
        reporter_id: req.tenant.userId,
        tenant_id: req.tenant.tenantId,
        tags: tags || [],
        metadata: metadata || {}
      };

      const incident = await this.incidentRepo.create(incidentData, req.tenant.tenantId);

      res.status(201).json(incident);
    } catch (error) {
      console.error('Create incident error:', error);
      res.status(500).json({ error: 'Failed to create incident' });
    }
  }

  // Update incident with tenant isolation
  async updateIncident(req: Request, res: Response): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context required' });
        return;
      }

      const { id } = req.params;
      const updates = req.body;

      // Remove fields that shouldn't be updated directly
      delete updates.id;
      delete updates.tenant_id;
      delete updates.created_at;
      delete updates.reporter_id;

      const incident = await this.incidentRepo.update(id, updates, req.tenant.tenantId);

      if (!incident) {
        res.status(404).json({ error: 'Incident not found' });
        return;
      }

      res.json(incident);
    } catch (error) {
      console.error('Update incident error:', error);
      res.status(500).json({ error: 'Failed to update incident' });
    }
  }

  // Delete incident with tenant isolation
  async deleteIncident(req: Request, res: Response): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context required' });
        return;
      }

      const { id } = req.params;
      const deleted = await this.incidentRepo.delete(id, req.tenant.tenantId);

      if (!deleted) {
        res.status(404).json({ error: 'Incident not found' });
        return;
      }

      res.status(204).send();
    } catch (error) {
      console.error('Delete incident error:', error);
      res.status(500).json({ error: 'Failed to delete incident' });
    }
  }

  // Assign incident with tenant isolation
  async assignIncident(req: Request, res: Response): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context required' });
        return;
      }

      const { id } = req.params;
      const { assigned_to } = req.body;

      if (!assigned_to) {
        res.status(400).json({ error: 'assigned_to is required' });
        return;
      }

      // Verify assignee exists in the same tenant
      const assigneeExists = await this.db.query(
        'SELECT 1 FROM users WHERE id = $1 AND tenant_id = $2',
        [assigned_to, req.tenant.tenantId]
      );

      if (assigneeExists.rows.length === 0) {
        res.status(400).json({ error: 'Assignee not found in tenant' });
        return;
      }

      const incident = await this.incidentRepo.assignToUser(id, req.tenant.tenantId, assigned_to);

      if (!incident) {
        res.status(404).json({ error: 'Incident not found' });
        return;
      }

      res.json(incident);
    } catch (error) {
      console.error('Assign incident error:', error);
      res.status(500).json({ error: 'Failed to assign incident' });
    }
  }

  // Update incident status with tenant isolation
  async updateIncidentStatus(req: Request, res: Response): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context required' });
        return;
      }

      const { id } = req.params;
      const { status } = req.body;

      if (!status || !['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
        res.status(400).json({ error: 'Valid status is required' });
        return;
      }

      const incident = await this.incidentRepo.updateStatus(
        id, 
        req.tenant.tenantId, 
        status,
        req.tenant.userId
      );

      if (!incident) {
        res.status(404).json({ error: 'Incident not found' });
        return;
      }

      res.json(incident);
    } catch (error) {
      console.error('Update incident status error:', error);
      res.status(500).json({ error: 'Failed to update incident status' });
    }
  }

  // Get incident statistics with tenant isolation
  async getIncidentStats(req: Request, res: Response): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context required' });
        return;
      }

      const stats = await this.incidentRepo.getIncidentStatsByTenant(req.tenant.tenantId);
      res.json(stats);
    } catch (error) {
      console.error('Get incident stats error:', error);
      res.status(500).json({ error: 'Failed to retrieve incident statistics' });
    }
  }

  // Get recent incidents with tenant isolation
  async getRecentIncidents(req: Request, res: Response): Promise<void> {
    try {
      if (!req.tenant) {
        res.status(401).json({ error: 'Tenant context required' });
        return;
      }

      const { days = 7, limit = 10 } = req.query;
      
      const incidents = await this.incidentRepo.getRecentIncidents(
        req.tenant.tenantId,
        parseInt(days as string),
        parseInt(limit as string)
      );

      res.json(incidents);
    } catch (error) {
      console.error('Get recent incidents error:', error);
      res.status(500).json({ error: 'Failed to retrieve recent incidents' });
    }
  }
}

// Express route setup with RBAC middleware
export function setupIncidentRoutes(app: any, db: DatabaseService): void {
  const incidentRoutes = new IncidentRoutes(db);
  const tenantMiddleware = new TenantIsolationMiddleware(db);

  // Apply tenant isolation middleware to all incident routes
  const tenantIsolation = (req: Request, res: Response, next: NextFunction) => 
    tenantMiddleware.extractTenantContext(req, res, next);
  
  const validateTenantResource = (req: Request, res: Response, next: NextFunction) =>
    tenantMiddleware.validateTenantResource(req, res, next);

  // Incident CRUD routes with RBAC
  app.get('/api/incidents', 
    tenantIsolation,
    tenantMiddleware.requirePermission('incidents.read'),
    (req: Request, res: Response) => incidentRoutes.getIncidents(req, res)
  );

  app.get('/api/incidents/stats',
    tenantIsolation,
    tenantMiddleware.requirePermission('incidents.read'),
    (req: Request, res: Response) => incidentRoutes.getIncidentStats(req, res)
  );

  app.get('/api/incidents/recent',
    tenantIsolation,
    tenantMiddleware.requirePermission('incidents.read'),
    (req: Request, res: Response) => incidentRoutes.getRecentIncidents(req, res)
  );

  app.get('/api/incidents/:id',
    tenantIsolation,
    validateTenantResource,
    tenantMiddleware.requirePermission('incidents.read'),
    (req: Request, res: Response) => incidentRoutes.getIncidentById(req, res)
  );

  app.post('/api/incidents',
    tenantIsolation,
    tenantMiddleware.requirePermission('incidents.create'),
    (req: Request, res: Response) => incidentRoutes.createIncident(req, res)
  );

  app.put('/api/incidents/:id',
    tenantIsolation,
    validateTenantResource,
    tenantMiddleware.requirePermission('incidents.update'),
    (req: Request, res: Response) => incidentRoutes.updateIncident(req, res)
  );

  app.delete('/api/incidents/:id',
    tenantIsolation,
    validateTenantResource,
    tenantMiddleware.requirePermission('incidents.delete'),
    (req: Request, res: Response) => incidentRoutes.deleteIncident(req, res)
  );

  app.patch('/api/incidents/:id/assign',
    tenantIsolation,
    validateTenantResource,
    tenantMiddleware.requirePermission('incidents.update'),
    (req: Request, res: Response) => incidentRoutes.assignIncident(req, res)
  );

  app.patch('/api/incidents/:id/status',
    tenantIsolation,
    validateTenantResource,
    tenantMiddleware.requirePermission('incidents.update'),
    (req: Request, res: Response) => incidentRoutes.updateIncidentStatus(req, res)
  );
}