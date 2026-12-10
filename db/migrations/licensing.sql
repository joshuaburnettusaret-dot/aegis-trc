-- Aegis Cyber Licensing and Billing Schema
-- Migration: Create licensing and billing tables

BEGIN;

-- License tiers table
CREATE TABLE IF NOT EXISTS license_tiers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(50) NOT NULL UNIQUE,
    monthly_price_usd DECIMAL(10,2),
    annual_price_usd DECIMAL(10,2) NOT NULL,
    limits_json JSONB NOT NULL DEFAULT '{}',
    features_json JSONB NOT NULL DEFAULT '{}',
    stripe_monthly_price_id VARCHAR(255),
    stripe_annual_price_id VARCHAR(255),
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Subscriptions table
CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    tier_id UUID NOT NULL REFERENCES license_tiers(id),
    status VARCHAR(50) NOT NULL, -- active, canceled, past_due, unpaid, trialing
    billing_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly', -- monthly, annual
    current_period_start TIMESTAMP WITH TIME ZONE NOT NULL,
    current_period_end TIMESTAMP WITH TIME ZONE NOT NULL,
    stripe_customer_id VARCHAR(255),
    stripe_subscription_id VARCHAR(255) UNIQUE,
    stripe_checkout_session_id VARCHAR(255),
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
    canceled_at TIMESTAMP WITH TIME ZONE,
    trial_start TIMESTAMP WITH TIME ZONE,
    trial_end TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Usage events table
CREATE TABLE IF NOT EXISTS usage_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metric VARCHAR(100) NOT NULL, -- users_active_count, integrations_active_count, api_calls, monte_carlo_runs
    value INTEGER NOT NULL DEFAULT 1,
    occurred_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    source VARCHAR(100) NOT NULL, -- api, ui, system, connector
    meta JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Monthly usage aggregates table
CREATE TABLE IF NOT EXISTS monthly_usage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    metric VARCHAR(100) NOT NULL,
    total_value BIGINT NOT NULL DEFAULT 0,
    peak_value INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(tenant_id, year, month, metric)
);

-- Invoices table
CREATE TABLE IF NOT EXISTS invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    subscription_id UUID REFERENCES subscriptions(id),
    stripe_invoice_id VARCHAR(255) NOT NULL UNIQUE,
    amount_due DECIMAL(10,2) NOT NULL,
    amount_paid DECIMAL(10,2) NOT NULL DEFAULT 0,
    currency VARCHAR(3) NOT NULL DEFAULT 'USD',
    status VARCHAR(50) NOT NULL, -- draft, open, paid, past_due, canceled, uncollectible
    invoice_pdf VARCHAR(500),
    hosted_invoice_url VARCHAR(500),
    due_date TIMESTAMP WITH TIME ZONE,
    paid_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Webhook events table for idempotency
CREATE TABLE IF NOT EXISTS webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id VARCHAR(255) NOT NULL UNIQUE, -- Stripe event ID
    type VARCHAR(100) NOT NULL, -- customer.subscription.created, etc.
    payload_json JSONB NOT NULL,
    processed_at TIMESTAMP WITH TIME ZONE,
    status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, processed, failed
    error TEXT,
    retry_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant_id ON subscriptions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_stripe_id ON subscriptions(stripe_subscription_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);

CREATE INDEX IF NOT EXISTS idx_usage_events_tenant_id ON usage_events(tenant_id);
CREATE INDEX IF NOT EXISTS idx_usage_events_metric ON usage_events(metric);
CREATE INDEX IF NOT EXISTS idx_usage_events_occurred_at ON usage_events(occurred_at);
CREATE INDEX IF NOT EXISTS idx_usage_events_tenant_metric_date ON usage_events(tenant_id, metric, occurred_at);

CREATE INDEX IF NOT EXISTS idx_monthly_usage_tenant_id ON monthly_usage(tenant_id);
CREATE INDEX IF NOT EXISTS idx_monthly_usage_period ON monthly_usage(year, month);

CREATE INDEX IF NOT EXISTS idx_invoices_tenant_id ON invoices(tenant_id);
CREATE INDEX IF NOT EXISTS idx_invoices_stripe_id ON invoices(stripe_invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);

CREATE INDEX IF NOT EXISTS idx_webhook_events_event_id ON webhook_events(event_id);
CREATE INDEX IF NOT EXISTS idx_webhook_events_type ON webhook_events(type);
CREATE INDEX IF NOT EXISTS idx_webhook_events_status ON webhook_events(status);

