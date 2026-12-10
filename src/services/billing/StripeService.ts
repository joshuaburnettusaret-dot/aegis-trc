import Stripe from 'stripe';
import { Pool } from 'pg';

export interface StripeConfig {
  secretKey: string;
  publishableKey: string;
  webhookSecret: string;
  apiVersion?: string;
}

export interface SubscriptionData {
  customerId: string;
  priceId: string;
  tenantId: string;
  userId: string;
  metadata?: Record<string, string>;
}

export interface PaymentMethodData {
  customerId: string;
  paymentMethodId: string;
  tenantId: string;
}

export interface InvoiceData {
  customerId: string;
  amount: number;
  currency: string;
  description?: string;
  tenantId: string;
  metadata?: Record<string, string>;
}

export class StripeService {
  private stripe: Stripe;
  private config: StripeConfig;
  private db: Pool;

  constructor(config: StripeConfig, db: Pool) {
    this.config = config;
    this.db = db;
    
    this.stripe = new Stripe(config.secretKey, {
      apiVersion: (config.apiVersion as Stripe.LatestApiVersion) || '2023-10-16',
      typescript: true,
    });
  }

  // Customer Management
  async createCustomer(email: string, name?: string, tenantId?: string, metadata?: Record<string, string>): Promise<Stripe.Customer> {
    try {
      const customer = await this.stripe.customers.create({
        email,
        name,
        metadata: {
          ...metadata,
          tenant_id: tenantId || '',
        },
      });

      return customer;
    } catch (error) {
      console.error('Failed to create Stripe customer:', error);
      throw error;
    }
  }

  async updateCustomer(customerId: string, updates: Partial<Stripe.CustomerUpdateParams>, _tenantId?: string): Promise<Stripe.Customer> {
    try {
      const customer = await this.stripe.customers.update(customerId, updates);
      return customer;
    } catch (error) {
      console.error('Failed to update Stripe customer:', error);
      throw error;
    }
  }

  async deleteCustomer(customerId: string, _tenantId?: string): Promise<Stripe.DeletedCustomer> {
    try {
      const deleted = await this.stripe.customers.del(customerId);
      return deleted;
    } catch (error) {
      console.error('Failed to delete Stripe customer:', error);
      throw error;
    }
  }

  // Subscription Management
  async createSubscription(data: SubscriptionData): Promise<Stripe.Subscription> {
    try {
      const subscription = await this.stripe.subscriptions.create({
        customer: data.customerId,
        items: [{ price: data.priceId }],
        metadata: {
          ...data.metadata,
          tenant_id: data.tenantId,
          user_id: data.userId,
        },
        expand: ['latest_invoice.payment_intent'],
      });

      // Store subscription in database
      await this.db.query(`
        INSERT INTO stripe_subscriptions (
          subscription_id, customer_id, tenant_id, user_id, 
          price_id, status, current_period_start, current_period_end,
          created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        ON CONFLICT (subscription_id) DO UPDATE SET
          status = EXCLUDED.status,
          current_period_start = EXCLUDED.current_period_start,
          current_period_end = EXCLUDED.current_period_end,
          updated_at = NOW()
      `, [
        subscription.id,
        data.customerId,
        data.tenantId,
        data.userId,
        data.priceId,
        subscription.status,
        new Date((subscription as any).current_period_start * 1000),
        new Date((subscription as any).current_period_end * 1000),
      ]);

      return subscription;
    } catch (error) {
      console.error('Failed to create Stripe subscription:', error);
      throw error;
    }
  }

  async updateSubscription(subscriptionId: string, updates: Partial<Stripe.SubscriptionUpdateParams>, _tenantId?: string): Promise<Stripe.Subscription> {
    try {
      const subscription = await this.stripe.subscriptions.update(subscriptionId, updates);

      // Update subscription in database
      await this.db.query(`
        UPDATE stripe_subscriptions 
        SET status = $1, updated_at = NOW()
        WHERE subscription_id = $2
      `, [subscription.status, subscriptionId]);

      return subscription;
    } catch (error) {
      console.error('Failed to update Stripe subscription:', error);
      throw error;
    }
  }

  async cancelSubscription(subscriptionId: string, _tenantId?: string): Promise<Stripe.Subscription> {
    try {
      const subscription = await this.stripe.subscriptions.cancel(subscriptionId);

      // Update subscription status in database
      await this.db.query(`
        UPDATE stripe_subscriptions 
        SET status = $1, canceled_at = NOW(), updated_at = NOW()
        WHERE subscription_id = $2
      `, [subscription.status, subscriptionId]);

      return subscription;
    } catch (error) {
      console.error('Failed to cancel Stripe subscription:', error);
      throw error;
    }
  }

  // Payment Methods
  async attachPaymentMethod(data: PaymentMethodData): Promise<Stripe.PaymentMethod> {
    try {
      const paymentMethod = await this.stripe.paymentMethods.attach(data.paymentMethodId, {
        customer: data.customerId,
      });

      return paymentMethod;
    } catch (error) {
      console.error('Failed to attach payment method:', error);
      throw error;
    }
  }

  async detachPaymentMethod(paymentMethodId: string, _tenantId?: string): Promise<Stripe.PaymentMethod> {
    try {
      const paymentMethod = await this.stripe.paymentMethods.detach(paymentMethodId);
      return paymentMethod;
    } catch (error) {
      console.error('Failed to detach payment method:', error);
      throw error;
    }
  }

