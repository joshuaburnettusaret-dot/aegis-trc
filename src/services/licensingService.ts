import { LicenseTier, AddOn, Subscription, UsageMetrics, FeatureFlags } from '@/types/licensing';
import { tenantService } from './tenantService';

export class LicensingService {
  private static instance: LicensingService;
  private licenseTiers: LicenseTier[] = [];
  private addOns: AddOn[] = [];
  private subscriptions: Map<string, Subscription> = new Map();
  private usageMetrics: Map<string, UsageMetrics> = new Map();

  static getInstance(): LicensingService {
    if (!LicensingService.instance) {
      LicensingService.instance = new LicensingService();
      LicensingService.instance.initializeData();
    }
    return LicensingService.instance;
  }

  private initializeData(): void {
    // Initialize license tiers
    this.licenseTiers = [
      {
        tier_id: 'essential',
        name: 'Essential',
        monthly_price_usd: 299,
        annual_price_usd: 3050,
        user_limit: 1,
        integrations_allowed: 1,
        api_access: false,
        monte_carlo_iterations: 0,
        crq_modeling: 'basic',
        dashboard_customization: 'limited',
        support_sla: 'standard',
        compliance_frameworks: 'view_only',
        threat_correlation: false,
        multi_tenancy: false,
        notes: 'Starter plan for single CISOs and small orgs needing basic CRQ visibility.'
      },
      {
        tier_id: 'professional',
        name: 'Professional',
        monthly_price_usd: 1250,
        annual_price_usd: 12750,
        user_limit: 5,
        integrations_allowed: 3,
        api_access: true,
        monte_carlo_iterations: 10000,
        crq_modeling: 'advanced',
        dashboard_customization: 'full',
        support_sla: 'priority',
        compliance_frameworks: 'enabled',
        threat_correlation: true,
        multi_tenancy: false,
        notes: 'Mid-market plan with automated quantification and advanced FAIR/CTEM models.'
      },
      {
        tier_id: 'enterprise',
        name: 'Enterprise',
        monthly_price_usd: 3500,
        annual_price_usd: 35700,
        user_limit: 25,
        integrations_allowed: 10,
        api_access: true,
        monte_carlo_iterations: 100000,
        crq_modeling: 'advanced',
        dashboard_customization: 'full',
        support_sla: 'premium',
        compliance_frameworks: 'enabled',
        threat_correlation: true,
        multi_tenancy: true,
        notes: 'Full CRQ automation, telemetry ingest, and role-based enterprise access.'
      },
      {
        tier_id: 'enterprise_plus',
        name: 'Enterprise+ (Managed)',
        monthly_price_usd: 7000,
        annual_price_usd: 71400,
        user_limit: 'unlimited',
        integrations_allowed: 'unlimited',
        api_access: true,
        monte_carlo_iterations: 'unlimited',
        crq_modeling: 'advanced',
        dashboard_customization: 'white_label',
        support_sla: 'dedicated_TAM',
        compliance_frameworks: 'managed',
        threat_correlation: true,
        multi_tenancy: true,
        notes: 'Managed analytics service with SOC2 evidence automation and white-label support.'
      },
      {
        tier_id: 'oem_partner',
        name: 'OEM / Partner API',
        annual_price_usd: 50000,
        user_limit: 'unlimited',
        integrations_allowed: 'api',
        api_access: true,
        monte_carlo_iterations: 'unlimited',
        crq_modeling: 'embedded',
        dashboard_customization: 'white_label',
        support_sla: 'partner_SLA',
        compliance_frameworks: 'managed',
        threat_correlation: true,
        multi_tenancy: true,
        notes: 'Partner API access for embedding Aegis TRC quant models and telemetry analytics.'
      }
    ];

    // Initialize add-ons
    this.addOns = [
      {
        name: 'Additional Users',
        price_per_user_month_usd: 50,
        applicable_tiers: ['essential', 'professional', 'enterprise']
      },
      {
        name: 'Integration Pack (3 connectors)',
        price_per_pack_month_usd: 250,
        applicable_tiers: ['professional', 'enterprise']
      },
      {
        name: 'Custom Model Build',
        one_time_usd: 1000,
        applicable_tiers: ['enterprise', 'enterprise_plus']
      },
      {
        name: 'Dedicated Analyst Support',
        monthly_usd: 1500,
        applicable_tiers: ['enterprise', 'enterprise_plus']
      }
    ];

    // Initialize mock subscription for current tenant
    const currentUser = tenantService.getCurrentUser();
    if (currentUser?.tenant_id) {
      this.subscriptions.set(currentUser.tenant_id, {
        id: 'sub_' + currentUser.tenant_id,
        tenant_id: currentUser.tenant_id,
        tier_id: 'professional', // Default to Professional for demo
        status: 'active',
        billing_cycle: 'monthly',
        current_period_start: new Date().toISOString(),
        current_period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        add_ons: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });

      // Initialize usage metrics
      this.usageMetrics.set(currentUser.tenant_id, {
        tenant_id: currentUser.tenant_id,
        period_start: new Date().toISOString(),
        period_end: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        user_count: 1,
        api_calls: 245,
        integrations_count: 2,
        monte_carlo_runs: 1250,
        last_updated: new Date().toISOString()
      });
    }
  }

