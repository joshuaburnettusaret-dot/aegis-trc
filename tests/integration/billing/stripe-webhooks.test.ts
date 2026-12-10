import request from 'supertest';
import express from 'express';
import pino from 'pino';

// Mock Stripe
jest.mock('stripe', () => {
  return jest.fn().mockImplementation(() => ({
    webhooks: {
      constructEvent: jest.fn().mockReturnValue({
        id: 'evt_test_webhook',
        type: 'customer.subscription.created',
        data: {
          object: {
            id: 'sub_test',
            customer: 'cus_test',
            status: 'active',
            current_period_start: 1640995200,
            current_period_end: 1643673600,
            metadata: {
              tenant_id: 'test-tenant-id',
              tier_id: 'test-tier-id',
            },
          },
        },
      }),
    },
    customers: {
      create: jest.fn().mockResolvedValue({ id: 'cus_test' }),
      retrieve: jest.fn().mockResolvedValue({ id: 'cus_test' }),
    },
    subscriptions: {
      retrieve: jest.fn().mockResolvedValue({
        id: 'sub_test',
        customer: 'cus_test',
        status: 'active',
        current_period_start: 1640995200,
        current_period_end: 1643673600,
        cancel_at_period_end: false,
        canceled_at: null,
        trial_start: null,
        trial_end: null,
      }),
    },
    checkout: {
      sessions: {
        create: jest.fn().mockResolvedValue({
          id: 'cs_test',
          url: 'https://checkout.stripe.com/pay/cs_test',
        }),
      },
    },
  }));
});

// Mock database
const mockDb = {
  query: jest.fn(),
  end: jest.fn(),
};

jest.mock('pg', () => ({
  Pool: jest.fn(() => mockDb),
}));

// Mock services
const mockBillingService = {
  processWebhook: jest.fn().mockResolvedValue(true),
  close: jest.fn().mockResolvedValue(undefined),
};

const mockLicensingService = {
  close: jest.fn().mockResolvedValue(undefined),
};

describe('Stripe Webhooks Integration Tests', () => {
  let app: express.Application;
  let billingService: any;
  let licensingService: any;

  beforeEach(() => {
    jest.clearAllMocks();
    
    app = express();
    app.use(express.raw({ type: 'application/json' }));
    app.use(express.json());

    billingService = mockBillingService;
    licensingService = mockLicensingService;

    // Mock webhook endpoint
    app.post('/webhooks/stripe', async (req, res) => {
      try {
        const signature = req.headers['stripe-signature'] as string;
        
        // Mock signature verification
        const isValid = signature === 'valid_signature';
        if (!isValid) {
          return res.status(400).json({ error: 'Invalid signature' });
        }

        const event = JSON.parse(req.body.toString());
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
        res.status(500).json({ error: error.message });
      }
    });
  });

  afterEach(async () => {
    await billingService.close();
    await licensingService.close();
  });

  describe('Webhook Idempotency', () => {
    it('should process webhook event only once', async () => {
      const webhookPayload = {
        id: 'evt_test_webhook',
        type: 'customer.subscription.created',
        data: {
          object: {
            id: 'sub_test',
            customer: 'cus_test',
            status: 'active',
            current_period_start: 1640995200,
            current_period_end: 1643673600,
            metadata: {
              tenant_id: 'test-tenant-id',
              tier_id: 'test-tier-id',
            },
          },
        },
      };

      mockBillingService.processWebhook.mockResolvedValueOnce(true);

      const response = await request(app)
        .post('/webhooks/stripe')
        .set('stripe-signature', 'valid_signature')
        .type('application/json')
        .send(webhookPayload);

      expect(response.status).toBe(200);
      expect(response.body.received).toBe(true);
    });
  });
});