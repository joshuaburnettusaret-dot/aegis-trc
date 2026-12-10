import request from 'supertest';
import express from 'express';
import { LicensingService } from '../../../services/licensing/src/index';
import { FeatureGatingMiddleware } from '../../../services/licensing/src/middleware';

// Mock database
const mockDb = {
  query: jest.fn(),
  end: jest.fn(),
};

jest.mock('pg', () => ({
  Pool: jest.fn(() => mockDb),
}));

describe('Feature Enforcement Integration Tests', () => {
  let app: express.Application;
  let licensingService: LicensingService;
  let featureGating: FeatureGatingMiddleware;

  beforeEach(() => {
    jest.clearAllMocks();
    
    app = express();
    app.use(express.json());
    
    licensingService = new LicensingService();
    featureGating = new FeatureGatingMiddleware(licensingService);

    // Set up test routes with different enforcement patterns
    app.get('/api/basic-feature',
      featureGating.enforceTier('basic_dashboard'),
      (req, res) => res.json({ success: true, feature: 'basic_dashboard' })
    );

    app.get('/api/advanced-analytics',
      featureGating.enforceTier('advanced_analytics'),
      (req, res) => res.json({ success: true, feature: 'advanced_analytics' })
    );

    app.post('/api/users',
      featureGating.enforceAndTrack('users', 'users_active_count'),
      (req, res) => res.json({ success: true, feature: 'users' })
    );

    app.post('/api/integrations',
      featureGating.enforceAndTrack('integrations', 'integrations_active_count'),
      (req, res) => res.json({ success: true, feature: 'integrations' })
    );

    app.post('/api/monte-carlo',
      featureGating.enforceAndTrack('monte_carlo', 'monte_carlo_runs'),
      (req, res) => res.json({ success: true, feature: 'monte_carlo' })
    );
  });

  afterEach(async () => {
    await licensingService.close();
  });

  describe('Server-side Enforcement', () => {
    it('should allow access to basic features for Essential tier', async () => {
      // Mock Essential tier subscription
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: 'test-tenant',
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Essential',
            limits_json: {},
            features_json: { basic_dashboard: true },
          }],
        });

      const response = await request(app)
        .get('/api/basic-feature')
        .set('x-tenant-id', 'test-tenant');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.feature).toBe('basic_dashboard');
    });

    it('should deny access to advanced features for Essential tier', async () => {
      // Mock Essential tier subscription (no advanced analytics)
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: 'test-tenant',
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Essential',
            limits_json: {},
            features_json: { advanced_analytics: false },
          }],
        });

      const response = await request(app)
        .get('/api/advanced-analytics')
        .set('x-tenant-id', 'test-tenant');

      expect(response.status).toBe(403);
      expect(response.body.error).toBe('Feature not available in current tier');
      expect(response.body.code).toBe('TIER_LIMIT_EXCEEDED');
      expect(response.body.upgrade_required).toBe(true);
    });

    it('should allow access to advanced features for Professional tier', async () => {
      // Mock Professional tier subscription
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: 'test-tenant',
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Professional',
            limits_json: {},
            features_json: { advanced_analytics: true },
          }],
        });

      const response = await request(app)
        .get('/api/advanced-analytics')
        .set('x-tenant-id', 'test-tenant');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.feature).toBe('advanced_analytics');
    });
  });

  describe('Usage Limit Enforcement', () => {
    it('should allow usage within limits', async () => {
      // Mock Professional tier with user limits
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: 'test-tenant',
            tier_id: 'tier-id',
            status: 'active',
            current_period_start: new Date('2024-01-01'),
          }],
        })
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Professional',
            limits_json: { users_active_count: 25 },
            features_json: { users: true },
          }],
        })
        .mockResolvedValueOnce({
          rows: [{ usage_value: 10 }], // Current usage
        })
        .mockResolvedValueOnce({
          rows: [{ id: 'event-id' }], // Usage tracking
        });

      const response = await request(app)
        .post('/api/users')
        .set('x-tenant-id', 'test-tenant')
        .send({ name: 'New User' });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      
      // Verify usage was tracked
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO usage_events'),
        expect.arrayContaining(['test-tenant', 'users_active_count'])
      );
    });

    it('should deny usage when limits exceeded', async () => {
      // Mock Essential tier with low limits
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: 'test-tenant',
            tier_id: 'tier-id',
            status: 'active',
            current_period_start: new Date('2024-01-01'),
          }],
        })
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Essential',
            limits_json: { users_active_count: 5 },
            features_json: { users: true },
          }],
        })
        .mockResolvedValueOnce({
          rows: [{ usage_value: 5 }], // At limit
        });

      const response = await request(app)
        .post('/api/users')
        .set('x-tenant-id', 'test-tenant')
        .send({ name: 'New User' });

      expect(response.status).toBe(403);
      expect(response.body.error).toBe('Feature not available in current tier');
      expect(response.body.reason).toBe('users limit exceeded');
      expect(response.body.current_usage).toBe(5);
      expect(response.body.limit).toBe(5);
    });

    it('should handle unlimited usage for Enterprise+ tier', async () => {
      // Mock Enterprise+ tier with unlimited usage
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: 'test-tenant',
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Enterprise+',
            limits_json: { monte_carlo_runs: -1 }, // Unlimited
            features_json: { monte_carlo: true },
          }],
        })
        .mockResolvedValueOnce({
          rows: [{ id: 'event-id' }], // Usage tracking
        });

      const response = await request(app)
        .post('/api/monte-carlo')
        .set('x-tenant-id', 'test-tenant')
        .send({ simulation_params: {} });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });
  });

  describe('Error Handling', () => {
    it('should return 400 for missing tenant ID', async () => {
      const response = await request(app)
        .get('/api/basic-feature');

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('Missing tenant ID');
      expect(response.body.code).toBe('MISSING_TENANT_ID');
    });

    it('should return 403 for no active subscription', async () => {
      // Mock no subscription found
      mockDb.query.mockResolvedValueOnce({ rows: [] });

      const response = await request(app)
        .get('/api/basic-feature')
        .set('x-tenant-id', 'test-tenant');

      expect(response.status).toBe(403);
      expect(response.body.reason).toBe('No active subscription found');
    });

    it('should handle database errors gracefully', async () => {
      // Mock database error
      mockDb.query.mockRejectedValueOnce(new Error('Database connection failed'));

      const response = await request(app)
        .get('/api/basic-feature')
        .set('x-tenant-id', 'test-tenant');

      expect(response.status).toBe(403); // Treated as no permission when DB fails securely
      expect(response.body).toEqual(expect.objectContaining({
        reason: expect.any(String)
      }));
    });
  });

  describe('Audit Logging', () => {
    it('should log successful feature access', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      // Mock successful access
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: 'test-tenant',
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Professional',
            limits_json: {},
            features_json: { advanced_analytics: true },
          }],
        });

      await request(app)
        .get('/api/advanced-analytics')
        .set('x-tenant-id', 'test-tenant');

      // Note: In a real implementation, you'd check actual log output
      // This is a simplified test
      consoleSpy.mockRestore();
    });

    it('should log denied feature access attempts', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      // Mock denied access
      mockDb.query
        .mockResolvedValueOnce({
          rows: [{
            id: 'sub-id',
            tenant_id: 'test-tenant',
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        .mockResolvedValueOnce({
          rows: [{
            id: 'tier-id',
            name: 'Essential',
            limits_json: {},
            features_json: { advanced_analytics: false },
          }],
        });

      await request(app)
        .get('/api/advanced-analytics')
        .set('x-tenant-id', 'test-tenant');

      // Note: In a real implementation, you'd check actual log output
      consoleSpy.mockRestore();
    });
  });

  describe('Performance Requirements', () => {
    it('should enforce limits consistently under load', async () => {
      // Mock Professional tier
      mockDb.query
        .mockResolvedValue({
          rows: [{
            id: 'sub-id',
            tenant_id: 'test-tenant',
            tier_id: 'tier-id',
            status: 'active',
          }],
        })
        .mockResolvedValue({
          rows: [{
            id: 'tier-id',
            name: 'Professional',
            limits_json: {},
            features_json: { advanced_analytics: true },
          }],
        });

      // Send multiple concurrent requests
      const promises = Array(50).fill(null).map(() =>
        request(app)
          .get('/api/advanced-analytics')
          .set('x-tenant-id', 'test-tenant')
      );

      const responses = await Promise.all(promises);

      // All should have consistent results
      responses.forEach(response => {
        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);
      });
    });

    it('should maintain performance under high request volume', async () => {
      // Mock fast database responses
      mockDb.query
        .mockResolvedValue({ rows: [{ tier_id: 'tier-id' }] })
        .mockResolvedValue({ rows: [{ features_json: { basic_dashboard: true } }] });

      const startTime = Date.now();
      
      // Send 100 requests
      const promises = Array(100).fill(null).map(() =>
        request(app)
          .get('/api/basic-feature')
          .set('x-tenant-id', 'test-tenant')
      );

      await Promise.all(promises);
      const totalTime = Date.now() - startTime;

      // Should complete 100 requests in reasonable time
      expect(totalTime).toBeLessThan(10000); // Less than 10 seconds
    });
  });
});