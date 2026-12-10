export interface HealthCheck {
  name: string;
  status: 'healthy' | 'unhealthy' | 'degraded';
  message?: string;
  details?: Record<string, any>;
  lastChecked: Date;
  responseTime?: number;
}

export interface ReadinessCheck {
  name: string;
  ready: boolean;
  message?: string;
  details?: Record<string, any>;
  lastChecked: Date;
}

export interface HealthStatus {
  status: 'healthy' | 'unhealthy' | 'degraded';
  timestamp: Date;
  uptime: number;
  version: string;
  environment: string;
  checks: HealthCheck[];
}

export interface ReadinessStatus {
  ready: boolean;
  timestamp: Date;
  checks: ReadinessCheck[];
}

export class HealthService {
  private healthChecks = new Map<string, () => Promise<HealthCheck>>();
  private readinessChecks = new Map<string, () => Promise<ReadinessCheck>>();
  private startTime = Date.now();
  private version: string;
  private environment: string;

  constructor(version: string = '1.0.0', environment: string = 'development') {
    this.version = version;
    this.environment = environment;
  }

  // Register health checks
  registerHealthCheck(name: string, check: () => Promise<HealthCheck>): void {
    this.healthChecks.set(name, check);
  }

  registerReadinessCheck(name: string, check: () => Promise<ReadinessCheck>): void {
    this.readinessChecks.set(name, check);
  }

  // Health endpoint - checks if service is functioning
  async getHealth(): Promise<HealthStatus> {
    const checks: HealthCheck[] = [];
    let overallStatus: 'healthy' | 'unhealthy' | 'degraded' = 'healthy';

    // Run all health checks
    for (const [name, checkFn] of this.healthChecks) {
      try {
        const startTime = Date.now();
        const check = await Promise.race([
          checkFn(),
          this.timeoutPromise<HealthCheck>(5000, {
            name,
            status: 'unhealthy',
            message: 'Health check timed out',
            lastChecked: new Date()
          })
        ]);
        
        check.responseTime = Date.now() - startTime;
        checks.push(check);

        // Update overall status
        if (check.status === 'unhealthy') {
          overallStatus = 'unhealthy';
        } else if (check.status === 'degraded' && overallStatus === 'healthy') {
          overallStatus = 'degraded';
        }
      } catch (error) {
        checks.push({
          name,
          status: 'unhealthy',
          message: `Health check failed: ${error}`,
          lastChecked: new Date()
        });
        overallStatus = 'unhealthy';
      }
    }

    return {
      status: overallStatus,
      timestamp: new Date(),
      uptime: Date.now() - this.startTime,
      version: this.version,
      environment: this.environment,
      checks
    };
  }

  // Readiness endpoint - checks if service is ready to serve traffic
  async getReadiness(): Promise<ReadinessStatus> {
    const checks: ReadinessCheck[] = [];
    let overallReady = true;

    // Run all readiness checks
    for (const [name, checkFn] of this.readinessChecks) {
      try {
        const check = await Promise.race([
          checkFn(),
          this.timeoutPromise<ReadinessCheck>(3000, {
            name,
            ready: false,
            message: 'Readiness check timed out',
            lastChecked: new Date()
          })
        ]);

        checks.push(check);

        if (!check.ready) {
          overallReady = false;
        }
      } catch (error) {
        checks.push({
          name,
          ready: false,
          message: `Readiness check failed: ${error}`,
          lastChecked: new Date()
        });
        overallReady = false;
      }
    }

    return {
      ready: overallReady,
      timestamp: new Date(),
      checks
    };
  }

  // Built-in health checks
  createDatabaseHealthCheck(db: any): () => Promise<HealthCheck> {
    return async (): Promise<HealthCheck> => {
      try {
        const startTime = Date.now();
        const isHealthy = await db.healthCheck();
        const responseTime = Date.now() - startTime;

        return {
          name: 'database',
          status: isHealthy ? 'healthy' : 'unhealthy',
          message: isHealthy ? 'Database connection OK' : 'Database connection failed',
          details: { responseTime },
          lastChecked: new Date(),
          responseTime
        };
      } catch (error) {
        return {
          name: 'database',
          status: 'unhealthy',
          message: `Database health check failed: ${error}`,
          lastChecked: new Date()
        };
      }
    };
  }

