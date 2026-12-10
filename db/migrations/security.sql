-- Aegis Cyber Security and KMS Schema
-- Migration: Create KMS, encryption, and retention tables

BEGIN;

-- Master Key Management table
CREATE TABLE IF NOT EXISTS master_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key_id VARCHAR(255) NOT NULL UNIQUE, -- Cloud KMS key ID (AWS/GCP)
    provider VARCHAR(50) NOT NULL, -- aws_kms, gcp_kms, azure_kv
    region VARCHAR(100) NOT NULL,
    key_arn TEXT, -- Full ARN/resource path
    status VARCHAR(50) NOT NULL DEFAULT 'active', -- active, disabled, pending_deletion
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Data Encryption Keys (DEKs) per tenant
CREATE TABLE IF NOT EXISTS tenant_encryption_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    master_key_id UUID NOT NULL REFERENCES master_keys(id),
    wrapped_dek TEXT NOT NULL, -- Base64 encoded wrapped DEK from KMS
    key_version INTEGER NOT NULL DEFAULT 1,
    status VARCHAR(50) NOT NULL DEFAULT 'active', -- active, rotating, retired
    rotation_scheduled_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE DEFAULT (NOW() + INTERVAL '90 days'),
    retired_at TIMESTAMP WITH TIME ZONE,
    UNIQUE(tenant_id, key_version)
);

-- Key rotation audit log
CREATE TABLE IF NOT EXISTS key_rotation_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    old_key_id UUID REFERENCES tenant_encryption_keys(id),
    new_key_id UUID REFERENCES tenant_encryption_keys(id),
    rotation_type VARCHAR(50) NOT NULL, -- scheduled, manual, emergency
    status VARCHAR(50) NOT NULL, -- started, completed, failed, rolled_back
    records_re_encrypted INTEGER DEFAULT 0,
    total_records INTEGER DEFAULT 0,
    error_message TEXT,
    started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    completed_at TIMESTAMP WITH TIME ZONE,
    initiated_by UUID -- User ID who triggered manual rotation
);

-- Data retention policies
CREATE TABLE IF NOT EXISTS retention_policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    dataset VARCHAR(100) NOT NULL, -- raw_events, normalized_events, audit_events, evidence
    retention_days INTEGER NOT NULL,
    action VARCHAR(50) NOT NULL, -- delete, anonymize
    anonymization_fields JSONB, -- Fields to anonymize: ["user_id", "ip_address", "email"]
    enabled BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_by UUID NOT NULL,
    UNIQUE(tenant_id, dataset)
);

-- Retention execution log
CREATE TABLE IF NOT EXISTS retention_execution_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    policy_id UUID NOT NULL REFERENCES retention_policies(id),
    dataset VARCHAR(100) NOT NULL,
    action VARCHAR(50) NOT NULL,
    records_processed INTEGER NOT NULL DEFAULT 0,
    records_deleted INTEGER DEFAULT 0,
    records_anonymized INTEGER DEFAULT 0,
    execution_status VARCHAR(50) NOT NULL, -- completed, failed, partial
    error_message TEXT,
    started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    completed_at TIMESTAMP WITH TIME ZONE,
    executed_by VARCHAR(100) DEFAULT 'system'
);

-- Encrypted secrets vault
CREATE TABLE IF NOT EXISTS encrypted_secrets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    secret_type VARCHAR(100) NOT NULL, -- api_token, integration_key, certificate, pii_data
    secret_name VARCHAR(255) NOT NULL,
    encrypted_value TEXT NOT NULL, -- AES-256-GCM encrypted with tenant DEK
    encryption_key_version INTEGER NOT NULL,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE,
    UNIQUE(tenant_id, secret_name)
);

-- Encrypted evidence metadata
CREATE TABLE IF NOT EXISTS encrypted_evidence (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    evidence_type VARCHAR(100) NOT NULL, -- compliance_report, audit_log, assessment_data
    file_path TEXT NOT NULL,
    encrypted_metadata TEXT NOT NULL, -- Encrypted JSON with sensitive fields
    encryption_key_version INTEGER NOT NULL,
    file_hash VARCHAR(64), -- SHA-256 of encrypted file
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    retention_until TIMESTAMP WITH TIME ZONE,
    INDEX(tenant_id, evidence_type, created_at)
);

