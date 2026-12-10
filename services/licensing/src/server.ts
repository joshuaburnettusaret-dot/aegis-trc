import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import pino from 'pino';
import { LicensingService } from './index';
import { FeatureGatingMiddleware } from './middleware';
import { UsageReportScheduler } from './scheduler';

const logger = pino({ level: 'info' });
const app = express();
const port = process.env.PORT || 3005;

// Initialize services
const licensingService = new LicensingService();
const featureGating = new FeatureGatingMiddleware(licensingService);
const scheduler = new UsageReportScheduler(licensingService);

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Request logging
app.use((req, res, next) => {
  logger.info({ method: req.method, url: req.url }, 'Request received');
  next();
});

// Health check
app.get('/health', async (req, res) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    service: 'licensing',
  });
});

// Get license tiers
app.get('/api/tiers', async (req, res) => {
  try {
    const tiers = await licensingService.getLicenseTiers();
    res.json({ tiers });
  } catch (error: any) {
    logger.error('Error getting license tiers', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get subscription for tenant
app.get('/api/subscription/:tenantId', async (req, res) => {
  try {
    const { tenantId } = req.params;
    const subscription = await licensingService.getSubscriptionWithTier(tenantId);
    
    if (!subscription) {
      return res.status(404).json({ error: 'No subscription found' });
    }

    res.json({ subscription });
  } catch (error: any) {
    logger.error('Error getting subscription', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Record usage event
app.post('/api/usage/record', async (req, res) => {
  try {
    const { tenant_id, metric, value = 1, source = 'api', meta = {} } = req.body;
    
    if (!tenant_id || !metric) {
      return res.status(400).json({ error: 'Missing tenant_id or metric' });
    }

    const event = await licensingService.recordUsageEvent({
      tenant_id,
      metric,
      value,
      occurred_at: new Date(),
      source,
      meta,
    });

    res.json({ event });
  } catch (error: any) {
    logger.error('Error recording usage event', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get current usage for tenant
app.get('/api/usage/:tenantId', async (req, res) => {
  try {
    const { tenantId } = req.params;
    const { metric, period_start } = req.query;

    if (!metric) {
      // Get all metrics
      const usage = {
        users_active_count: await licensingService.getCurrentUsage(tenantId, 'users_active_count'),
        integrations_active_count: await licensingService.getCurrentUsage(tenantId, 'integrations_active_count'),
        api_calls: await licensingService.getCurrentUsage(tenantId, 'api_calls'),
        monte_carlo_runs: await licensingService.getCurrentUsage(tenantId, 'monte_carlo_runs'),
      };
      res.json({ usage });
    } else {
      const periodStart = period_start ? new Date(period_start as string) : undefined;
      const usage = await licensingService.getCurrentUsage(tenantId, metric as string, periodStart);
      res.json({ usage, metric });
    }
  } catch (error: any) {
    logger.error('Error getting usage', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Enforce tier limit
app.post('/api/enforce/:feature', async (req, res) => {
  try {
    const { feature } = req.params;
    const { tenant_id } = req.body;

    if (!tenant_id) {
      return res.status(400).json({ error: 'Missing tenant_id' });
    }

    const enforcement = await licensingService.enforceTierLimit(tenant_id, feature);
    res.json({ enforcement });
  } catch (error: any) {
    logger.error('Error enforcing tier limit', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Generate monthly usage report (manual trigger)
app.post('/api/reports/monthly', async (req, res) => {
  try {
    const { year, month } = req.body;
    
    if (!year || !month) {
      return res.status(400).json({ error: 'Missing year or month' });
    }

    await scheduler.generateReportNow(year, month);
    res.json({ success: true, message: 'Monthly report generated' });
  } catch (error: any) {
    logger.error('Error generating monthly report', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Example protected endpoints with feature gating
app.get('/api/protected/users', 
  featureGating.enforceAndTrack('users', 'users_active_count'),
  (req, res) => {
    res.json({ 
      message: 'Users endpoint accessed',
      enforcement: (req as any).enforcement 
    });
  }
);

app.get('/api/protected/integrations',
  featureGating.enforceAndTrack('integrations', 'integrations_active_count'),
  (req, res) => {
    res.json({ 
      message: 'Integrations endpoint accessed',
      enforcement: (req as any).enforcement 
    });
  }
);

app.post('/api/protected/monte-carlo',
  featureGating.enforceAndTrack('monte_carlo', 'monte_carlo_runs'),
  (req, res) => {
    res.json({ 
      message: 'Monte Carlo simulation started',
      enforcement: (req as any).enforcement 
    });
  }
);

app.get('/api/protected/advanced-analytics',
  featureGating.enforceTier('advanced_analytics'),
  (req, res) => {
    res.json({ 
      message: 'Advanced analytics accessed',
      enforcement: (req as any).enforcement 
    });
  }
);

// Start scheduler
scheduler.start();

app.listen(port, () => {
  logger.info({ port }, 'Licensing service started');
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('Received SIGTERM, shutting down gracefully');
  try {
    scheduler.stop();
    await licensingService.close();
    process.exit(0);
  } catch (error: any) {
    logger.error({ error: error.message }, 'Error during shutdown');
    process.exit(1);
  }
});