  // Invoices
  async createInvoice(data: InvoiceData): Promise<Stripe.Invoice> {
    try {
      const invoice = await this.stripe.invoices.create({
        customer: data.customerId,
        currency: data.currency,
        description: data.description,
        metadata: {
          ...data.metadata,
          tenant_id: data.tenantId,
        },
      });

      // Add invoice item
      await this.stripe.invoiceItems.create({
        customer: data.customerId,
        amount: data.amount,
        currency: data.currency,
        invoice: invoice.id,
        description: data.description,
      });

      return invoice;
    } catch (error) {
      console.error('Failed to create Stripe invoice:', error);
      throw error;
    }
  }

  async finalizeInvoice(invoiceId: string, _tenantId?: string): Promise<Stripe.Invoice> {
    try {
      const invoice = await this.stripe.invoices.finalizeInvoice(invoiceId);
      return invoice;
    } catch (error) {
      console.error('Failed to finalize Stripe invoice:', error);
      throw error;
    }
  }

  // Webhook handling
  async constructWebhookEvent(payload: string | Buffer, signature: string): Promise<Stripe.Event> {
    try {
      return this.stripe.webhooks.constructEvent(payload, signature, this.config.webhookSecret);
    } catch (error) {
      console.error('Failed to construct webhook event:', error);
      throw error;
    }
  }

  async handleWebhookEvent(event: Stripe.Event): Promise<void> {
    try {
      switch (event.type) {
        case 'customer.subscription.created':
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted':
          await this.handleSubscriptionEvent(event);
          break;
        case 'invoice.payment_succeeded':
        case 'invoice.payment_failed':
          await this.handleInvoiceEvent(event);
          break;
        case 'payment_method.attached':
        case 'payment_method.detached':
          await this.handlePaymentMethodEvent(event);
          break;
        default:
          console.log(`Unhandled event type: ${event.type}`);
      }
    } catch (error) {
      console.error('Failed to handle webhook event:', error);
      throw error;
    }
  }

  private async handleSubscriptionEvent(event: Stripe.Event): Promise<void> {
    const subscription = event.data.object as Stripe.Subscription;
    
    try {
      await this.db.query(`
        INSERT INTO stripe_subscriptions (
          subscription_id, customer_id, price_id, status, 
          current_period_start, current_period_end, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
        ON CONFLICT (subscription_id) DO UPDATE SET
          status = EXCLUDED.status,
          current_period_start = EXCLUDED.current_period_start,
          current_period_end = EXCLUDED.current_period_end,
          updated_at = NOW()
      `, [
        subscription.id,
        subscription.customer,
        subscription.items.data[0]?.price?.id,
        subscription.status,
        new Date((subscription as any).current_period_start * 1000),
        new Date((subscription as any).current_period_end * 1000),
      ]);
    } catch (error) {
      console.error('Failed to handle subscription webhook:', error);
      throw error;
    }
  }

  private async handleInvoiceEvent(event: Stripe.Event): Promise<void> {
    const invoice = event.data.object as Stripe.Invoice;
    
    try {
      // Store invoice event
      await this.db.query(`
        INSERT INTO stripe_invoice_events (
          event_id, invoice_id, customer_id, event_type, 
          amount_paid, amount_due, status, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
        ON CONFLICT (event_id) DO NOTHING
      `, [
        event.id,
        invoice.id,
        invoice.customer,
        event.type,
        invoice.amount_paid || 0,
        invoice.amount_due || 0,
        invoice.status,
      ]);
    } catch (error) {
      console.error('Failed to handle invoice webhook:', error);
      throw error;
    }
  }

  private async handlePaymentMethodEvent(event: Stripe.Event): Promise<void> {
    const paymentMethod = event.data.object as Stripe.PaymentMethod;
    
    try {
      console.log(`Payment method ${event.type}:`, paymentMethod.id);
    } catch (error) {
      console.error('Failed to handle payment method webhook:', error);
      throw error;
    }
  }

  // Utility methods
  async getCustomer(customerId: string): Promise<Stripe.Customer> {
    return await this.stripe.customers.retrieve(customerId) as Stripe.Customer;
  }

  async getSubscription(subscriptionId: string): Promise<Stripe.Subscription> {
    return await this.stripe.subscriptions.retrieve(subscriptionId);
  }

  async getInvoice(invoiceId: string): Promise<Stripe.Invoice> {
    return await this.stripe.invoices.retrieve(invoiceId);
  }

  async listCustomers(params?: Stripe.CustomerListParams): Promise<Stripe.ApiList<Stripe.Customer>> {
    return await this.stripe.customers.list(params);
  }

  async listSubscriptions(params?: Stripe.SubscriptionListParams): Promise<Stripe.ApiList<Stripe.Subscription>> {
    return await this.stripe.subscriptions.list(params);
  }

  // Price and Product methods
  async createPrice(params: Stripe.PriceCreateParams): Promise<Stripe.Price> {
    return await this.stripe.prices.create(params);
  }

  async createProduct(params: Stripe.ProductCreateParams): Promise<Stripe.Product> {
    return await this.stripe.products.create(params);
  }

  async listPrices(params?: Stripe.PriceListParams): Promise<Stripe.ApiList<Stripe.Price>> {
    return await this.stripe.prices.list(params);
  }

  async listProducts(params?: Stripe.ProductListParams): Promise<Stripe.ApiList<Stripe.Product>> {
    return await this.stripe.products.list(params);
  }
}