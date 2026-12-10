import { Pool } from 'pg';
import { z } from 'zod';
import pino from 'pino';

const logger = pino({ level: 'info' });

// Schemas
export const LicenseTierSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  monthly_price_usd: z.number(),
  annual_price_usd: z.number(),
  limits_json: z.record(z.any()),
  features_json: z.record(z.any()),
  stripe_monthly_price_id: z.string().nullable(),
  stripe_annual_price_id: z.string().nullable(),
  active: z.boolean(),
  created_at: z.date(),
  updated_at: z.date(),
});

export const SubscriptionSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  tier_id: z.string().uuid(),
  status: z.enum(['active', 'canceled', 'past_due', 'unpaid', 'trialing']),
  billing_cycle: z.enum(['monthly', 'annual']),
  current_period_start: z.date(),
  current_period_end: z.date(),
  stripe_customer_id: z.string().nullable(),
  stripe_subscription_id: z.string().nullable(),
  stripe_checkout_session_id: z.string().nullable(),
  cancel_at_period_end: z.boolean(),
  canceled_at: z.date().nullable(),
  trial_start: z.date().nullable(),
  trial_end: z.date().nullable(),
  created_at: z.date(),
  updated_at: z.date(),
});

export const UsageEventSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  metric: z.enum(['users_active_count', 'integrations_active_count', 'api_calls', 'monte_carlo_runs']),
  value: z.number().int().positive(),
  occurred_at: z.date(),
  source: z.string(),
  meta: z.record(z.any()),
  created_at: z.date(),
});