-- Security audit trail
CREATE TABLE IF NOT EXISTS security_audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID,
    event_type VARCHAR(100) NOT NULL, -- key_rotation, data_deletion, anonymization, encryption, decryption
    resource_type VARCHAR(100), -- secret, evidence, key, policy
    resource_id VARCHAR(255),
    action VARCHAR(100) NOT NULL,
    actor_id UUID, -- User or system performing action
    actor_type VARCHAR(50) DEFAULT 'system', -- user, system, scheduler
    details JSONB DEFAULT '{}',
    ip_address INET,
    user_agent TEXT,
    success BOOLEAN NOT NULL,
    error_message TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_tenant_encryption_keys_tenant_id ON tenant_encryption_keys(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_encryption_keys_status ON tenant_encryption_keys(status);
CREATE INDEX IF NOT EXISTS idx_tenant_encryption_keys_expires_at ON tenant_encryption_keys(expires_at);

CREATE INDEX IF NOT EXISTS idx_key_rotation_log_tenant_id ON key_rotation_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_key_rotation_log_status ON key_rotation_log(status);
CREATE INDEX IF NOT EXISTS idx_key_rotation_log_started_at ON key_rotation_log(started_at);

CREATE INDEX IF NOT EXISTS idx_retention_policies_tenant_id ON retention_policies(tenant_id);
CREATE INDEX IF NOT EXISTS idx_retention_policies_enabled ON retention_policies(enabled);

CREATE INDEX IF NOT EXISTS idx_retention_execution_log_tenant_id ON retention_execution_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_retention_execution_log_started_at ON retention_execution_log(started_at);

CREATE INDEX IF NOT EXISTS idx_encrypted_secrets_tenant_id ON encrypted_secrets(tenant_id);
CREATE INDEX IF NOT EXISTS idx_encrypted_secrets_secret_type ON encrypted_secrets(secret_type);
CREATE INDEX IF NOT EXISTS idx_encrypted_secrets_expires_at ON encrypted_secrets(expires_at);

CREATE INDEX IF NOT EXISTS idx_encrypted_evidence_tenant_id ON encrypted_evidence(tenant_id);
CREATE INDEX IF NOT EXISTS idx_encrypted_evidence_retention_until ON encrypted_evidence(retention_until);

CREATE INDEX IF NOT EXISTS idx_security_audit_log_tenant_id ON security_audit_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_security_audit_log_event_type ON security_audit_log(event_type);
CREATE INDEX IF NOT EXISTS idx_security_audit_log_created_at ON security_audit_log(created_at);

-- Insert default master key configuration
INSERT INTO master_keys (key_id, provider, region, key_arn, status) VALUES
(
    'aegis-master-key-us-east-1',
    'aws_kms',
    'us-east-1',
    'arn:aws:kms:us-east-1:123456789012:key/12345678-1234-1234-1234-123456789012',
    'active'
) ON CONFLICT (key_id) DO NOTHING;

-- Insert default retention policies for system datasets
INSERT INTO retention_policies (tenant_id, dataset, retention_days, action, created_by) VALUES
(
    '00000000-0000-0000-0000-000000000000', -- System tenant
    'raw_events',
    2555, -- 7 years for compliance
    'anonymize',
    '00000000-0000-0000-0000-000000000000'
),
(
    '00000000-0000-0000-0000-000000000000',
    'audit_events',
    3650, -- 10 years for audit trails
    'delete',
    '00000000-0000-0000-0000-000000000000'
),
(
    '00000000-0000-0000-0000-000000000000',
    'evidence',
    1095, -- 3 years for evidence
    'delete',
    '00000000-0000-0000-0000-000000000000'
) ON CONFLICT (tenant_id, dataset) DO NOTHING;

COMMIT;