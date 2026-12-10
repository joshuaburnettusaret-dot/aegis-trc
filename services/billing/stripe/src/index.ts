import Stripe from 'stripe';
import { Pool } from 'pg';
import pino from 'pino';
import { z } from 'zod';
import { LicensingService } from '@aegis/licensing';

const logger = pino({ level: 'info' });

// Webhook event schema
export const WebhookEventSchema = z.object({
  id: z.string().uuid(),
  event_id: z.string(),
  type: z.string(),
  payload_json: z.record(z.any()),
  processed_at: z.date().nullable(),
  status: z.enum(['pending', 'processed', 'failed']),
  error: z.string().nullable(),
  retry_count: z.number().int(),
  created_at: z.date(),
  updated_at: z.date(),
});

export const InvoiceSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  subscription_id: z.string().uuid().nullable(),
  stripe_invoice_id: z.string(),
  amount_due: z.number(),
  amount_paid: z.number(),
  currency: z.string(),
  status: z.enum(['draft', 'open', 'paid', 'past_due', 'canceled', 'uncollectible']),
  invoice_pdf: z.string().nullable(),
  hosted_invoice_url: z.string().nullable(),
  due_date: z.date().nullable(),
  paid_at: z.date().nullable(),
  created_at: z.date(),
  updated_at: z.date(),
});

export type WebhookEvent = z.infer<typeof WebhookEventSchema>;
export type Invoice = z.infer<typeof InvoiceSchema>;

export class StripeBillingService {
  private stripe: Stripe;
  private db: Pool;
  private licensing: LicensingService;

  constructor(stripeSecretKey: string, dbConfig?: any) {
    this.stripe = new Stripe(stripeSecretKey, {
      apiVersion: '2023-10-16',
    });
    
    this.db = new Pool(dbConfig || {
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432'),
      database: process.env.DB_NAME || 'aegis',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || 'password',
    });

    this.licensing = new LicensingService(dbConfig);
  }

  async createCheckoutSession(
    tenantId: string,
    tierId: string,
    billingCycle: 'monthly' | 'annual',
    successUrl: string,
    cancelUrl: string
  ): Promise<Stripe.Checkout.Session> {
    try {
      // Get tier information
      const tier = await this.licensing.getLicenseTier(tierId);
      if (!tier) {
        throw new Error('Invalid tier ID');
      }

      // Determine price based on billing cycle
      const priceId = billingCycle === 'monthly' 
        ? tier.stripe_monthly_price_id 
        : tier.stripe_annual_price_id;

      if (!priceId) {
        throw new Error(`No Stripe price ID configured for ${tier.name} ${billingCycle}`);
      }

      // Create or get customer
      let customer: Stripe.Customer;
      const existingSubscription = await this.licensing.getSubscription(tenantId);
      
      if (existingSubscription?.stripe_customer_id) {
        customer = await this.stripe.customers.retrieve(existingSubscription.stripe_customer_id) as Stripe.Customer;
      } else {
        customer = await this.stripe.customers.create({
          metadata: { tenant_id: tenantId },
        });
      }

      // Create checkout session
      const session = await this.stripe.checkout.sessions.create({
        customer: customer.id,
        payment_method_types: ['card'],
        line_items: [
          {
            price: priceId,
            quantity: 1,
          },
        ],
        mode: 'subscription',
        success_url: successUrl,
        cancel_url: cancelUrl,
        metadata: {
          tenant_id: tenantId,
          tier_id: tierId,
          billing_cycle: billingCycle,
        },
        subscription_data: {
          metadata: {
            tenant_id: tenantId,
            tier_id: tierId,
          },
        },
      });

      logger.info('Checkout session created', {
        tenant_id: tenantId,
        tier_id: tierId,
        billing_cycle: billingCycle,
        session_id: session.id,
      });

      return session;
    } catch (error: any) {
      logger.error('Error creating checkout session', {
        error: error.message,
        tenant_id: tenantId,
        tier_id: tierId,
      });
      throw error;
    }
  }

  async processWebhook(eventId: string, eventType: string, payload: any): Promise<boolean> {
    // Check if event already processed (idempotency)
    const existingEvent = await this.getWebhookEvent(eventId);
    if (existingEvent && existingEvent.status === 'processed') {
      logger.info('Webhook event already processed', { event_id: eventId });
      return true;
    }

    // Store webhook event
    await this.storeWebhookEvent(eventId, eventType, payload);

    try {
      switch (eventType) {
        case 'checkout.session.completed':
          await this.handleCheckoutCompleted(payload);
          break;
        case 'customer.subscription.created':
          await this.handleSubscriptionCreated(payload);
          break;
        case 'customer.subscription.updated':
          await this.handleSubscriptionUpdated(payload);
          break;
        case 'customer.subscription.deleted':
          await this.handleSubscriptionDeleted(payload);
          break;
        case 'invoice.created':
          await this.handleInvoiceCreated(payload);
          break;
        case 'invoice.paid':
          await this.handleInvoicePaid(payload);
          break;
        case 'invoice.payment_failed':
          await this.handleInvoicePaymentFailed(payload);
          break;
        default:
          logger.info('Unhandled webhook event type', { event_type: eventType });
          break;
      }

      // Mark as processed
      await this.markWebhookProcessed(eventId);
      return true;
    } catch (error: any) {
      logger.error('Error processing webhook', {
        error: error.message,
        event_id: eventId,
        event_type: eventType,
      });
      
      await this.markWebhookFailed(eventId, error.message);
      return false;
    }
  }

