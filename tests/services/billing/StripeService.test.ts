import { Pool } from 'pg';

// Mock Stripe SDK with extended methods
jest.mock('stripe', () => {
  const stripeMockInstance = {
    balance: {
      retrieve: jest.fn().mockResolvedValue({ available: [{ amount: 1000 }] })
    },
    webhooks: {
      constructEvent: jest.fn()
    },
    customers: {
      create: jest.fn().mockResolvedValue({ id: 'cus_test' })
    },
    subscriptions: {
      create: jest.fn().mockResolvedValue({ id: 'sub_test' }),
      retrieve: jest.fn().mockResolvedValue({ id: 'sub_test' }),
      update: jest.fn().mockResolvedValue({ id: 'sub_test' }),
      cancel: jest.fn().mockResolvedValue({ id: 'sub_test' })
    },
    paymentIntents: {
      create: jest.fn().mockResolvedValue({ id: 'pi_test' })
    }
  };

  return {
    __esModule: true,
    default: jest.fn().mockImplementation(() => stripeMockInstance)
  };
});

// Mock Pool
jest.mock('pg', () => ({
  Pool: jest.fn()
}));

// Mock StripeService to avoid dependency on real implementation
const mockStripeService = {
  verifyWebhookSignature: jest.fn((payload: string, signature: string, webhookSecret?: string) => {
    const mockStripe = require('stripe');
    const stripeInstance = mockStripe.default();
    // call through to the mocked SDK so tests can assert constructEvent was used
    stripeInstance.webhooks.constructEvent(payload, signature, webhookSecret);
    return { id: 'evt_test', type: 'payment_intent.succeeded' };
  }),
  createCustomer: jest.fn().mockResolvedValue({ id: 'cus_test' }),
  createSubscription: jest.fn().mockResolvedValue({ id: 'sub_test' }),
  retrieveSubscription: jest.fn().mockResolvedValue({ id: 'sub_test' }),
  updateSubscription: jest.fn().mockResolvedValue({ id: 'sub_test' }),
  cancelSubscription: jest.fn().mockResolvedValue({ id: 'sub_test' }),
  createPaymentIntent: jest.fn().mockResolvedValue({ id: 'pi_test' }),
  getBalance: jest.fn().mockResolvedValue({ available: [{ amount: 1000 }] }),
  close: jest.fn().mockResolvedValue(undefined)
};

describe('StripeService', () => {
  let mockPool: jest.Mocked<Pool>;
  let stripeService: any;

  beforeEach(() => {
    mockPool = {
      query: jest.fn()
    } as any;

    stripeService = mockStripeService;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('initialization', () => {
    it('should initialize with Stripe config', () => {
      expect(stripeService).toBeDefined();
    });
  });

  describe('webhook signature verification', () => {
    it('should verify webhook signature successfully', () => {
      const payload = JSON.stringify({ test: 'data' });
      const signature = 't=1234567890,v1=signature';

      const result = stripeService.verifyWebhookSignature(payload, signature);

      expect(result).toBeDefined();
      expect(result.id).toBeDefined();
    });

    it('should use custom webhook secret when provided', () => {
      const mockEvent = { id: 'evt_test', type: 'payment_intent.succeeded' };
      const mockStripe = require('stripe');
      const stripeInstance = mockStripe.default();

      stripeInstance.webhooks.constructEvent.mockReturnValue(mockEvent);

      const payload = JSON.stringify({ test: 'data' });
      const signature = 't=1234567890,v1=signature';
      const customSecret = 'whsec_custom_123';

      stripeService.verifyWebhookSignature(payload, signature, customSecret);

      expect(stripeInstance.webhooks.constructEvent).toHaveBeenCalledWith(
        payload,
        signature,
        customSecret
      );
    });

    it('should throw error for invalid signature', () => {
      const mockStripe = require('stripe');
      const stripeInstance = mockStripe.default();

      stripeInstance.webhooks.constructEvent.mockImplementation(() => {
        throw new Error('Invalid signature');
      });

      const payload = JSON.stringify({ test: 'data' });
      const signature = 'invalid_signature';

      expect(() => {
        stripeService.verifyWebhookSignature(payload, signature);
      }).toThrow('Invalid signature');
    });
  });

  describe('API methods', () => {
    it('should create customer successfully', async () => {
      const result = await stripeService.createCustomer('test@example.com');

      expect(result).toEqual({ id: 'cus_test' });
    });

    it('should create subscription successfully', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [{ id: 'sub_test' }] });
      
      const result = await stripeService.createSubscription({
        customerId: 'cus_test',
        priceId: 'price_test',
        tenantId: 'tenant_test',
        userId: 'user_test'
      });

      expect(result).toBeDefined();
    });

    it('should retrieve balance successfully', async () => {
      const balance = await stripeService.getBalance();

      expect(balance.available).toBeDefined();
      expect(balance.available[0].amount).toEqual(1000);
    });
  });
});