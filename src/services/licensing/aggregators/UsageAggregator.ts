import { SubscriptionRepository } from '../repositories/SubscriptionRepository';
import { UsageCache } from '../cache/UsageCache';
import { MonthlyUsageRollup, UsageMetric } from '../models/Subscription';

export interface AggregationResult {
  subscriptionId: string;
  customerId: string;
  year: number;
  month: number;
  metricType: string;
  totalUsage: number;
  peakUsage: number;
  averageUsage: number;
  usageLimit?: number;
  overageAmount: number;
}

export class UsageAggregator {
  private repository: SubscriptionRepository;
  private cache: UsageCache;
  private aggregationInterval: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(repository: SubscriptionRepository, cache: UsageCache) {
    this.repository = repository;
    this.cache = cache;
  }

  // Start background aggregation (runs every hour)
  startBackgroundAggregation(): void {
    if (this.isRunning) {
      console.log('Usage aggregator is already running');
      return;
    }

    this.isRunning = true;
    console.log('Starting usage aggregator background process');

    // Run immediately
    this.runAggregation().catch(error => {
      console.error('Initial aggregation failed:', error);
    });

    // Then run every hour
    this.aggregationInterval = setInterval(async () => {
      try {
        await this.runAggregation();
      } catch (error) {
        console.error('Background aggregation failed:', error);
      }
    }, 60 * 60 * 1000); // 1 hour
  }

  stopBackgroundAggregation(): void {
    if (this.aggregationInterval) {
      clearInterval(this.aggregationInterval);
      this.aggregationInterval = null;
    }
    this.isRunning = false;
    console.log('Stopped usage aggregator background process');
  }

  // Manual aggregation for specific subscription and period
  async aggregateSubscriptionUsage(
    subscriptionId: string,
    year: number,
    month: number
  ): Promise<AggregationResult[]> {
    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0, 23, 59, 59, 999);

    console.log(`Aggregating usage for subscription ${subscriptionId} for ${year}-${month.toString().padStart(2, '0')}`);

    // Get subscription details for limits
    const subscription = await this.repository.getSubscriptionById(subscriptionId);
    if (!subscription) {
      throw new Error(`Subscription ${subscriptionId} not found`);
    }

    // Get all usage metrics for the period
    const usageMetrics = await this.repository.getUsageMetrics(
      subscriptionId,
      undefined,
      startDate,
      endDate
    );

    // Group by metric type
    const metricGroups = this.groupUsageByMetricType(usageMetrics);
    const results: AggregationResult[] = [];

    for (const [metricType, metrics] of metricGroups) {
      const aggregationResult = this.calculateAggregation(
        subscription.customerId,
        subscriptionId,
        year,
        month,
        metricType,
        metrics,
        subscription.limits[metricType]
      );

      // Save to database
      await this.repository.upsertMonthlyRollup({
        subscriptionId: aggregationResult.subscriptionId,
        customerId: aggregationResult.customerId,
        year: aggregationResult.year,
        month: aggregationResult.month,
        metricType: aggregationResult.metricType,
        totalUsage: aggregationResult.totalUsage,
        peakUsage: aggregationResult.peakUsage,
        averageUsage: aggregationResult.averageUsage,
        usageLimit: aggregationResult.usageLimit,
        overageAmount: aggregationResult.overageAmount
      });

      results.push(aggregationResult);
    }

    // Invalidate cache for this subscription
    this.cache.invalidateSubscription(subscriptionId);