  // Get all license tiers
  getLicenseTiers(): LicenseTier[] {
    return this.licenseTiers;
  }

  // Get license tier by ID
  getLicenseTier(tierId: string): LicenseTier | undefined {
    return this.licenseTiers.find(tier => tier.tier_id === tierId);
  }

  // Get current subscription for tenant
  getCurrentSubscription(tenantId?: string): Subscription | undefined {
    const currentUser = tenantService.getCurrentUser();
    const targetTenantId = tenantId || currentUser?.tenant_id;
    return targetTenantId ? this.subscriptions.get(targetTenantId) : undefined;
  }

  // Get current license tier for tenant
  getCurrentLicenseTier(tenantId?: string): LicenseTier | undefined {
    const subscription = this.getCurrentSubscription(tenantId);
    return subscription ? this.getLicenseTier(subscription.tier_id) : undefined;
  }

  // Get feature flags based on current license
  getFeatureFlags(tenantId?: string): FeatureFlags {
    const tier = this.getCurrentLicenseTier(tenantId);
    if (!tier) {
      // Default to most restrictive permissions
      return {
        api_access: false,
        monte_carlo_modeling: false,
        advanced_crq: false,
        threat_correlation: false,
        multi_tenancy: false,
        dashboard_customization: false,
        compliance_frameworks: false,
        white_label: false,
        dedicated_support: false
      };
    }

    return {
      api_access: tier.api_access,
      monte_carlo_modeling: typeof tier.monte_carlo_iterations === 'number' ? tier.monte_carlo_iterations > 0 : true,
      advanced_crq: tier.crq_modeling === 'advanced' || tier.crq_modeling === 'embedded',
      threat_correlation: tier.threat_correlation,
      multi_tenancy: tier.multi_tenancy,
      dashboard_customization: tier.dashboard_customization !== 'limited',
      compliance_frameworks: tier.compliance_frameworks !== 'view_only',
      white_label: tier.dashboard_customization === 'white_label',
      dedicated_support: tier.support_sla === 'dedicated_TAM' || tier.support_sla === 'premium'
    };
  }

  // Check if feature is allowed
  hasFeature(feature: keyof FeatureFlags, tenantId?: string): boolean {
    const flags = this.getFeatureFlags(tenantId);
    return flags[feature];
  }

  // Get usage metrics
  getUsageMetrics(tenantId?: string): UsageMetrics | undefined {
    const currentUser = tenantService.getCurrentUser();
    const targetTenantId = tenantId || currentUser?.tenant_id;
    return targetTenantId ? this.usageMetrics.get(targetTenantId) : undefined;
  }

  // Check usage limits
  checkUsageLimit(metric: 'users' | 'integrations' | 'api_calls' | 'monte_carlo', tenantId?: string): {
    current: number;
    limit: number | 'unlimited';
    exceeded: boolean;
  } {
    const tier = this.getCurrentLicenseTier(tenantId);
    const usage = this.getUsageMetrics(tenantId);

    if (!tier || !usage) {
      return { current: 0, limit: 0, exceeded: true };
    }

    let current = 0;
    let limit: number | 'unlimited' = 0;

    switch (metric) {
      case 'users':
        current = usage.user_count;
        limit = tier.user_limit;
        break;
      case 'integrations':
        current = usage.integrations_count;
        limit = tier.integrations_allowed === 'api' ? 'unlimited' : tier.integrations_allowed;
        break;
      case 'api_calls':
        current = usage.api_calls;
        limit = tier.api_access ? 'unlimited' : 0;
        break;
      case 'monte_carlo':
        current = usage.monte_carlo_runs;
        limit = tier.monte_carlo_iterations === 'variable' ? 'unlimited' : tier.monte_carlo_iterations;
        break;
    }

    const exceeded = limit !== 'unlimited' && current > (limit as number);
    return { current, limit, exceeded };
  }

