import { Request, Response } from 'express';
import { ServiceNowConnector } from '../services/connectors/ServiceNowConnector';
import { SplunkConnector } from '../services/connectors/SplunkConnector';
import { SecretsManager } from '../services/secrets/SecretsManager';
import { ConnectorRateLimitMiddleware } from '../middleware/connectorRateLimit';

export class ConnectorRoutes {
  private serviceNowConnector: ServiceNowConnector;
  private splunkConnector: SplunkConnector;
  private rateLimitMiddleware: ConnectorRateLimitMiddleware;

  constructor(secretsManager: SecretsManager) {
    this.serviceNowConnector = new ServiceNowConnector(secretsManager);
    this.splunkConnector = new SplunkConnector(secretsManager);
    this.rateLimitMiddleware = new ConnectorRateLimitMiddleware();
  }

  // ServiceNow OAuth endpoints
  async startServiceNowAuth(req: Request, res: Response): Promise<void> {
    try {
      const { instanceUrl } = req.body;
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';

      if (!instanceUrl) {
        res.status(400).json({ error: 'Instance URL is required' });
        return;
      }

      await this.serviceNowConnector.initialize(instanceUrl);
      const { authUrl, state, codeVerifier } = this.serviceNowConnector.startAuthFlow(userId);

      // Store code verifier in session or secure storage
      req.session = req.session || {};
      (req.session as any).codeVerifier = codeVerifier;
      (req.session as any).state = state;

      res.json({ authUrl, state });
    } catch (error) {
      console.error('ServiceNow auth start error:', error);
      res.status(500).json({ error: 'Failed to start ServiceNow authentication' });
    }
  }

  async completeServiceNowAuth(req: Request, res: Response): Promise<void> {
    try {
      const { code, state } = req.query;
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';

      if (!code || !state) {
        res.status(400).json({ error: 'Authorization code and state are required' });
        return;
      }

      const sessionState = (req.session as any)?.state;
      const codeVerifier = (req.session as any)?.codeVerifier;

      if (state !== sessionState) {
        res.status(400).json({ error: 'Invalid state parameter' });
        return;
      }

      await this.serviceNowConnector.completeAuthFlow(
        userId, 
        code as string, 
        state as string, 
        codeVerifier
      );

      // Clear session data
      delete (req.session as any).codeVerifier;
      delete (req.session as any).state;

      res.json({ success: true, message: 'ServiceNow authentication completed successfully' });
    } catch (error) {
      console.error('ServiceNow auth completion error:', error);
      res.status(500).json({ error: `Authentication failed: ${error}` });
    }
  }

  // Splunk OAuth endpoints
  async startSplunkAuth(req: Request, res: Response): Promise<void> {
    try {
      const { instanceUrl } = req.body;
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';

      if (!instanceUrl) {
        res.status(400).json({ error: 'Instance URL is required' });
        return;
      }

      await this.splunkConnector.initialize(instanceUrl);
      const { authUrl, state, codeVerifier } = this.splunkConnector.startAuthFlow(userId);

      // Store code verifier in session
      req.session = req.session || {};
      (req.session as any).splunkCodeVerifier = codeVerifier;
      (req.session as any).splunkState = state;

      res.json({ authUrl, state });
    } catch (error) {
      console.error('Splunk auth start error:', error);
      res.status(500).json({ error: 'Failed to start Splunk authentication' });
    }
  }

  async completeSplunkAuth(req: Request, res: Response): Promise<void> {
    try {
      const { code, state } = req.query;
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';

      if (!code || !state) {
        res.status(400).json({ error: 'Authorization code and state are required' });
        return;
      }

      const sessionState = (req.session as any)?.splunkState;
      const codeVerifier = (req.session as any)?.splunkCodeVerifier;

      if (state !== sessionState) {
        res.status(400).json({ error: 'Invalid state parameter' });
        return;
      }

      await this.splunkConnector.completeAuthFlow(
        userId, 
        code as string, 
        state as string, 
        codeVerifier
      );

      // Clear session data
      delete (req.session as any).splunkCodeVerifier;
      delete (req.session as any).splunkState;

      res.json({ success: true, message: 'Splunk authentication completed successfully' });
    } catch (error) {
      console.error('Splunk auth completion error:', error);
      res.status(500).json({ error: `Authentication failed: ${error}` });
    }
  }