    return results;
  }

  // Run aggregation for all active subscriptions for current and previous month
  private async runAggregation(): Promise<void> {
    console.log('Running usage aggregation...');

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    
    // Also aggregate previous month in case of late data
    const previousMonth = currentMonth === 1 ? 12 : currentMonth - 1;
    const previousYear = currentMonth === 1 ? currentYear - 1 : currentYear;

    try {
      // Get all active subscriptions
      const activeSubscriptions = await this.getActiveSubscriptions();
      
      console.log(`Found ${activeSubscriptions.length} active subscriptions to aggregate`);

      for (const subscription of activeSubscriptions) {
        try {
          // Aggregate current month
          await this.aggregateSubscriptionUsage(subscription.id, currentYear, currentMonth);
          
          // Aggregate previous month (in case of late data)
          await this.aggregateSubscriptionUsage(subscription.id, previousYear, previousMonth);
          
        } catch (error) {
          console.error(`Failed to aggregate subscription ${subscription.id}:`, error);
        }
      }

      console.log('Usage aggregation completed successfully');
    } catch (error) {
      console.error('Usage aggregation failed:', error);
      throw error;
    }
  }

  private async getActiveSubscriptions(): Promise<{ id: string; customerId: string }[]> {
    // This is a simplified query - in a real implementation, you'd want to get all active subscriptions
    // For now, we'll use a direct query to get active subscription IDs
    const query = `
      SELECT id, customer_id 
      FROM subscriptions 
      WHERE status = 'active' 
      ORDER BY created_at DESC
    `;
    
    const result = await this.repository['db'].query(query);
    return result.rows.map((row: any) => ({
      id: row.id,
      customerId: row.customer_id
    }));
  }

  private groupUsageByMetricType(metrics: UsageMetric[]): Map<string, UsageMetric[]> {
    const groups = new Map<string, UsageMetric[]>();
    
    for (const metric of metrics) {
      if (!groups.has(metric.metricType)) {
        groups.set(metric.metricType, []);
      }
      groups.get(metric.metricType)!.push(metric);
    }
    
    return groups;
  }

  private calculateAggregation(
    customerId: string,
    subscriptionId: string,
    year: number,
    month: number,
    metricType: string,
    metrics: UsageMetric[],
    usageLimit?: number
  ): AggregationResult {
    if (metrics.length === 0) {
      return {
        subscriptionId,
        customerId,
        year,
        month,
        metricType,
        totalUsage: 0,
        peakUsage: 0,
        averageUsage: 0,
        usageLimit,
        overageAmount: 0
      };
    }

    // Calculate aggregations
    const totalUsage = metrics.reduce((sum, metric) => sum + metric.metricValue, 0);
    const peakUsage = Math.max(...metrics.map(metric => metric.metricValue));
    const averageUsage = totalUsage / metrics.length;
    
    // Calculate overage
    let overageAmount = 0;
    if (usageLimit && usageLimit > 0 && totalUsage > usageLimit) {
      overageAmount = totalUsage - usageLimit;
    }

    return {
      subscriptionId,
      customerId,
      year,
      month,
      metricType,
      totalUsage,
      peakUsage,
      averageUsage,
      usageLimit,
      overageAmount
    };
  }

  // Get aggregated usage for reporting
  async getMonthlyUsageSummary(
    subscriptionId: string,
    year: number,
    month: number
  ): Promise<MonthlyUsageRollup[]> {
    return this.repository.getMonthlyRollups(subscriptionId, year, month);
  }

  // Get usage trends over multiple months
  async getUsageTrends(
    subscriptionId: string,
    fromYear: number,
    fromMonth: number,
    toYear: number,
    toMonth: number
  ): Promise<Map<string, MonthlyUsageRollup[]>> {
    const trends = new Map<string, MonthlyUsageRollup[]>();
    
    let currentYear = fromYear;
    let currentMonth = fromMonth;
    
    while (currentYear < toYear || (currentYear === toYear && currentMonth <= toMonth)) {
      const rollups = await this.repository.getMonthlyRollups(subscriptionId, currentYear, currentMonth);
      
      for (const rollup of rollups) {
        if (!trends.has(rollup.metricType)) {
          trends.set(rollup.metricType, []);
        }
        trends.get(rollup.metricType)!.push(rollup);
      }
      
      currentMonth++;
      if (currentMonth > 12) {
        currentMonth = 1;
        currentYear++;
      }
    }
    
    return trends;
  }
}