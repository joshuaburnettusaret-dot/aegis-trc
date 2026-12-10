import { DatabaseService } from '../database/DatabaseService';
import { SubscriptionRepository } from './repositories/SubscriptionRepository';
import { UsageCache } from './cache/UsageCache';
import { UsageAggregator } from './aggregators/UsageAggregator';
import { 
  Subscription, 
  UsageMetric, 
  UsageQuota, 
  SubscriptionUsage, 
  MonthlyUsageRollup 
} from './models/Subscription';

export interface UsageCheckResult {
  allowed: boolean;
  currentUsage: number;
  limit: number;
  overageAllowed: boolean;
  resetDate: Date;
  message?: string;
}

export class LicensingService {
  private repository: SubscriptionRepository;
  private cache: UsageCache;
  private aggregator: UsageAggregator;
  private initialized = false;

  constructor(private db: DatabaseService) {
    this.repository = new SubscriptionRepository(db);
    this.cache = new UsageCache();
    this.aggregator = new UsageAggregator(this.repository, this.cache);
  }

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    // Test database connection
    const isHealthy = await this.db.healthCheck();
    if (!isHealthy) {
      throw new Error('Database connection failed');
    }

    // Start background aggregation
    this.aggregator.startBackgroundAggregation();
    
    this.initialized = true;
    console.log('LicensingService initialized successfully');
  }

  async shutdown(): Promise<void> {
    this.aggregator.stopBackgroundAggregation();
    this.cache.destroy();
    await this.db.close();
    this.initialized = false;
    console.log('LicensingService shut down');
  }

  // Subscription Management
  async createSubscription(subscription: Omit<Subscription, 'id' | 'createdAt' | 'updatedAt'>): Promise<Subscription> {
    const newSubscription = await this.repository.createSubscription(subscription);
    this.cache.invalidateSubscription(newSubscription.id);
    return newSubscription;
  }

  async getSubscription(subscriptionId: string): Promise<Subscription | null> {
    return this.repository.getSubscriptionById(subscriptionId);
  }

  async getCustomerSubscription(customerId: string): Promise<Subscription | null> {
    return this.repository.getActiveSubscriptionByCustomerId(customerId);
  }

  async updateSubscription(subscriptionId: string, updates: Partial<Subscription>): Promise<Subscription | null> {
    const updated = await this.repository.updateSubscription(subscriptionId, updates);
    if (updated) {
      this.cache.invalidateSubscription(subscriptionId);
    }
    return updated;
  }

  // Usage Tracking and Validation
  async recordUsage(
    customerId: string, 
    metricType: string, 
    value: number = 1,
    metadata: Record<string, any> = {}
  ): Promise<UsageMetric> {
    const subscription = await this.getCustomerSubscription(customerId);
    if (!subscription) {
      throw new Error(`No active subscription found for customer ${customerId}`);
    }

    // Record the usage metric
    const usageMetric = await this.repository.recordUsageMetric({
      subscriptionId: subscription.id,
      customerId,
      metricType,
      metricValue: value,
      timestamp: new Date(),
      metadata
    });

    // Update cache
    this.cache.incrementCurrentUsage(subscription.id, metricType, value);
    this.cache.invalidateUsageQuota(subscription.id, metricType);

    return usageMetric;
  }

  async checkUsageLimit(customerId: string, metricType: string): Promise<UsageCheckResult> {
    const subscription = await this.getCustomerSubscription(customerId);
    if (!subscription) {
      return {
        allowed: false,
        currentUsage: 0,
        limit: 0,
        overageAllowed: false,
        resetDate: new Date(),
        message: 'No active subscription found'
      };
    }

    // Check cache first
    const cachedQuota = this.cache.getUsageQuota(subscription.id, metricType);
    if (cachedQuota) {
      return {
        allowed: cachedQuota.current < cachedQuota.limit || cachedQuota.overageAllowed,
        currentUsage: cachedQuota.current,
        limit: cachedQuota.limit,
        overageAllowed: cachedQuota.overageAllowed,
        resetDate: cachedQuota.resetDate
      };
    }

    // Calculate current period usage
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    const currentUsage = await this.repository.getCurrentUsageForPeriod(
      subscription.id,
      metricType,
      startOfMonth,
      endOfMonth
    );

    const limit = subscription.limits[metricType] || 0;
    const overageAllowed = this.isOverageAllowed(subscription.planTier, metricType);

    // Cache the quota
    const quota: UsageQuota = {
      metricType,
      limit,
      current: currentUsage,
      resetDate: new Date(now.getFullYear(), now.getMonth() + 1, 1),
      overageAllowed
    };
    this.cache.setUsageQuota(subscription.id, metricType, quota);

    return {
      allowed: currentUsage < limit || overageAllowed,
      currentUsage,
      limit,
      overageAllowed,
      resetDate: quota.resetDate
    };
  }

  async getSubscriptionUsage(subscriptionId: string): Promise<SubscriptionUsage | null> {
    // Check cache first
    const cached = this.cache.getSubscriptionUsage(subscriptionId);
    if (cached) {
      return cached;
    }

    const subscription = await this.repository.getSubscriptionById(subscriptionId);
    if (!subscription) {
      return null;
    }

    // Get current month usage
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    // Get monthly rollups for the last 6 months
    const rollups = await this.repository.getMonthlyRollups(subscriptionId);

    // Get recent usage (last 7 days)
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const recentUsage = await this.repository.getUsageMetrics(subscriptionId, undefined, sevenDaysAgo);

    // Build usage quotas
    const quotas: UsageQuota[] = [];
    const startOfMonth = new Date(currentYear, currentMonth - 1, 1);
    const endOfMonth = new Date(currentYear, currentMonth, 0, 23, 59, 59, 999);

    for (const [metricType, limit] of Object.entries(subscription.limits)) {
      if (limit === -1) continue; // Unlimited

      const currentUsage = await this.repository.getCurrentUsageForPeriod(
        subscriptionId,
        metricType,
        startOfMonth,
        endOfMonth
      );

      quotas.push({
        metricType,
        limit: limit as number,
        current: currentUsage,
        resetDate: new Date(currentYear, currentMonth, 1),
        overageAllowed: this.isOverageAllowed(subscription.planTier, metricType)
      });
    }

    const subscriptionUsage: SubscriptionUsage = {
      subscription,
      quotas,
      monthlyRollup: rollups,
      recentUsage
    };

    // Cache the result
    this.cache.setSubscriptionUsage(subscriptionId, subscriptionUsage);

    return subscriptionUsage;
  }

  // Aggregation and Reporting
  async generateMonthlyReport(subscriptionId: string, year: number, month: number): Promise<MonthlyUsageRollup[]> {
    // Force aggregation for the specified period
    await this.aggregator.aggregateSubscriptionUsage(subscriptionId, year, month);
    
    // Return the aggregated data
    return this.repository.getMonthlyRollups(subscriptionId, year, month);
  }

  async getUsageTrends(
    subscriptionId: string, 
    months: number = 6
  ): Promise<Map<string, MonthlyUsageRollup[]>> {
    const now = new Date();
    const toYear = now.getFullYear();
    const toMonth = now.getMonth() + 1;
    
    // Calculate from date
    const fromDate = new Date(now.getFullYear(), now.getMonth() - months + 1, 1);
    const fromYear = fromDate.getFullYear();
    const fromMonth = fromDate.getMonth() + 1;

    return this.aggregator.getUsageTrends(subscriptionId, fromYear, fromMonth, toYear, toMonth);
  }

  // Billing Integration
  async calculateOverageCharges(subscriptionId: string, year: number, month: number): Promise<number> {
    const rollups = await this.repository.getMonthlyRollups(subscriptionId, year, month);
    
    let totalOverageCharges = 0;
    
    for (const rollup of rollups) {
      if (rollup.overageAmount > 0) {
        const overageRate = this.getOverageRate(rollup.metricType);
        totalOverageCharges += rollup.overageAmount * overageRate;
      }
    }
    
    return totalOverageCharges;
  }

  // Cache Management
  invalidateCache(subscriptionId?: string): void {
    if (subscriptionId) {
      this.cache.invalidateSubscription(subscriptionId);
    } else {
      this.cache.clear();
    }
  }

  getCacheStats(): { size: number; expired: number } {
    return this.cache.getStats();
  }

  // Helper Methods
  private isOverageAllowed(planTier: string, metricType: string): boolean {
    // Enterprise and above plans allow overage for most metrics
    const enterprisePlans = ['Enterprise', 'Enterprise+ (Managed)'];
    
    if (enterprisePlans.includes(planTier)) {
      // Allow overage for usage-based metrics, but not for user limits
      return !['users', 'storage_gb'].includes(metricType);
    }
    
    return false;
  }

  private getOverageRate(metricType: string): number {
    // Define overage rates per metric type
    const rates: Record<string, number> = {
      'api_calls': 0.001, // $0.001 per API call
      'storage_gb': 2.00, // $2.00 per GB
      'assessments': 5.00, // $5.00 per assessment
      'users': 25.00 // $25.00 per additional user
    };
    
    return rates[metricType] || 0;
  }
}