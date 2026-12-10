export interface LicenseTier {
  tier_id: string;
  name: string;
  monthly_price_usd?: number;
  annual_price_usd: number;
  user_limit: number | 'unlimited';
  integrations_allowed: number | 'unlimited' | 'api';
  api_access: boolean;
  monte_carlo_iterations: number | 'unlimited' | 'variable';
  crq_modeling: 'basic' | 'advanced' | 'embedded';
  dashboard_customization: 'limited' | 'full' | 'white_label';
  support_sla: 'standard' | 'priority' | 'premium' | 'dedicated_TAM' | 'partner_SLA';
  compliance_frameworks: 'view_only' | 'enabled' | 'managed';
  threat_correlation: boolean;
  multi_tenancy: boolean;
  notes: string;
}

export interface AddOn {
  name: string;
  price_per_user_month_usd?: number;
  price_per_pack_month_usd?: number;
  one_time_usd?: number;
  monthly_usd?: number;
  applicable_tiers: string[];
}

export interface Subscription {
  id: string;
  tenant_id: string;
  tier_id: string;
  status: 'active' | 'cancelled' | 'past_due' | 'trialing';
  billing_cycle: 'monthly' | 'annual';
  current_period_start: string;
  current_period_end: string;
  stripe_subscription_id?: string;
  add_ons: SubscriptionAddOn[];
  created_at: string;
  updated_at: string;
}

export interface SubscriptionAddOn {
  add_on_name: string;
  quantity: number;
  price_usd: number;
}

export interface UsageMetrics {
  tenant_id: string;
  period_start: string;
  period_end: string;
  user_count: number;
  api_calls: number;
  integrations_count: number;
  monte_carlo_runs: number;
  last_updated: string;
}

export interface FeatureFlags {
  api_access: boolean;
  monte_carlo_modeling: boolean;
  advanced_crq: boolean;
  threat_correlation: boolean;
  multi_tenancy: boolean;
  dashboard_customization: boolean;
  compliance_frameworks: boolean;
  white_label: boolean;
  dedicated_support: boolean;
}

export interface BillingWebhookEvent {
  type: 'subscription.created' | 'subscription.updated' | 'subscription.deleted' | 'invoice.payment_succeeded' | 'invoice.payment_failed';
  data: {
    subscription_id: string;
    tenant_id: string;
    status: string;
    tier_id?: string;
    current_period_start?: string;
    current_period_end?: string;
  };
}