import { DatabaseService } from '../../database/DatabaseService';
import { Subscription, UsageMetric, MonthlyUsageRollup, BillingEvent } from '../models/Subscription';

export class SubscriptionRepository {
  private db: DatabaseService;

  constructor(db: DatabaseService) {
    this.db = db;
  }

  async createSubscription(subscription: Omit<Subscription, 'id' | 'createdAt' | 'updatedAt'>): Promise<Subscription> {
    const query = `
      INSERT INTO subscriptions (
        customer_id, plan_tier, status, billing_cycle, monthly_price, annual_price,
        features, limits, start_date, end_date, trial_end_date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
    `;

    const values = [
      subscription.customerId,
      subscription.planTier,
      subscription.status,
      subscription.billingCycle,
      subscription.monthlyPrice,
      subscription.annualPrice,
      JSON.stringify(subscription.features),
      JSON.stringify(subscription.limits),
      subscription.startDate,
      subscription.endDate,
      subscription.trialEndDate
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToSubscription(result.rows[0]);
  }

  async getSubscriptionById(id: string): Promise<Subscription | null> {
    const query = 'SELECT * FROM subscriptions WHERE id = $1';
    const result = await this.db.query(query, [id]);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToSubscription(result.rows[0]);
  }

  async getSubscriptionsByCustomerId(customerId: string): Promise<Subscription[]> {
    const query = 'SELECT * FROM subscriptions WHERE customer_id = $1 ORDER BY created_at DESC';
    const result = await this.db.query(query, [customerId]);
    
    return result.rows.map((row: any) => this.mapRowToSubscription(row));
  }

  async getActiveSubscriptionByCustomerId(customerId: string): Promise<Subscription | null> {
    const query = `
      SELECT * FROM subscriptions 
      WHERE customer_id = $1 AND status = 'active' 
      ORDER BY created_at DESC 
      LIMIT 1
    `;
    const result = await this.db.query(query, [customerId]);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToSubscription(result.rows[0]);
  }

  async updateSubscription(id: string, updates: Partial<Subscription>): Promise<Subscription | null> {
    const setClause: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    Object.entries(updates).forEach(([key, value]) => {
      if (key === 'id' || key === 'createdAt') return; // Skip immutable fields
      
      const columnName = this.camelToSnake(key);
      if (key === 'features' || key === 'limits') {
        setClause.push(`${columnName} = $${paramIndex}`);
        values.push(JSON.stringify(value));
      } else {
        setClause.push(`${columnName} = $${paramIndex}`);
        values.push(value);
      }
      paramIndex++;
    });

    if (setClause.length === 0) {
      return this.getSubscriptionById(id);
    }

    const query = `
      UPDATE subscriptions 
      SET ${setClause.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING *
    `;
    values.push(id);

    const result = await this.db.query(query, values);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.mapRowToSubscription(result.rows[0]);
  }

  async recordUsageMetric(metric: Omit<UsageMetric, 'id'>): Promise<UsageMetric> {
    const query = `
      INSERT INTO usage_metrics (subscription_id, customer_id, metric_type, metric_value, timestamp, metadata)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `;

    const values = [
      metric.subscriptionId,
      metric.customerId,
      metric.metricType,
      metric.metricValue,
      metric.timestamp,
      JSON.stringify(metric.metadata)
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToUsageMetric(result.rows[0]);
  }

  async getUsageMetrics(subscriptionId: string, metricType?: string, fromDate?: Date, toDate?: Date): Promise<UsageMetric[]> {
    let query = 'SELECT * FROM usage_metrics WHERE subscription_id = $1';
    const values: any[] = [subscriptionId];
    let paramIndex = 2;

    if (metricType) {
      query += ` AND metric_type = $${paramIndex}`;
      values.push(metricType);
      paramIndex++;
    }

    if (fromDate) {
      query += ` AND timestamp >= $${paramIndex}`;
      values.push(fromDate);
      paramIndex++;
    }

    if (toDate) {
      query += ` AND timestamp <= $${paramIndex}`;
      values.push(toDate);
      paramIndex++;
    }

    query += ' ORDER BY timestamp DESC';

    const result = await this.db.query(query, values);
    return result.rows.map((row: any) => this.mapRowToUsageMetric(row));
  }

  async getCurrentUsageForPeriod(subscriptionId: string, metricType: string, fromDate: Date, toDate: Date): Promise<number> {
    const query = `
      SELECT COALESCE(SUM(metric_value), 0) as total_usage
      FROM usage_metrics 
      WHERE subscription_id = $1 AND metric_type = $2 AND timestamp BETWEEN $3 AND $4
    `;

    const result = await this.db.query(query, [subscriptionId, metricType, fromDate, toDate]);
    return parseInt(result.rows[0].total_usage);
  }

  async upsertMonthlyRollup(rollup: Omit<MonthlyUsageRollup, 'id' | 'createdAt' | 'updatedAt'>): Promise<MonthlyUsageRollup> {
    const query = `
      INSERT INTO monthly_usage_rollups (
        subscription_id, customer_id, year, month, metric_type, 
        total_usage, peak_usage, average_usage, usage_limit, overage_amount
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (subscription_id, year, month, metric_type)
      DO UPDATE SET
        total_usage = EXCLUDED.total_usage,
        peak_usage = EXCLUDED.peak_usage,
        average_usage = EXCLUDED.average_usage,
        usage_limit = EXCLUDED.usage_limit,
        overage_amount = EXCLUDED.overage_amount,
        updated_at = NOW()
      RETURNING *
    `;

    const values = [
      rollup.subscriptionId,
      rollup.customerId,
      rollup.year,
      rollup.month,
      rollup.metricType,
      rollup.totalUsage,
      rollup.peakUsage,
      rollup.averageUsage,
      rollup.usageLimit,
      rollup.overageAmount
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToMonthlyRollup(result.rows[0]);
  }

  async getMonthlyRollups(subscriptionId: string, year?: number, month?: number): Promise<MonthlyUsageRollup[]> {
    let query = 'SELECT * FROM monthly_usage_rollups WHERE subscription_id = $1';
    const values: any[] = [subscriptionId];
    let paramIndex = 2;

    if (year) {
      query += ` AND year = $${paramIndex}`;
      values.push(year);
      paramIndex++;
    }

    if (month) {
      query += ` AND month = $${paramIndex}`;
      values.push(month);
      paramIndex++;
    }

    query += ' ORDER BY year DESC, month DESC, metric_type';

    const result = await this.db.query(query, values);
    return result.rows.map((row: any) => this.mapRowToMonthlyRollup(row));
  }

  async createBillingEvent(event: Omit<BillingEvent, 'id' | 'createdAt'>): Promise<BillingEvent> {
    const query = `
      INSERT INTO billing_events (
        subscription_id, customer_id, event_type, amount, currency, description,
        billing_period_start, billing_period_end, processed_at, status, 
        external_invoice_id, metadata
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
    `;

    const values = [
      event.subscriptionId,
      event.customerId,
      event.eventType,
      event.amount,
      event.currency,
      event.description,
      event.billingPeriodStart,
      event.billingPeriodEnd,
      event.processedAt,
      event.status,
      event.externalInvoiceId,
      JSON.stringify(event.metadata)
    ];

    const result = await this.db.query(query, values);
    return this.mapRowToBillingEvent(result.rows[0]);
  }

  private mapRowToSubscription(row: any): Subscription {
    return {
      id: row.id,
      customerId: row.customer_id,
      planTier: row.plan_tier,
      status: row.status,
      billingCycle: row.billing_cycle,
      monthlyPrice: parseFloat(row.monthly_price),
      annualPrice: row.annual_price ? parseFloat(row.annual_price) : undefined,
      features: row.features,
      limits: row.limits,
      startDate: new Date(row.start_date),
      endDate: row.end_date ? new Date(row.end_date) : undefined,
      trialEndDate: row.trial_end_date ? new Date(row.trial_end_date) : undefined,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at)
    };
  }

  private mapRowToUsageMetric(row: any): UsageMetric {
    return {
      id: row.id,
      subscriptionId: row.subscription_id,
      customerId: row.customer_id,
      metricType: row.metric_type,
      metricValue: parseInt(row.metric_value),
      timestamp: new Date(row.timestamp),
      metadata: row.metadata
    };
  }

  private mapRowToMonthlyRollup(row: any): MonthlyUsageRollup {
    return {
      id: row.id,
      subscriptionId: row.subscription_id,
      customerId: row.customer_id,
      year: row.year,
      month: row.month,
      metricType: row.metric_type,
      totalUsage: parseInt(row.total_usage),
      peakUsage: parseInt(row.peak_usage),
      averageUsage: parseFloat(row.average_usage),
      usageLimit: row.usage_limit ? parseInt(row.usage_limit) : undefined,
      overageAmount: parseInt(row.overage_amount),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at)
    };
  }

  private mapRowToBillingEvent(row: any): BillingEvent {
    return {
      id: row.id,
      subscriptionId: row.subscription_id,
      customerId: row.customer_id,
      eventType: row.event_type,
      amount: parseFloat(row.amount),
      currency: row.currency,
      description: row.description,
      billingPeriodStart: row.billing_period_start ? new Date(row.billing_period_start) : undefined,
      billingPeriodEnd: row.billing_period_end ? new Date(row.billing_period_end) : undefined,
      processedAt: row.processed_at ? new Date(row.processed_at) : undefined,
      status: row.status,
      externalInvoiceId: row.external_invoice_id,
      metadata: row.metadata,
      createdAt: new Date(row.created_at)
    };
  }

  private camelToSnake(str: string): string {
    return str.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
  }
}