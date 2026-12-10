import { LicensingService } from '../../../services/licensing/src/index';
import { FeatureGatingMiddleware } from '../../../services/licensing/src/middleware';
import { UsageReportScheduler } from '../../../services/licensing/src/scheduler';

// Mock database
const mockDb = {
  query: jest.fn(),
  end: jest.fn(),
};

jest.mock('pg', () => ({
  Pool: jest.fn(() => mockDb),
}));

describe('Usage Metering Integration Tests', () => {
  let licensingService: LicensingService;
  let featureGating: FeatureGatingMiddleware;
  let scheduler: UsageReportScheduler;

  beforeEach(() => {
    jest.clearAllMocks();
    licensingService = new LicensingService();
    featureGating = new FeatureGatingMiddleware(licensingService);
    scheduler = new UsageReportScheduler(licensingService);
  });

  afterEach(async () => {
    scheduler.stop();
    await licensingService.close();
  });

  describe('Usage Event Recording', () => {
    it('should record usage events correctly', async () => {
      const mockEvent = {
        tenant_id: 'test-tenant',
        metric: 'api_calls' as const,
        value: 1,
        occurred_at: new Date(),
        source: 'api',
        meta: { endpoint: '/api/test' },
      };

      mockDb.query.mockResolvedValueOnce({
        rows: [{
          id: 'event-id',
          ...mockEvent,
          created_at: new Date(),
        }],
      });

      const result = await licensingService.recordUsageEvent(mockEvent);

      expect(result).toBeDefined();
      expect(result.tenant_id).toBe(mockEvent.tenant_id);
      expect(result.metric).toBe(mockEvent.metric);
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO usage_events'),
        expect.arrayContaining([
          mockEvent.tenant_id,
          mockEvent.metric,
          mockEvent.value,
          mockEvent.occurred_at,
          mockEvent.source,
          JSON.stringify(mockEvent.meta),
        ])
      );
    });

    it('should calculate current usage correctly for count metrics', async () => {
      const tenantId = 'test-tenant';
      const metric = 'users_active_count';

      // Mock database response for count metrics (MAX)
      mockDb.query.mockResolvedValueOnce({
        rows: [{ usage_value: 25 }],
      });

      const usage = await licensingService.getCurrentUsage(tenantId, metric);

      expect(usage).toBe(25);
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('MAX(value)'),
        expect.arrayContaining([tenantId, expect.any(Date), metric, expect.any(Date)])
      );
    });

    it('should calculate current usage correctly for cumulative metrics', async () => {
      const tenantId = 'test-tenant';
      const metric = 'api_calls';

      // Mock database response for cumulative metrics (SUM)
      mockDb.query.mockResolvedValueOnce({
        rows: [{ usage_value: 5000 }],
      });

      const usage = await licensingService.getCurrentUsage(tenantId, metric);

      expect(usage).toBe(5000);
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('SUM(value)'),
        expect.arrayContaining([tenantId, expect.any(Date), metric, expect.any(Date)])
      );
    });
  });

  describe('Tier Limit Enforcement', () => {
    it('should allow access when within limits', async () => {
      const tenantId = 'test-tenant';
      const feature = 'api_calls';

      // Mock subscription
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: tenantId,
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        // Mock tier
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Professional',
            limits_json: { api_calls: 100000 },
            features_json: { api_calls: true },
          }],
        })
        // Mock current usage
        .mockResolvedValueOnce({
          rows: [{ usage_value: 5000 }],
        });

      const result = await licensingService.enforceTierLimit(tenantId, feature);

      expect(result.allowed).toBe(true);
      expect(result.current_usage).toBe(5000);
      expect(result.limit).toBe(100000);
    });

    it('should deny access when limit exceeded', async () => {
      const tenantId = 'test-tenant';
      const feature = 'api_calls';

      // Mock subscription
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: tenantId,
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        // Mock tier
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Essential',
            limits_json: { api_calls: 10000 },
            features_json: { api_calls: true },
          }],
        })
        // Mock current usage (over limit)
        .mockResolvedValueOnce({
          rows: [{ usage_value: 15000 }],
        });

      const result = await licensingService.enforceTierLimit(tenantId, feature);

      expect(result.allowed).toBe(false);
      expect(result.reason).toBe('api_calls limit exceeded');
      expect(result.current_usage).toBe(15000);
      expect(result.limit).toBe(10000);
    });

    it('should allow unlimited usage for Enterprise+ tier', async () => {
      const tenantId = 'test-tenant';
      const feature = 'api_calls';

      // Mock subscription
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: tenantId,
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        // Mock tier with unlimited (-1)
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Enterprise+',
            limits_json: { api_calls: -1 },
            features_json: { api_calls: true },
          }],
        });

      const result = await licensingService.enforceTierLimit(tenantId, feature);

      expect(result.allowed).toBe(true);
      expect(result.current_usage).toBeUndefined();
      expect(result.limit).toBeUndefined();
    });

    it('should deny access to unavailable features', async () => {
      const tenantId = 'test-tenant';
      const feature = 'advanced_analytics';

      // Mock subscription
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: tenantId,
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        // Mock tier without advanced analytics
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Essential',
            limits_json: {},
            features_json: { advanced_analytics: false },
          }],
        });

      const result = await licensingService.enforceTierLimit(tenantId, feature);

      expect(result.allowed).toBe(false);
      expect(result.reason).toBe("Feature 'advanced_analytics' not available in Essential tier");
    });
  });

  describe('Monthly Usage Report Generation', () => {
    it('should generate monthly usage reports correctly', async () => {
      const year = 2024;
      const month = 1;

      // Mock active tenants
      mockDb.query
        .mockResolvedValueOnce({
          rows: [
            { tenant_id: 'tenant-1' },
            { tenant_id: 'tenant-2' },
          ],
        })
        // Mock usage data for each tenant/metric combination
        .mockResolvedValue({
          rows: [{ peak_value: 10, avg_value: 8, total_value: 1000 }],
        });

      await licensingService.generateMonthlyUsageReport(year, month);

      // Should query for active tenants
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('SELECT DISTINCT tenant_id FROM subscriptions WHERE status = \'active\'')
      );

      // Should insert/update monthly usage records
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO monthly_usage'),
        expect.arrayContaining([expect.any(String), year, month, expect.any(String)])
      );
    });

    it('should handle different metric types correctly', async () => {
      const year = 2024;
      const month = 1;

      // Mock active tenants
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{ tenant_id: 'tenant-1' }],
        })
        // Mock count metric (users_active_count) - uses MAX/AVG
        .mockResolvedValueOnce({
          rows: [{ peak_value: 25, avg_value: 20 }],
        })
        // Mock count metric (integrations_active_count) - uses MAX/AVG
        .mockResolvedValueOnce({
          rows: [{ peak_value: 5, avg_value: 4 }],
        })
        // Mock cumulative metric (api_calls) - uses SUM/MAX
        .mockResolvedValueOnce({
          rows: [{ total_value: 50000, peak_value: 1000 }],
        })
        // Mock cumulative metric (monte_carlo_runs) - uses SUM/MAX
        .mockResolvedValueOnce({
          rows: [{ total_value: 100, peak_value: 10 }],
        });

      await licensingService.generateMonthlyUsageReport(year, month);

      // Verify different query patterns for different metric types
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('MAX(value) as peak_value, AVG(value) as avg_value'),
        expect.arrayContaining(['tenant-1', 'users_active_count'])
      );

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('SUM(value) as total_value, MAX(value) as peak_value'),
        expect.arrayContaining(['tenant-1', 'api_calls'])
      );
    });
  });

  describe('Feature Gating Middleware', () => {
    it('should create enforcement middleware correctly', () => {
      const middleware = featureGating.enforceTier('advanced_analytics');
      expect(typeof middleware).toBe('function');
    });

    it('should create usage tracking middleware correctly', () => {
      const middleware = featureGating.trackUsage('api_calls', 1);
      expect(typeof middleware).toBe('function');
    });

    it('should create combined enforcement and tracking middleware', () => {
      const middlewares = featureGating.enforceAndTrack('api_calls', 'api_calls', 1);
      expect(Array.isArray(middlewares)).toBe(true);
      expect(middlewares).toHaveLength(2);
      expect(typeof middlewares[0]).toBe('function');
      expect(typeof middlewares[1]).toBe('function');
    });
  });

  describe('Performance Requirements', () => {
    it('should process enforcement checks within acceptable time', async () => {
      const tenantId = 'test-tenant';
      const feature = 'api_calls';

      // Mock fast database responses
      mockDb.query
        .mockResolvedValueOnce({ rows: [{ tier_id: 'tier-id' }] })
        .mockResolvedValueOnce({ rows: [{ limits_json: { api_calls: 10000 }, features_json: { api_calls: true } }] })
        .mockResolvedValueOnce({ rows: [{ usage_value: 5000 }] });

      const startTime = Date.now();
      const result = await licensingService.enforceTierLimit(tenantId, feature);
      const processingTime = Date.now() - startTime;

      expect(result.allowed).toBe(true);
      expect(processingTime).toBeLessThan(200); // Less than 200ms
    });

    it('should handle high-frequency usage recording', async () => {
      const events = Array(100).fill(null).map((_, i) => ({
        tenant_id: 'test-tenant',
        metric: 'api_calls' as const,
        value: 1,
        occurred_at: new Date(),
        source: 'api',
        meta: { request_id: `req_${i}` },
      }));

      // Mock successful insertions
      mockDb.query.mockResolvedValue({
        rows: [{ id: 'event-id' }],
      });

      const startTime = Date.now();
      const promises = events.map(event => licensingService.recordUsageEvent(event));
      await Promise.all(promises);
      const processingTime = Date.now() - startTime;

      expect(processingTime).toBeLessThan(5000); // Process 100 events in under 5 seconds
      expect(mockDb.query).toHaveBeenCalledTimes(100);
    });
  });
});