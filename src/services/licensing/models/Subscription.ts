export interface Subscription {
  id: string;
  customerId: string;
  planTier: 'Essential' | 'Professional' | 'Enterprise' | 'Enterprise+ (Managed)' | 'OEM / Partner API';
  status: 'active' | 'suspended' | 'cancelled' | 'trial';
  billingCycle: 'monthly' | 'annual';
  monthlyPrice: number;
  annualPrice?: number;
  features: Record<string, any>;
  limits: Record<string, number>;
  startDate: Date;
  endDate?: Date;
  trialEndDate?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface UsageMetric {
  id: string;
  subscriptionId: string;
  customerId: string;
  metricType: string;
  metricValue: number;
  timestamp: Date;
  metadata: Record<string, any>;
}

export interface MonthlyUsageRollup {
  id: string;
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
  createdAt: Date;
  updatedAt: Date;
}

export interface BillingEvent {
  id: string;
  subscriptionId: string;
  customerId: string;
  eventType: 'subscription' | 'overage' | 'credit' | 'refund';
  amount: number;
  currency: string;
  description?: string;
  billingPeriodStart?: Date;
  billingPeriodEnd?: Date;
  processedAt?: Date;
  status: 'pending' | 'processed' | 'failed' | 'cancelled';
  externalInvoiceId?: string;
  metadata: Record<string, any>;
  createdAt: Date;
}

export interface UsageQuota {
  metricType: string;
  limit: number;
  current: number;
  resetDate: Date;
  overageAllowed: boolean;
  overageRate?: number;
}

export interface SubscriptionUsage {
  subscription: Subscription;
  quotas: UsageQuota[];
  monthlyRollup?: MonthlyUsageRollup[];
  recentUsage: UsageMetric[];
}