  private async handleCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
    const tenantId = session.metadata?.tenant_id;
    const tierId = session.metadata?.tier_id;
    const billingCycle = session.metadata?.billing_cycle as 'monthly' | 'annual';

    if (!tenantId || !tierId) {
      throw new Error('Missing tenant_id or tier_id in checkout session metadata');
    }

    logger.info('Processing checkout completion', {
      tenant_id: tenantId,
      tier_id: tierId,
      session_id: session.id,
    });

    // Get subscription from Stripe
    if (session.subscription) {
      const subscription = await this.stripe.subscriptions.retrieve(session.subscription as string);
      
      // Create subscription record
      const periodStart = new Date(subscription.current_period_start * 1000);
      const periodEnd = new Date(subscription.current_period_end * 1000);

      await this.licensing.createSubscription({
        tenant_id: tenantId,
        tier_id: tierId,
        status: subscription.status as any,
        billing_cycle: billingCycle,
        current_period_start: periodStart,
        current_period_end: periodEnd,
        stripe_customer_id: subscription.customer as string,
        stripe_subscription_id: subscription.id,
        stripe_checkout_session_id: session.id,
        cancel_at_period_end: subscription.cancel_at_period_end,
        canceled_at: subscription.canceled_at ? new Date(subscription.canceled_at * 1000) : null,
        trial_start: subscription.trial_start ? new Date(subscription.trial_start * 1000) : null,
        trial_end: subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
      });

      logger.info('Subscription created from checkout', {
        tenant_id: tenantId,
        subscription_id: subscription.id,
      });
    }
  }

  private async handleSubscriptionCreated(subscription: Stripe.Subscription): Promise<void> {
    const tenantId = subscription.metadata?.tenant_id;
    const tierId = subscription.metadata?.tier_id;

    if (!tenantId || !tierId) {
      logger.warn('Subscription created without tenant metadata', { subscription_id: subscription.id });
      return;
    }

    // Check if subscription already exists
    const existing = await this.db.query(
      'SELECT id FROM subscriptions WHERE stripe_subscription_id = $1',
      [subscription.id]
    );

    if (existing.rows.length > 0) {
      logger.info('Subscription already exists', { subscription_id: subscription.id });
      return;
    }

    // Determine billing cycle from price
    let billingCycle: 'monthly' | 'annual' = 'monthly';
    if (subscription.items.data[0]?.price?.recurring?.interval === 'year') {
      billingCycle = 'annual';
    }

    const periodStart = new Date(subscription.current_period_start * 1000);
    const periodEnd = new Date(subscription.current_period_end * 1000);

    await this.licensing.createSubscription({
      tenant_id: tenantId,
      tier_id: tierId,
      status: subscription.status as any,
      billing_cycle: billingCycle,
      current_period_start: periodStart,
      current_period_end: periodEnd,
      stripe_customer_id: subscription.customer as string,
      stripe_subscription_id: subscription.id,
      stripe_checkout_session_id: null,
      cancel_at_period_end: subscription.cancel_at_period_end,
      canceled_at: subscription.canceled_at ? new Date(subscription.canceled_at * 1000) : null,
      trial_start: subscription.trial_start ? new Date(subscription.trial_start * 1000) : null,
      trial_end: subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
    });

    logger.info('Subscription created', {
      tenant_id: tenantId,
      subscription_id: subscription.id,
    });
  }

  private async handleSubscriptionUpdated(subscription: Stripe.Subscription): Promise<void> {
    const result = await this.db.query(
      'SELECT id FROM subscriptions WHERE stripe_subscription_id = $1',
      [subscription.id]
    );

    if (result.rows.length === 0) {
      logger.warn('Subscription not found for update', { subscription_id: subscription.id });
      return;
    }

    const subscriptionId = result.rows[0].id;
    const periodStart = new Date(subscription.current_period_start * 1000);
    const periodEnd = new Date(subscription.current_period_end * 1000);

    await this.licensing.updateSubscription(subscriptionId, {
      status: subscription.status as any,
      current_period_start: periodStart,
      current_period_end: periodEnd,
      cancel_at_period_end: subscription.cancel_at_period_end,
      canceled_at: subscription.canceled_at ? new Date(subscription.canceled_at * 1000) : null,
    });

    logger.info('Subscription updated', { subscription_id: subscription.id });
  }

  private async handleSubscriptionDeleted(subscription: Stripe.Subscription): Promise<void> {
    const result = await this.db.query(
      'SELECT id FROM subscriptions WHERE stripe_subscription_id = $1',
      [subscription.id]
    );

    if (result.rows.length === 0) {
      logger.warn('Subscription not found for deletion', { subscription_id: subscription.id });
      return;
    }

    const subscriptionId = result.rows[0].id;
    await this.licensing.updateSubscription(subscriptionId, {
      status: 'canceled',
      canceled_at: new Date(),
    });

    logger.info('Subscription deleted', { subscription_id: subscription.id });
  }

  private async handleInvoiceCreated(invoice: Stripe.Invoice): Promise<void> {
    if (!invoice.subscription) return;

    const subscriptionResult = await this.db.query(
      'SELECT id, tenant_id FROM subscriptions WHERE stripe_subscription_id = $1',
      [invoice.subscription]
    );

    if (subscriptionResult.rows.length === 0) {
      logger.warn('Subscription not found for invoice', { invoice_id: invoice.id });
      return;
    }

    const { id: subscriptionId, tenant_id: tenantId } = subscriptionResult.rows[0];

    await this.db.query(`
      INSERT INTO invoices (
        tenant_id, subscription_id, stripe_invoice_id, amount_due, amount_paid,
        currency, status, invoice_pdf, hosted_invoice_url, due_date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (stripe_invoice_id) DO UPDATE SET
        amount_due = EXCLUDED.amount_due,
        amount_paid = EXCLUDED.amount_paid,
        status = EXCLUDED.status,
        updated_at = NOW()
    `, [
      tenantId,
      subscriptionId,
      invoice.id,
      invoice.amount_due / 100, // Convert from cents
      invoice.amount_paid / 100,
      invoice.currency.toUpperCase(),
      invoice.status,
      invoice.invoice_pdf,
      invoice.hosted_invoice_url,
      invoice.due_date ? new Date(invoice.due_date * 1000) : null,
    ]);

    logger.info('Invoice created/updated', { invoice_id: invoice.id });
  }

  private async handleInvoicePaid(invoice: Stripe.Invoice): Promise<void> {
    await this.db.query(`
      UPDATE invoices 
      SET 
        amount_paid = $1,
        status = 'paid',
        paid_at = $2,
        updated_at = NOW()
      WHERE stripe_invoice_id = $3
    `, [
      invoice.amount_paid / 100,
      new Date(),
      invoice.id,
    ]);

    logger.info('Invoice marked as paid', { invoice_id: invoice.id });
  }

  private async handleInvoicePaymentFailed(invoice: Stripe.Invoice): Promise<void> {
    await this.db.query(`
      UPDATE invoices 
      SET 
        status = 'past_due',
        updated_at = NOW()
      WHERE stripe_invoice_id = $1
    `, [invoice.id]);

    // Update subscription status if needed
    if (invoice.subscription) {
      await this.db.query(`
        UPDATE subscriptions 
        SET 
          status = 'past_due',
          updated_at = NOW()
        WHERE stripe_subscription_id = $1
      `, [invoice.subscription]);
    }

    logger.info('Invoice payment failed', { invoice_id: invoice.id });
  }

  private async storeWebhookEvent(eventId: string, eventType: string, payload: any): Promise<void> {
    await this.db.query(`
      INSERT INTO webhook_events (event_id, type, payload_json, status)
      VALUES ($1, $2, $3, 'pending')
      ON CONFLICT (event_id) DO NOTHING
    `, [eventId, eventType, JSON.stringify(payload)]);
  }

  private async getWebhookEvent(eventId: string): Promise<WebhookEvent | null> {
    const result = await this.db.query(
      'SELECT * FROM webhook_events WHERE event_id = $1',
      [eventId]
    );
    return result.rows.length > 0 ? result.rows[0] : null;
  }

  private async markWebhookProcessed(eventId: string): Promise<void> {
    await this.db.query(`
      UPDATE webhook_events 
      SET 
        status = 'processed',
        processed_at = NOW(),
        updated_at = NOW()
      WHERE event_id = $1
    `, [eventId]);
  }

  private async markWebhookFailed(eventId: string, error: string): Promise<void> {
    await this.db.query(`
      UPDATE webhook_events 
      SET 
        status = 'failed',
        error = $2,
        retry_count = retry_count + 1,
        updated_at = NOW()
      WHERE event_id = $1
    `, [eventId, error]);
  }

  async verifyWebhookSignature(payload: string, signature: string, secret: string): Promise<boolean> {
    try {
      this.stripe.webhooks.constructEvent(payload, signature, secret);
      return true;
    } catch (error: any) {
      logger.error('Webhook signature verification failed', { error: error.message });
      return false;
    }
  }

  async close(): Promise<void> {
    await this.db.end();
    await this.licensing.close();
  }
}

export default StripeBillingService;