  // ServiceNow API endpoints
  async getServiceNowIncidents(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';
      const filters = req.query as Record<string, string>;

      const incidents = await this.serviceNowConnector.getIncidents(userId, filters);
      res.json({ incidents });
    } catch (error) {
      console.error('ServiceNow get incidents error:', error);
      res.status(500).json({ error: `Failed to get incidents: ${error}` });
    }
  }

  async createServiceNowIncident(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';
      const incidentData = req.body;

      const incident = await this.serviceNowConnector.createIncident(userId, incidentData);
      res.json({ incident });
    } catch (error) {
      console.error('ServiceNow create incident error:', error);
      res.status(500).json({ error: `Failed to create incident: ${error}` });
    }
  }

  async testServiceNowConnection(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';
      const result = await this.serviceNowConnector.testConnection(userId);
      res.json(result);
    } catch (error) {
      console.error('ServiceNow connection test error:', error);
      res.status(500).json({ error: `Connection test failed: ${error}` });
    }
  }

  // Splunk API endpoints
  async executeSplunkSearch(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';
      const { query, options } = req.body;

      if (!query) {
        res.status(400).json({ error: 'Search query is required' });
        return;
      }

      const results = await this.splunkConnector.executeSearch(userId, query, options);
      res.json({ results });
    } catch (error) {
      console.error('Splunk search error:', error);
      res.status(500).json({ error: `Search failed: ${error}` });
    }
  }

  async getSplunkIndexes(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';
      const indexes = await this.splunkConnector.getIndexes(userId);
      res.json({ indexes });
    } catch (error) {
      console.error('Splunk get indexes error:', error);
      res.status(500).json({ error: `Failed to get indexes: ${error}` });
    }
  }

  async testSplunkConnection(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';
      const result = await this.splunkConnector.testConnection(userId);
      res.json(result);
    } catch (error) {
      console.error('Splunk connection test error:', error);
      res.status(500).json({ error: `Connection test failed: ${error}` });
    }
  }

  // Connection status endpoints with rate limit metrics
  async getConnectionStatus(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';
      const tenantId = req.headers['x-tenant-id'] as string || req.user?.tenant_id || 'default';
      
      const serviceNowStatus = this.serviceNowConnector.getConnectionStatus(userId);
      const splunkStatus = this.splunkConnector.getConnectionStatus(userId);

      // Get rate limit metrics
      const serviceNowMetrics = this.rateLimitMiddleware.getConnectorMetrics(tenantId, 'servicenow');
      const splunkMetrics = this.rateLimitMiddleware.getConnectorMetrics(tenantId, 'splunk');
      const serviceNowRateLimit = this.rateLimitMiddleware.getRateLimitStatus(tenantId, 'servicenow');
      const splunkRateLimit = this.rateLimitMiddleware.getRateLimitStatus(tenantId, 'splunk');

      res.json({
        servicenow: {
          ...serviceNowStatus,
          metrics: serviceNowMetrics,
          rateLimit: serviceNowRateLimit
        },
        splunk: {
          ...splunkStatus,
          metrics: splunkMetrics,
          rateLimit: splunkRateLimit
        }
      });
    } catch (error) {
      console.error('Get connection status error:', error);
      res.status(500).json({ error: `Failed to get connection status: ${error}` });
    }
  }

  // New endpoint for detailed connector metrics
  async getConnectorMetrics(req: Request, res: Response): Promise<void> {
    try {
      const tenantId = req.headers['x-tenant-id'] as string || req.user?.tenant_id || 'default';
      const { connectorType } = req.params;

      if (connectorType) {
        const metrics = this.rateLimitMiddleware.getConnectorMetrics(tenantId, connectorType);
        const rateLimit = this.rateLimitMiddleware.getRateLimitStatus(tenantId, connectorType);
        
        res.json({
          connectorType,
          metrics,
          rateLimit
        });
      } else {
        const allMetrics = this.rateLimitMiddleware.getAllTenantMetrics(tenantId);
        const result: any = {};
        
        for (const [connector, metrics] of Object.entries(allMetrics)) {
          result[connector] = {
            metrics,
            rateLimit: this.rateLimitMiddleware.getRateLimitStatus(tenantId, connector)
          };
        }
        
        res.json(result);
      }
    } catch (error) {
      console.error('Get connector metrics error:', error);
      res.status(500).json({ error: `Failed to get connector metrics: ${error}` });
    }
  }

  // Disconnect endpoints
  async disconnectServiceNow(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';
      await this.serviceNowConnector.disconnect(userId);
      res.json({ success: true, message: 'ServiceNow disconnected successfully' });
    } catch (error) {
      console.error('ServiceNow disconnect error:', error);
      res.status(500).json({ error: `Failed to disconnect ServiceNow: ${error}` });
    }
  }

  async disconnectSplunk(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user?.id || req.headers['x-user-id'] as string || 'anonymous';
      await this.splunkConnector.disconnect(userId);
      res.json({ success: true, message: 'Splunk disconnected successfully' });
    } catch (error) {
      console.error('Splunk disconnect error:', error);
      res.status(500).json({ error: `Failed to disconnect Splunk: ${error}` });
    }
  }

  // Get rate limit middleware for external use
  getRateLimitMiddleware() {
    return this.rateLimitMiddleware.middleware();
  }
}