  // Update usage metrics
  updateUsage(tenantId: string, metric: 'users' | 'integrations' | 'api_calls' | 'monte_carlo', increment: number = 1): void {
    const usage = this.usageMetrics.get(tenantId);
    if (!usage) return;

    switch (metric) {
      case 'users':
        usage.user_count = Math.max(0, usage.user_count + increment);
        break;
      case 'integrations':
        usage.integrations_count = Math.max(0, usage.integrations_count + increment);
        break;
      case 'api_calls':
        usage.api_calls = Math.max(0, usage.api_calls + increment);
        break;
      case 'monte_carlo':
        usage.monte_carlo_runs = Math.max(0, usage.monte_carlo_runs + increment);
        break;
    }

    usage.last_updated = new Date().toISOString();
    this.usageMetrics.set(tenantId, usage);
  }

  // Get add-ons
  getAddOns(): AddOn[] {
    return this.addOns;
  }

  // Get applicable add-ons for tier
  getApplicableAddOns(tierId: string): AddOn[] {
    return this.addOns.filter(addon => addon.applicable_tiers.includes(tierId));
  }

  // Calculate pricing
  calculatePrice(tierId: string, billingCycle: 'monthly' | 'annual', addOns: { name: string; quantity: number }[] = []): {
    base_price: number;
    add_ons_price: number;
    total_price: number;
    savings?: number;
  } {
    const tier = this.getLicenseTier(tierId);
    if (!tier) {
      return { base_price: 0, add_ons_price: 0, total_price: 0 };
    }

    const basePrice = billingCycle === 'monthly' 
      ? (tier.monthly_price_usd || tier.annual_price_usd / 12)
      : tier.annual_price_usd;

    let addOnsPrice = 0;
    for (const addon of addOns) {
      const addOnDef = this.addOns.find(a => a.name === addon.name);
      if (!addOnDef) continue;

      if (addOnDef.price_per_user_month_usd) {
        addOnsPrice += addOnDef.price_per_user_month_usd * addon.quantity * (billingCycle === 'annual' ? 12 : 1);
      } else if (addOnDef.price_per_pack_month_usd) {
        addOnsPrice += addOnDef.price_per_pack_month_usd * addon.quantity * (billingCycle === 'annual' ? 12 : 1);
      } else if (addOnDef.monthly_usd) {
        addOnsPrice += addOnDef.monthly_usd * addon.quantity * (billingCycle === 'annual' ? 12 : 1);
      } else if (addOnDef.one_time_usd) {
        addOnsPrice += addOnDef.one_time_usd * addon.quantity;
      }
    }

    const totalPrice = basePrice + addOnsPrice;
    
    // Calculate savings for annual billing
    let savings: number | undefined;
    if (billingCycle === 'annual' && tier.monthly_price_usd) {
      const monthlyTotal = (tier.monthly_price_usd * 12) + addOnsPrice;
      savings = monthlyTotal - totalPrice;
    }

    return {
      base_price: basePrice,
      add_ons_price: addOnsPrice,
      total_price: totalPrice,
      savings
    };
  }

  // Webhook handler for billing events
  handleWebhookEvent(event: any): void {
    // In a real implementation, this would handle Stripe/Paddle webhooks
    console.log('Webhook event received:', event);
    
    // Update subscription status based on webhook
    if (event.type === 'subscription.updated' && event.data.tenant_id) {
      const subscription = this.subscriptions.get(event.data.tenant_id);
      if (subscription) {
        subscription.status = event.data.status;
        subscription.tier_id = event.data.tier_id || subscription.tier_id;
        subscription.current_period_start = event.data.current_period_start || subscription.current_period_start;
        subscription.current_period_end = event.data.current_period_end || subscription.current_period_end;
        subscription.updated_at = new Date().toISOString();
        this.subscriptions.set(event.data.tenant_id, subscription);
      }
    }
  }

  // Get all subscriptions (for management console)
  getAllSubscriptions(): Subscription[] {
    return Array.from(this.subscriptions.values());
  }

  // Get all usage metrics (for management console)
  getAllUsageMetrics(): UsageMetrics[] {
    return Array.from(this.usageMetrics.values());
  }
}

export const licensingService = LicensingService.getInstance();