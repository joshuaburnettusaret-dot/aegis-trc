import { Request, Response } from 'express';
import { ConnectorRateLimitMiddleware } from '../middleware/connectorRateLimit';

export class ConnectorRateLimitRoutes {
  private rateLimitMiddleware: ConnectorRateLimitMiddleware;

  constructor() {
    this.rateLimitMiddleware = new ConnectorRateLimitMiddleware();
  }

  async getConnectorMetrics(req: Request, res: Response): Promise<void> {
    try {
      const { tenantId, connectorType } = req.params;
      
      if (!tenantId || !connectorType) {
        res.status(400).json({ error: 'Tenant ID and connector type are required' });
        return;
      }

      const metrics = this.rateLimitMiddleware.getConnectorMetrics(tenantId, connectorType);
      const rateLimitStatus = this.rateLimitMiddleware.getRateLimitStatus(tenantId, connectorType);

      res.json({
        tenantId,
        connectorType,
        metrics,
        rateLimitStatus
      });
    } catch (error) {
      console.error('Error getting connector metrics:', error);
      res.status(500).json({ error: 'Failed to get connector metrics' });
    }
  }

  async getAllTenantMetrics(req: Request, res: Response): Promise<void> {
    try {
      const { tenantId } = req.params;
      
      if (!tenantId) {
        res.status(400).json({ error: 'Tenant ID is required' });
        return;
      }

      const allMetrics = this.rateLimitMiddleware.getAllTenantMetrics(tenantId);
      
      res.json({
        tenantId,
        metrics: allMetrics
      });
    } catch (error) {
      console.error('Error getting all tenant metrics:', error);
      res.status(500).json({ error: 'Failed to get tenant metrics' });
    }
  }

  getRateLimitMiddleware() {
    return this.rateLimitMiddleware.middleware();
  }
}

export function setupConnectorRateLimitRoutes(app: any): void {
  const rateLimitRoutes = new ConnectorRateLimitRoutes();

  // Apply rate limiting middleware to connector routes
  app.use('/api/connectors', rateLimitRoutes.getRateLimitMiddleware());

  // Metrics endpoints
  app.get('/api/rate-limits/metrics/:tenantId/:connectorType', (req: Request, res: Response) =>
    rateLimitRoutes.getConnectorMetrics(req, res));
  
  app.get('/api/rate-limits/metrics/:tenantId', (req: Request, res: Response) =>
    rateLimitRoutes.getAllTenantMetrics(req, res));
}