// Express route setup helper with rate limiting
export function setupConnectorRoutes(app: any, secretsManager: SecretsManager): void {
  const connectorRoutes = new ConnectorRoutes(secretsManager);
  const rateLimitMiddleware = connectorRoutes.getRateLimitMiddleware();

  // Apply rate limiting to all connector routes
  app.use('/api/connectors', rateLimitMiddleware);

  // ServiceNow routes
  app.post('/api/connectors/servicenow/auth/start', (req: Request, res: Response) => 
    connectorRoutes.startServiceNowAuth(req, res));
  app.get('/api/connectors/servicenow/auth/callback', (req: Request, res: Response) => 
    connectorRoutes.completeServiceNowAuth(req, res));
  app.get('/api/connectors/servicenow/incidents', (req: Request, res: Response) => 
    connectorRoutes.getServiceNowIncidents(req, res));
  app.post('/api/connectors/servicenow/incidents', (req: Request, res: Response) => 
    connectorRoutes.createServiceNowIncident(req, res));
  app.get('/api/connectors/servicenow/test', (req: Request, res: Response) => 
    connectorRoutes.testServiceNowConnection(req, res));
  app.delete('/api/connectors/servicenow/disconnect', (req: Request, res: Response) => 
    connectorRoutes.disconnectServiceNow(req, res));

  // Splunk routes
  app.post('/api/connectors/splunk/auth/start', (req: Request, res: Response) => 
    connectorRoutes.startSplunkAuth(req, res));
  app.get('/api/connectors/splunk/auth/callback', (req: Request, res: Response) => 
    connectorRoutes.completeSplunkAuth(req, res));
  app.post('/api/connectors/splunk/search', (req: Request, res: Response) => 
    connectorRoutes.executeSplunkSearch(req, res));
  app.get('/api/connectors/splunk/indexes', (req: Request, res: Response) => 
    connectorRoutes.getSplunkIndexes(req, res));
  app.get('/api/connectors/splunk/test', (req: Request, res: Response) => 
    connectorRoutes.testSplunkConnection(req, res));
  app.delete('/api/connectors/splunk/disconnect', (req: Request, res: Response) => 
    connectorRoutes.disconnectSplunk(req, res));

  // General routes
  app.get('/api/connectors/status', (req: Request, res: Response) => 
    connectorRoutes.getConnectionStatus(req, res));
  
  // New metrics endpoints
  app.get('/api/connectors/metrics', (req: Request, res: Response) => 
    connectorRoutes.getConnectorMetrics(req, res));
  app.get('/api/connectors/metrics/:connectorType', (req: Request, res: Response) => 
    connectorRoutes.getConnectorMetrics(req, res));
}