export const MonthlyUsageSchema = z.object({
  id: z.string().uuid(),
  tenant_id: z.string().uuid(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
  metric: z.string(),
  total_value: z.number().int(),
  peak_value: z.number().int(),
  created_at: z.date(),
  updated_at: z.date(),
});

export type LicenseTier = z.infer<typeof LicenseTierSchema>;
export type Subscription = z.infer<typeof SubscriptionSchema>;
export type UsageEvent = z.infer<typeof UsageEventSchema>;
export type MonthlyUsage = z.infer<typeof MonthlyUsageSchema>;

export interface EnforcementResult {
  allowed: boolean;
  reason?: string;
  current_usage?: number;
  limit?: number;
}

export class LicensingService {
  private db: Pool;

  constructor(dbConfig?: any) {
    this.db = new Pool(dbConfig || {
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432'),
      database: process.env.DB_NAME || 'aegis',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || 'password',
    });
  }

  async getLicenseTiers(): Promise<LicenseTier[]> {
    const result = await this.db.query(
      'SELECT * FROM license_tiers WHERE active = true ORDER BY monthly_price_usd ASC'
    );
    return result.rows.map(row => ({
      ...row,
      limits_json: row.limits_json,
      features_json: row.features_json,
    }));
  }

  async getLicenseTier(id: string): Promise<LicenseTier | null> {
    const result = await this.db.query(
      'SELECT * FROM license_tiers WHERE id = $1 AND active = true',
      [id]
    );
    if (result.rows.length === 0) return null;
    
    const row = result.rows[0];
    return {
      ...row,
      limits_json: row.limits_json,
      features_json: row.features_json,
    };
  }

  async getSubscription(tenantId: string): Promise<Subscription | null> {
    const result = await this.db.query(
      'SELECT * FROM subscriptions WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 1',
      [tenantId]
    );
    if (result.rows.length === 0) return null;
    return result.rows[0];
  }

  async createSubscription(subscription: Omit<Subscription, 'id' | 'created_at' | 'updated_at'>): Promise<Subscription> {
    const result = await this.db.query(`
      INSERT INTO subscriptions (
        tenant_id, tier_id, status, billing_cycle, current_period_start, current_period_end,
        stripe_customer_id, stripe_subscription_id, stripe_checkout_session_id,
        cancel_at_period_end, canceled_at, trial_start, trial_end
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *
    `, [
      subscription.tenant_id,
      subscription.tier_id,
      subscription.status,
      subscription.billing_cycle,
      subscription.current_period_start,
      subscription.current_period_end,
      subscription.stripe_customer_id,
      subscription.stripe_subscription_id,
      subscription.stripe_checkout_session_id,
      subscription.cancel_at_period_end,
      subscription.canceled_at,
      subscription.trial_start,
      subscription.trial_end,
    ]);
    return result.rows[0];
  }

  async updateSubscription(id: string, updates: Partial<Subscription>): Promise<Subscription | null> {
    const setClause = Object.keys(updates)
      .filter(key => key !== 'id' && key !== 'created_at')
      .map((key, index) => `${key} = $${index + 2}`)
      .join(', ');
    
    if (!setClause) return null;

    const values = [id, ...Object.keys(updates)
      .filter(key => key !== 'id' && key !== 'created_at')
      .map(key => (updates as any)[key])];

    const result = await this.db.query(`
      UPDATE subscriptions 
      SET ${setClause}, updated_at = NOW()
      WHERE id = $1 
      RETURNING *
    `, values);

    return result.rows.length > 0 ? result.rows[0] : null;
  }

  async recordUsageEvent(event: Omit<UsageEvent, 'id' | 'created_at'>): Promise<UsageEvent> {
    const result = await this.db.query(`
      INSERT INTO usage_events (tenant_id, metric, value, occurred_at, source, meta)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `, [
      event.tenant_id,
      event.metric,
      event.value,
      event.occurred_at,
      event.source,
      JSON.stringify(event.meta),
    ]);
    return {
      ...result.rows[0],
      meta: result.rows[0].meta,
    };
  }

  async getCurrentUsage(tenantId: string, metric: string, periodStart?: Date): Promise<number> {
    const startDate = periodStart || new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const endDate = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0, 23, 59, 59);

    const result = await this.db.query(`
      SELECT 
        CASE 
          WHEN $3 IN ('users_active_count', 'integrations_active_count') THEN MAX(value)
          ELSE SUM(value)
        END as usage_value
      FROM usage_events 
      WHERE tenant_id = $1 
        AND metric = $3
        AND occurred_at >= $2 
        AND occurred_at <= $4
    `, [tenantId, startDate, metric, endDate]);

    return result.rows[0]?.usage_value || 0;
  }

  async enforceTierLimit(tenantId: string, feature: string): Promise<EnforcementResult> {
    try {
      // Get current subscription
      const subscription = await this.getSubscription(tenantId);
      if (!subscription) {
        return { allowed: false, reason: 'No active subscription found' };
      }

      // Get tier limits
      const tier = await this.getLicenseTier(subscription.tier_id);
      if (!tier) {
        return { allowed: false, reason: 'Invalid license tier' };
      }

      // Check feature access
      if (!tier.features_json[feature]) {
        return { 
          allowed: false, 
          reason: `Feature '${feature}' not available in ${tier.name} tier` 
        };
      }

      // Check usage limits for metrics
      const metricMap: Record<string, string> = {
        'users': 'users_active_count',
        'integrations': 'integrations_active_count',
        'api_calls': 'api_calls',
        'monte_carlo': 'monte_carlo_runs',
      };

      const metric = metricMap[feature];
      if (metric) {
        const limit = tier.limits_json[metric];
        
        // -1 means unlimited
        if (limit === -1) {
          return { allowed: true };
        }

        const currentUsage = await this.getCurrentUsage(
          tenantId, 
          metric, 
          subscription.current_period_start
        );

        if (currentUsage >= limit) {
          return {
            allowed: false,
            reason: `${feature} limit exceeded`,
            current_usage: currentUsage,
            limit: limit,
          };
        }

        return {
          allowed: true,
          current_usage: currentUsage,
          limit: limit,
        };
      }

      // Feature is available and no usage limits apply
      return { allowed: true };
    } catch (error: any) {
      logger.error('Error enforcing tier limit', { error: error.message, tenantId, feature });
      return { allowed: false, reason: 'Internal error checking limits' };
    }
  }

  async generateMonthlyUsageReport(year: number, month: number): Promise<void> {
    logger.info('Generating monthly usage report', { year, month });

    try {
      // Get all active tenants
      const tenantsResult = await this.db.query(`
        SELECT DISTINCT tenant_id FROM subscriptions WHERE status = 'active'
      `);

      const metrics = ['users_active_count', 'integrations_active_count', 'api_calls', 'monte_carlo_runs'];

      for (const tenant of tenantsResult.rows) {
        const tenantId = tenant.tenant_id;

        for (const metric of metrics) {
          // Calculate usage for the month
          const startDate = new Date(year, month - 1, 1);
          const endDate = new Date(year, month, 0, 23, 59, 59);

          let totalValue = 0;
          let peakValue = 0;

          if (metric === 'users_active_count' || metric === 'integrations_active_count') {
            // For count metrics, use peak value
            const result = await this.db.query(`
              SELECT MAX(value) as peak_value, AVG(value) as avg_value
              FROM usage_events 
              WHERE tenant_id = $1 AND metric = $2 
                AND occurred_at >= $3 AND occurred_at <= $4
            `, [tenantId, metric, startDate, endDate]);
            
            peakValue = result.rows[0]?.peak_value || 0;
            totalValue = Math.round(result.rows[0]?.avg_value || 0);
          } else {
            // For cumulative metrics, use sum
            const result = await this.db.query(`
              SELECT SUM(value) as total_value, MAX(value) as peak_value
              FROM usage_events 
              WHERE tenant_id = $1 AND metric = $2 
                AND occurred_at >= $3 AND occurred_at <= $4
            `, [tenantId, metric, startDate, endDate]);
            
            totalValue = result.rows[0]?.total_value || 0;
            peakValue = result.rows[0]?.peak_value || 0;
          }

          // Insert or update monthly usage
          await this.db.query(`
            INSERT INTO monthly_usage (tenant_id, year, month, metric, total_value, peak_value)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (tenant_id, year, month, metric)
            DO UPDATE SET 
              total_value = EXCLUDED.total_value,
              peak_value = EXCLUDED.peak_value,
              updated_at = NOW()
          `, [tenantId, year, month, metric, totalValue, peakValue]);
        }
      }

      logger.info('Monthly usage report generated successfully', { year, month });
    } catch (error: any) {
      logger.error('Error generating monthly usage report', { error: error.message, year, month });
      throw error;
    }
  }

  async getSubscriptionWithTier(tenantId: string): Promise<(Subscription & { tier: LicenseTier }) | null> {
    const result = await this.db.query(`
      SELECT 
        s.*,
        t.name as tier_name,
        t.monthly_price_usd,
        t.annual_price_usd,
        t.limits_json,
        t.features_json
      FROM subscriptions s
      JOIN license_tiers t ON s.tier_id = t.id
      WHERE s.tenant_id = $1 
      ORDER BY s.created_at DESC 
      LIMIT 1
    `, [tenantId]);

    if (result.rows.length === 0) return null;

    const row = result.rows[0];
    return {
      ...row,
      tier: {
        id: row.tier_id,
        name: row.tier_name,
        monthly_price_usd: row.monthly_price_usd,
        annual_price_usd: row.annual_price_usd,
        limits_json: row.limits_json,
        features_json: row.features_json,
        stripe_monthly_price_id: null,
        stripe_annual_price_id: null,
        active: true,
        created_at: new Date(),
        updated_at: new Date(),
      },
    };
  }

  async close(): Promise<void> {
    await this.db.end();
  }
}

export default LicensingService;