-- Insert license tiers (seed data) - CORRECTED PRICING
INSERT INTO license_tiers (name, monthly_price_usd, annual_price_usd, limits_json, features_json) VALUES
(
    'Essential',
    299.00,
    3050.00,
    '{
        "users_active_count": 1,
        "integrations_active_count": 1,
        "api_calls": 0,
        "monte_carlo_runs": 0,
        "data_retention_days": 90,
        "support_level": "standard"
    }',
    '{
        "basic_dashboard": true,
        "threat_detection": false,
        "asset_management": true,
        "basic_reporting": true,
        "email_notifications": true,
        "api_access": false,
        "sso": false,
        "advanced_analytics": false,
        "custom_integrations": false,
        "priority_support": false,
        "crq_modeling": "basic",
        "dashboard_customization": "limited",
        "compliance_frameworks": "view_only",
        "threat_correlation": false,
        "multi_tenancy": false
    }'
),
(
    'Professional',
    1250.00,
    12750.00,
    '{
        "users_active_count": 5,
        "integrations_active_count": 3,
        "api_calls": -1,
        "monte_carlo_runs": 10000,
        "data_retention_days": 365,
        "support_level": "priority"
    }',
    '{
        "basic_dashboard": true,
        "threat_detection": true,
        "asset_management": true,
        "basic_reporting": true,
        "email_notifications": true,
        "api_access": true,
        "sso": false,
        "advanced_analytics": true,
        "custom_integrations": true,
        "priority_support": true,
        "advanced_reporting": true,
        "webhook_notifications": true,
        "audit_logs": true,
        "crq_modeling": "advanced",
        "dashboard_customization": "full",
        "compliance_frameworks": "enabled",
        "threat_correlation": true,
        "multi_tenancy": false
    }'
),
(
    'Enterprise',
    3500.00,
    35700.00,
    '{
        "users_active_count": 25,
        "integrations_active_count": 10,
        "api_calls": -1,
        "monte_carlo_runs": 100000,
        "data_retention_days": 1095,
        "support_level": "premium"
    }',
    '{
        "basic_dashboard": true,
        "threat_detection": true,
        "asset_management": true,
        "basic_reporting": true,
        "email_notifications": true,
        "api_access": true,
        "sso": true,
        "advanced_analytics": true,
        "custom_integrations": true,
        "priority_support": true,
        "advanced_reporting": true,
        "webhook_notifications": true,
        "audit_logs": true,
        "compliance_reporting": true,
        "custom_dashboards": true,
        "api_rate_limit_increase": true,
        "dedicated_support": true,
        "crq_modeling": "advanced",
        "dashboard_customization": "full",
        "compliance_frameworks": "enabled",
        "threat_correlation": true,
        "multi_tenancy": true
    }'
),
(
    'Enterprise+',
    7000.00,
    71400.00,
    '{
        "users_active_count": -1,
        "integrations_active_count": -1,
        "api_calls": -1,
        "monte_carlo_runs": -1,
        "data_retention_days": -1,
        "support_level": "dedicated_TAM"
    }',
    '{
        "basic_dashboard": true,
        "threat_detection": true,
        "asset_management": true,
        "basic_reporting": true,
        "email_notifications": true,
        "api_access": true,
        "sso": true,
        "advanced_analytics": true,
        "custom_integrations": true,
        "priority_support": true,
        "advanced_reporting": true,
        "webhook_notifications": true,
        "audit_logs": true,
        "compliance_reporting": true,
        "custom_dashboards": true,
        "api_rate_limit_increase": true,
        "dedicated_support": true,
        "unlimited_usage": true,
        "on_premise_deployment": true,
        "custom_development": true,
        "24_7_support": true,
        "crq_modeling": "advanced",
        "dashboard_customization": "white_label",
        "compliance_frameworks": "managed",
        "threat_correlation": true,
        "multi_tenancy": true
    }'
),
(
    'OEM Partner',
    NULL,
    50000.00,
    '{
        "users_active_count": -1,
        "integrations_active_count": -1,
        "api_calls": -1,
        "monte_carlo_runs": -1,
        "data_retention_days": -1,
        "support_level": "partner_SLA"
    }',
    '{
        "basic_dashboard": true,
        "threat_detection": true,
        "asset_management": true,
        "basic_reporting": true,
        "email_notifications": true,
        "api_access": true,
        "sso": true,
        "advanced_analytics": true,
        "custom_integrations": true,
        "priority_support": true,
        "advanced_reporting": true,
        "webhook_notifications": true,
        "audit_logs": true,
        "compliance_reporting": true,
        "custom_dashboards": true,
        "api_rate_limit_increase": true,
        "dedicated_support": true,
        "unlimited_usage": true,
        "on_premise_deployment": true,
        "custom_development": true,
        "24_7_support": true,
        "white_label": true,
        "custom_branding": true,
        "reseller_portal": true,
        "crq_modeling": "embedded",
        "integrations_allowed": "api",
        "multi_tenancy": true
    }'
) ON CONFLICT (name) DO NOTHING;

COMMIT;