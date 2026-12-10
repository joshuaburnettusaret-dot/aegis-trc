import { Request, Response, Application } from 'express';
import { loadavg, hostname, networkInterfaces } from 'os';
import { HealthService } from '../services/health/HealthService';
import { StripeService } from '../services/billing/StripeService';
import { DatabaseService } from '../services/database/DatabaseService';
import { SecretsManager } from '../services/secrets/SecretsManager';

export class HealthRoutes {
  private healthService: HealthService;

  constructor(
    healthService: HealthService,
    stripeService?: StripeService,
    databaseService?: DatabaseService,
    secretsManager?: SecretsManager
  ) {
    this.healthService = healthService;

    // Register built-in health checks
    if (databaseService) {
      this.healthService.registerHealthCheck(
        'database',
        this.healthService.createDatabaseHealthCheck(databaseService)
      );
      this.healthService.registerReadinessCheck(
        'database',
        this.healthService.createDatabaseReadinessCheck(databaseService)
      );
    }

    if (stripeService) {
      this.healthService.registerHealthCheck(
        'stripe',
        this.healthService.createStripeHealthCheck(stripeService)
      );
      this.healthService.registerReadinessCheck(
        'stripe',
        this.healthService.createStripeReadinessCheck(stripeService)
      );
    }

    if (secretsManager) {
      this.healthService.registerHealthCheck(
        'secrets_manager',
        this.healthService.createSecretsManagerHealthCheck(secretsManager)
      );
    }

    // Register system health checks
    this.healthService.registerHealthCheck(
      'memory',
      this.healthService.createMemoryHealthCheck(512) // 512MB threshold
    );
  }

  // Health endpoint - returns 200 if healthy, 503 if unhealthy, 200 with degraded status if degraded
  async health(_req: Request, res: Response): Promise<void> {
    try {
      const health = await this.healthService.getHealth();
      
      let statusCode = 200;
      if (health.status === 'unhealthy') {
        statusCode = 503;
      }

      res.status(statusCode).json(health);
    } catch (error) {
      console.error('Health check failed:', error);
      res.status(503).json({
        status: 'unhealthy',
        timestamp: new Date(),
        uptime: 0,
        version: 'unknown',
        environment: process.env.NODE_ENV || 'unknown',
        checks: [],
        error: 'Health check system failure'
      });
    }
  }

  // Readiness endpoint - returns 200 if ready, 503 if not ready
  async ready(_req: Request, res: Response): Promise<void> {
    try {
      const readiness = await this.healthService.getReadiness();
      
      const statusCode = readiness.ready ? 200 : 503;
      res.status(statusCode).json(readiness);
    } catch (error) {
      console.error('Readiness check failed:', error);
      res.status(503).json({
        ready: false,
        timestamp: new Date(),
        checks: [],
        error: 'Readiness check system failure'
      });
    }
  }

  // Liveness endpoint - simple check that the service is running
  async live(_req: Request, res: Response): Promise<void> {
    res.status(200).json({
      status: 'alive',
      timestamp: new Date(),
      uptime: process.uptime(),
      pid: process.pid,
      memory: process.memoryUsage(),
      version: process.env.npm_package_version || '1.0.0'
    });
  }

  // Detailed system info endpoint (for debugging)
  async info(_req: Request, res: Response): Promise<void> {
    const info = {
      service: 'aegis-trc-dashboard',
      version: process.env.npm_package_version || '1.0.0',
      environment: process.env.NODE_ENV || 'development',
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      uptime: process.uptime(),
      timestamp: new Date(),
      pid: process.pid,
      memory: process.memoryUsage(),
      cpuUsage: process.cpuUsage(),
      loadAverage: process.platform !== 'win32' ? loadavg() : null,
      hostname: hostname(),
      networkInterfaces: networkInterfaces()
    };

    res.json(info);
  }
}

// Express route setup helper
export function setupHealthRoutes(
  app: Application,
  healthService: HealthService,
  stripeService?: StripeService,
  databaseService?: DatabaseService,
  secretsManager?: SecretsManager
): void {
  const healthRoutes = new HealthRoutes(healthService, stripeService, databaseService, secretsManager);

  // Kubernetes-style health endpoints
  app.get('/health', (req: Request, res: Response) => healthRoutes.health(req, res));
  app.get('/ready', (req: Request, res: Response) => healthRoutes.ready(req, res));
  app.get('/live', (req: Request, res: Response) => healthRoutes.live(req, res));
  
  // Additional endpoints
  app.get('/health/info', (req: Request, res: Response) => healthRoutes.info(req, res));
  
  // Legacy endpoints for compatibility
  app.get('/healthz', (req: Request, res: Response) => healthRoutes.health(req, res));
  app.get('/readiness', (req: Request, res: Response) => healthRoutes.ready(req, res));
  app.get('/liveness', (req: Request, res: Response) => healthRoutes.live(req, res));
}