  createStripeHealthCheck(stripe: any): () => Promise<HealthCheck> {
    return async (): Promise<HealthCheck> => {
      try {
        const startTime = Date.now();
        const isHealthy = await stripe.isHealthy();
        const responseTime = Date.now() - startTime;

        if (!stripe.isAvailable()) {
          return {
            name: 'stripe',
            status: 'degraded',
            message: `Stripe service unavailable: ${stripe.getUnavailableReason()}`,
            details: { 
              available: false, 
              reason: stripe.getUnavailableReason(),
              environment: stripe.config?.environment 
            },
            lastChecked: new Date(),
            responseTime
          };
        }

        return {
          name: 'stripe',
          status: isHealthy ? 'healthy' : 'unhealthy',
          message: isHealthy ? 'Stripe API connection OK' : 'Stripe API connection failed',
          details: { 
            available: stripe.isAvailable(), 
            environment: stripe.config?.environment,
            responseTime 
          },
          lastChecked: new Date(),
          responseTime
        };
      } catch (error) {
        return {
          name: 'stripe',
          status: 'unhealthy',
          message: `Stripe health check failed: ${error}`,
          lastChecked: new Date()
        };
      }
    };
  }

  createSecretsManagerHealthCheck(secretsManager: any): () => Promise<HealthCheck> {
    return async (): Promise<HealthCheck> => {
      try {
        const startTime = Date.now();
        // Try to fetch a test secret or validate connection
        await secretsManager.getSecret('_health_check_test');
        const responseTime = Date.now() - startTime;

        return {
          name: 'secrets_manager',
          status: 'healthy',
          message: 'Secrets manager connection OK',
          details: { 
            provider: secretsManager.config?.provider,
            responseTime 
          },
          lastChecked: new Date(),
          responseTime
        };
      } catch (error) {
        // This is expected for the test secret, so we consider it healthy if we get a proper error response
        const errorMessage = (error as Error).toString();
        if (errorMessage.includes('not found') || errorMessage.includes('404')) {
          return {
            name: 'secrets_manager',
            status: 'healthy',
            message: 'Secrets manager connection OK',
            details: { provider: secretsManager.config?.provider },
            lastChecked: new Date()
          };
        }

        return {
          name: 'secrets_manager',
          status: 'unhealthy',
          message: `Secrets manager health check failed: ${error}`,
          lastChecked: new Date()
        };
      }
    };
  }

  createMemoryHealthCheck(thresholdMB: number = 512): () => Promise<HealthCheck> {
    return async (): Promise<HealthCheck> => {
      const usage = process.memoryUsage();
      const usedMB = Math.round(usage.heapUsed / 1024 / 1024);
      const totalMB = Math.round(usage.heapTotal / 1024 / 1024);

      let status: 'healthy' | 'unhealthy' | 'degraded' = 'healthy';
      let message = `Memory usage: ${usedMB}MB / ${totalMB}MB`;

      if (usedMB > thresholdMB * 1.5) {
        status = 'unhealthy';
        message += ' (Critical)';
      } else if (usedMB > thresholdMB) {
        status = 'degraded';
        message += ' (Warning)';
      }

      return {
        name: 'memory',
        status,
        message,
        details: {
          heapUsed: usedMB,
          heapTotal: totalMB,
          external: Math.round(usage.external / 1024 / 1024),
          threshold: thresholdMB
        },
        lastChecked: new Date()
      };
    };
  }

  // Built-in readiness checks
  createStripeReadinessCheck(stripe: any): () => Promise<ReadinessCheck> {
    return async (): Promise<ReadinessCheck> => {
      const readiness = await stripe.getReadinessStatus();
      
      return {
        name: 'stripe',
        ready: readiness.ready,
        message: readiness.error || 'Stripe service ready',
        details: {
          environment: readiness.environment,
          error: readiness.error
        },
        lastChecked: new Date()
      };
    };
  }

  createDatabaseReadinessCheck(db: any): () => Promise<ReadinessCheck> {
    return async (): Promise<ReadinessCheck> => {
      try {
        const isHealthy = await db.healthCheck();
        return {
          name: 'database',
          ready: isHealthy,
          message: isHealthy ? 'Database ready' : 'Database not ready',
          lastChecked: new Date()
        };
      } catch (error) {
        return {
          name: 'database',
          ready: false,
          message: `Database readiness check failed: ${error}`,
          lastChecked: new Date()
        };
      }
    };
  }

  private timeoutPromise<T>(ms: number, fallback: T): Promise<T> {
    return new Promise((resolve) => {
      setTimeout(() => resolve(fallback), ms);
    });
  }
}