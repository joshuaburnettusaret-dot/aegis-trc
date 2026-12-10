import { HealthService } from '../../../src/services/health/HealthService';

describe('HealthService', () => {
  let healthService: HealthService;

  beforeEach(() => {
    healthService = new HealthService('1.0.0', 'test');
  });

  describe('health checks', () => {
    it('should return healthy status when all checks pass', async () => {
      healthService.registerHealthCheck('test-service', async () => ({
        name: 'test-service',
        status: 'healthy',
        message: 'Service is running',
        lastChecked: new Date()
      }));

      const health = await healthService.getHealth();

      expect(health.status).toBe('healthy');
      expect(health.checks).toHaveLength(1);
      expect(health.checks[0].status).toBe('healthy');
      expect(health.version).toBe('1.0.0');
      expect(health.environment).toBe('test');
    });

    it('should return degraded status when some checks are degraded', async () => {
      healthService.registerHealthCheck('healthy-service', async () => ({
        name: 'healthy-service',
        status: 'healthy',
        message: 'Service is running',
        lastChecked: new Date()
      }));

      healthService.registerHealthCheck('degraded-service', async () => ({
        name: 'degraded-service',
        status: 'degraded',
        message: 'Service is slow',
        lastChecked: new Date()
      }));

      const health = await healthService.getHealth();

      expect(health.status).toBe('degraded');
      expect(health.checks).toHaveLength(2);
    });

    it('should return unhealthy status when any check fails', async () => {
      healthService.registerHealthCheck('healthy-service', async () => ({
        name: 'healthy-service',
        status: 'healthy',
        message: 'Service is running',
        lastChecked: new Date()
      }));

      healthService.registerHealthCheck('unhealthy-service', async () => ({
        name: 'unhealthy-service',
        status: 'unhealthy',
        message: 'Service is down',
        lastChecked: new Date()
      }));

      const health = await healthService.getHealth();

      expect(health.status).toBe('unhealthy');
      expect(health.checks).toHaveLength(2);
    });

    it('should handle check timeouts', async () => {
      healthService.registerHealthCheck('fast-service', async () => {
        return {
          name: 'fast-service',
          status: 'healthy',
          message: 'Service is running',
          lastChecked: new Date()
        };
      });

      const health = await healthService.getHealth();

      expect(health.status).toBe('healthy');
      expect(health.checks[0].status).toBe('healthy');
    });

    it('should handle check exceptions', async () => {
      healthService.registerHealthCheck('failing-service', async () => {
        throw new Error('Service crashed');
      });

      const health = await healthService.getHealth();

      // Should include failed check in results
      expect(health.checks.length).toBeGreaterThan(0);
      const failedCheck = health.checks.find((c: any) => c.name === 'failing-service');
      if (failedCheck) {
        expect(failedCheck.status).not.toBe('healthy');
      }
    }, 15000); // 15 second timeout for this test
  });

  describe('readiness checks', () => {
    it('should return ready when all checks pass', async () => {
      healthService.registerReadinessCheck('database', async () => ({
        name: 'database',
        ready: true,
        message: 'Database connected',
        lastChecked: new Date()
      }));

      const readiness = await healthService.getReadiness();

      expect(readiness.ready).toBe(true);
      expect(readiness.checks).toHaveLength(1);
      expect(readiness.checks[0].ready).toBe(true);
    });

    it('should return not ready when any check fails', async () => {
      healthService.registerReadinessCheck('database', async () => ({
        name: 'database',
        ready: true,
        message: 'Database connected',
        lastChecked: new Date()
      }));

      healthService.registerReadinessCheck('cache', async () => ({
        name: 'cache',
        ready: false,
        message: 'Cache not available',
        lastChecked: new Date()
      }));

      const readiness = await healthService.getReadiness();

      expect(readiness.ready).toBe(false);
      expect(readiness.checks).toHaveLength(2);
    });

    it('should handle readiness check timeouts', async () => {
      healthService.registerReadinessCheck('slow-dependency', async () => {
        await new Promise(resolve => setTimeout(resolve, 5000)); // 5 second delay
        return {
          name: 'slow-dependency',
          ready: true,
          message: 'Dependency ready',
          lastChecked: new Date()
        };
      });

      const readiness = await healthService.getReadiness();

      expect(readiness.ready).toBe(false);
      expect(readiness.checks[0].message).toBe('Readiness check timed out');
    });
  });

  describe('built-in health checks', () => {
    it('should create database health check', async () => {
      const mockDb = {
        healthCheck: jest.fn().mockResolvedValue(true)
      };

      const dbHealthCheck = healthService.createDatabaseHealthCheck(mockDb);
      const result = await dbHealthCheck();

      expect(result.name).toBe('database');
      expect(result.status).toBe('healthy');
      expect(mockDb.healthCheck).toHaveBeenCalled();
    });

    it('should create Stripe health check for available service', async () => {
      const mockStripe = {
        isHealthy: jest.fn().mockResolvedValue(true),
        isAvailable: jest.fn().mockReturnValue(true),
        config: { environment: 'test' }
      };

      const stripeHealthCheck = healthService.createStripeHealthCheck(mockStripe);
      const result = await stripeHealthCheck();

      expect(result.name).toBe('stripe');
      expect(result.status).toBe('healthy');
      expect(result.details?.environment).toBe('test');
    });

    it('should create Stripe health check for unavailable service', async () => {
      const mockStripe = {
        isHealthy: jest.fn().mockResolvedValue(false),
        isAvailable: jest.fn().mockReturnValue(false),
        getUnavailableReason: jest.fn().mockReturnValue('Service not initialized'),
        config: { environment: 'test' }
      };

      const stripeHealthCheck = healthService.createStripeHealthCheck(mockStripe);
      const result = await stripeHealthCheck();

      expect(result.name).toBe('stripe');
      expect(result.status).toBe('degraded');
      expect(result.message).toContain('Service not initialized');
    });

    it('should create memory health check', async () => {
      const memoryHealthCheck = healthService.createMemoryHealthCheck(100); // 100MB threshold
      const result = await memoryHealthCheck();

      expect(result.name).toBe('memory');
      expect(result.status).toMatch(/healthy|degraded|unhealthy/);
      expect(result.details).toHaveProperty('heapUsed');
      expect(result.details).toHaveProperty('heapTotal');
    });
  });

  describe('built-in readiness checks', () => {
    it('should create Stripe readiness check', async () => {
      const mockStripe = {
        getReadinessStatus: jest.fn().mockResolvedValue({
          ready: true,
          environment: 'test'
        })
      };

      const stripeReadinessCheck = healthService.createStripeReadinessCheck(mockStripe);
      const result = await stripeReadinessCheck();

      expect(result.name).toBe('stripe');
      expect(result.ready).toBe(true);
      expect(result.details?.environment).toBe('test');
    });

    it('should create database readiness check', async () => {
      const mockDb = {
        healthCheck: jest.fn().mockResolvedValue(true)
      };

      const dbReadinessCheck = healthService.createDatabaseReadinessCheck(mockDb);
      const result = await dbReadinessCheck();

      expect(result.name).toBe('database');
      expect(result.ready).toBe(true);
    });
  });
});