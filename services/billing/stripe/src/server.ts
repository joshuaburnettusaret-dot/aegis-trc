import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import pino from 'pino';
import { StripeBillingService } from './index';
import { LicensingService } from '@aegis/licensing';

const logger = pino({ level: 'info' });
const app = express();
const port = process.env.PORT || 3004;

// Initialize services
const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
if (!stripeSecretKey) {
  logger.error('STRIPE_SECRET_KEY environment variable is required');
  process.exit(1);
}

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
if (!webhookSecret) {
  logger.error('STRIPE_WEBHOOK_SECRET environment variable is required');
  process.exit(1);
}

const billingService = new StripeBillingService(stripeSecretKey);
const licensingService = new LicensingService();

// Middleware
app.use(helmet());
app.use(cors());

// Raw body parser for webhooks
app.use('/webhooks/stripe', express.raw({ type: 'application/json' }));

// JSON parser for other routes
app.use(express.json());

// Request logging
app.use((req, res, next) => {
  if (!req.path.includes('/webhooks/')) {
    logger.info({ method: req.method, url: req.url }, 'Request received');
  }
  next();
});

// Health check
app.get('/health', async (req, res) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    service: 'billing-stripe',
  });
});

// Stripe webhook endpoint
app.post('/webhooks/stripe', async (req, res) => {
  const signature = req.headers['stripe-signature'] as string;
  
  if (!signature) {
    logger.warn('Missing Stripe signature header');
    return res.status(400).json({ error: 'Missing signature' });
  }

  try {
    // Verify webhook signature
    const isValid = await billingService.verifyWebhookSignature(
      req.body.toString(),
      signature,
      webhookSecret
    );

    if (!isValid) {
      logger.warn('Invalid webhook signature');
      return res.status(400).json({ error: 'Invalid signature' });
    }

    // Parse event
    const event = JSON.parse(req.body.toString());
    
    logger.info('Processing Stripe webhook', {
      event_id: event.id,
      event_type: event.type,
    });

    // Process webhook idempotently
    const success = await billingService.processWebhook(
      event.id,
      event.type,
      event.data.object
    );

    if (success) {
      res.json({ received: true });
    } else {
      res.status(500).json({ error: 'Processing failed' });
    }
  } catch (error: any) {
    logger.error('Webhook processing error', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get current subscription
app.get('/api/subscription', async (req, res) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    if (!tenantId) {
      return res.status(400).json({ error: 'Missing tenant ID' });
    }

    const subscription = await licensingService.getSubscriptionWithTier(tenantId);
    if (!subscription) {
      return res.status(404).json({ error: 'No subscription found' });
    }

    // Get current usage
    const currentUsage = {
      users_active_count: await licensingService.getCurrentUsage(tenantId, 'users_active_count'),
      integrations_active_count: await licensingService.getCurrentUsage(tenantId, 'integrations_active_count'),
      api_calls: await licensingService.getCurrentUsage(tenantId, 'api_calls'),
      monte_carlo_runs: await licensingService.getCurrentUsage(tenantId, 'monte_carlo_runs'),
    };

    res.json({
      subscription: {
        id: subscription.id,
        status: subscription.status,
        billing_cycle: subscription.billing_cycle,
        current_period_start: subscription.current_period_start,
        current_period_end: subscription.current_period_end,
        cancel_at_period_end: subscription.cancel_at_period_end,
        tier: subscription.tier,
      },
      current_usage: currentUsage,
    });
  } catch (error: any) {
    logger.error('Error getting subscription', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create checkout session for upgrade
app.post('/api/subscription/upgrade', async (req, res) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    if (!tenantId) {
      return res.status(400).json({ error: 'Missing tenant ID' });
    }

    const { tier_id, billing_cycle = 'monthly' } = req.body;
    if (!tier_id) {
      return res.status(400).json({ error: 'Missing tier_id' });
    }

    const successUrl = req.body.success_url || `${req.headers.origin}/billing/success`;
    const cancelUrl = req.body.cancel_url || `${req.headers.origin}/billing/cancel`;

    const session = await billingService.createCheckoutSession(
      tenantId,
      tier_id,
      billing_cycle,
      successUrl,
      cancelUrl
    );

    res.json({
      checkout_url: session.url,
      session_id: session.id,
    });
  } catch (error: any) {
    logger.error('Error creating checkout session', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get current usage
app.get('/api/usage/current', async (req, res) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    if (!tenantId) {
      return res.status(400).json({ error: 'Missing tenant ID' });
    }

    const usage = {
      users_active_count: await licensingService.getCurrentUsage(tenantId, 'users_active_count'),
      integrations_active_count: await licensingService.getCurrentUsage(tenantId, 'integrations_active_count'),
      api_calls: await licensingService.getCurrentUsage(tenantId, 'api_calls'),
      monte_carlo_runs: await licensingService.getCurrentUsage(tenantId, 'monte_carlo_runs'),
    };

    res.json({ usage });
  } catch (error: any) {
    logger.error('Error getting current usage', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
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

// Middleware for enforcing tier limits
app.use('/api/enforce/:feature', async (req, res, next) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    const feature = req.params.feature;

    if (!tenantId) {
      return res.status(400).json({ error: 'Missing tenant ID' });
    }

    const enforcement = await licensingService.enforceTierLimit(tenantId, feature);
    
    if (!enforcement.allowed) {
      return res.status(403).json({
        error: 'Feature not available',
        reason: enforcement.reason,
        current_usage: enforcement.current_usage,
        limit: enforcement.limit,
      });
    }

    // Add enforcement info to request for logging
    (req as any).enforcement = enforcement;
    next();
  } catch (error: any) {
    logger.error('Error enforcing tier limit', { error: error.message });
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Test endpoint for enforcement
app.get('/api/enforce/:feature/test', (req, res) => {
  const enforcement = (req as any).enforcement;
  res.json({
    allowed: true,
    feature: req.params.feature,
    enforcement_details: enforcement,
  });
});

app.listen(port, () => {
  logger.info({ port }, 'Stripe billing service started');
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('Received SIGTERM, shutting down gracefully');
  try {
    await billingService.close();
    await licensingService.close();
    process.exit(0);
  } catch (error: any) {
    logger.error({ error: error.message }, 'Error during shutdown');
    process.exit(1);
  }
});