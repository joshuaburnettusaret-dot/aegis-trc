-- Migration: Create subscriptions and usage tracking tables
-- Created: 2024-01-29

BEGIN;

-- Create subscriptions table
CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL,
    plan_tier VARCHAR(50) NOT NULL CHECK (plan_tier IN ('Essential', 'Professional', 'Enterprise', 'Enterprise+ (Managed)', 'OEM / Partner API')),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'cancelled', 'trial')),
    billing_cycle VARCHAR(20) NOT NULL CHECK (billing_cycle IN ('monthly', 'annual')),
    monthly_price DECIMAL(10,2) NOT NULL,
    annual_price DECIMAL(10,2),
    features JSONB DEFAULT '{}',
    limits JSONB DEFAULT '{}',
    start_date TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    end_date TIMESTAMP WITH TIME ZONE,
    trial_end_date TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create usage_metrics table for real-time tracking
CREATE TABLE IF NOT EXISTS usage_metrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_id UUID NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL,
    metric_type VARCHAR(50) NOT NULL, -- 'api_calls', 'storage_gb', 'users', 'assessments', etc.
    metric_value BIGINT NOT NULL DEFAULT 0,
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    metadata JSONB DEFAULT '{}'
);

-- Create monthly_usage_rollups table for aggregated data
CREATE TABLE IF NOT EXISTS monthly_usage_rollups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_id UUID NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL CHECK (month >= 1 AND month <= 12),
    metric_type VARCHAR(50) NOT NULL,
    total_usage BIGINT NOT NULL DEFAULT 0,
    peak_usage BIGINT NOT NULL DEFAULT 0,
    average_usage DECIMAL(15,2) NOT NULL DEFAULT 0,
    usage_limit BIGINT,
    overage_amount BIGINT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(subscription_id, year, month, metric_type)
);

-- Create billing_events table for tracking charges
CREATE TABLE IF NOT EXISTS billing_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_id UUID NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL,
    event_type VARCHAR(50) NOT NULL, -- 'subscription', 'overage', 'credit', 'refund'
    amount DECIMAL(10,2) NOT NULL,
    currency VARCHAR(3) DEFAULT 'USD',
    description TEXT,
    billing_period_start TIMESTAMP WITH TIME ZONE,
    billing_period_end TIMESTAMP WITH TIME ZONE,
    processed_at TIMESTAMP WITH TIME ZONE,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'failed', 'cancelled')),
    external_invoice_id VARCHAR(255),
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_subscriptions_customer_id ON subscriptions(customer_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_plan_tier ON subscriptions(plan_tier);

CREATE INDEX IF NOT EXISTS idx_usage_metrics_subscription_id ON usage_metrics(subscription_id);
CREATE INDEX IF NOT EXISTS idx_usage_metrics_customer_id ON usage_metrics(customer_id);
CREATE INDEX IF NOT EXISTS idx_usage_metrics_timestamp ON usage_metrics(timestamp);
CREATE INDEX IF NOT EXISTS idx_usage_metrics_type_timestamp ON usage_metrics(metric_type, timestamp);

CREATE INDEX IF NOT EXISTS idx_monthly_rollups_subscription_id ON monthly_usage_rollups(subscription_id);
CREATE INDEX IF NOT EXISTS idx_monthly_rollups_year_month ON monthly_usage_rollups(year, month);
CREATE INDEX IF NOT EXISTS idx_monthly_rollups_customer_year_month ON monthly_usage_rollups(customer_id, year, month);

CREATE INDEX IF NOT EXISTS idx_billing_events_subscription_id ON billing_events(subscription_id);
CREATE INDEX IF NOT EXISTS idx_billing_events_customer_id ON billing_events(customer_id);
CREATE INDEX IF NOT EXISTS idx_billing_events_status ON billing_events(status);

-- Create updated_at trigger function
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Add triggers for updated_at
CREATE TRIGGER update_subscriptions_updated_at BEFORE UPDATE ON subscriptions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_monthly_rollups_updated_at BEFORE UPDATE ON monthly_usage_rollups FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Insert default subscription tiers configuration
INSERT INTO subscriptions (customer_id, plan_tier, billing_cycle, monthly_price, annual_price, features, limits) VALUES
('00000000-0000-0000-0000-000000000001', 'Essential', 'monthly', 499.00, 3050.00, 
 '{"risk_assessment": true, "compliance_monitoring": true, "basic_reporting": true}',
 '{"api_calls_per_month": 10000, "storage_gb": 50, "users": 10, "assessments_per_month": 100}'),
('00000000-0000-0000-0000-000000000002', 'Professional', 'monthly', 1499.00, 12750.00,
 '{"risk_assessment": true, "compliance_monitoring": true, "threat_intelligence": true, "advanced_reporting": true}',
 '{"api_calls_per_month": 50000, "storage_gb": 200, "users": 50, "assessments_per_month": 500}'),
('00000000-0000-0000-0000-000000000003', 'Enterprise', 'monthly', 3500.00, 35700.00,
 '{"risk_assessment": true, "compliance_monitoring": true, "threat_intelligence": true, "incident_response": true, "vulnerability_scanning": true, "custom_integrations": true}',
 '{"api_calls_per_month": 200000, "storage_gb": 1000, "users": 200, "assessments_per_month": 2000}'),
('00000000-0000-0000-0000-000000000004', 'Enterprise+ (Managed)', 'monthly', 7000.00, 71400.00,
 '{"risk_assessment": true, "compliance_monitoring": true, "threat_intelligence": true, "incident_response": true, "vulnerability_scanning": true, "penetration_testing": true, "managed_services": true, "dedicated_support": true}',
 '{"api_calls_per_month": 1000000, "storage_gb": 5000, "users": 1000, "assessments_per_month": 10000}'),
('00000000-0000-0000-0000-000000000005', 'OEM / Partner API', 'annual', NULL, 50000.00,
 '{"api_access": true, "white_label": true, "custom_branding": true, "reseller_portal": true}',
 '{"api_calls_per_month": -1, "storage_gb": -1, "users": -1, "assessments_per_month": -1}')
ON CONFLICT DO NOTHING;

COMMIT;