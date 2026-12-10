-- Enable Row Level Security extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Tenants table with multi-tenancy configuration
CREATE TABLE IF NOT EXISTS tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(100) UNIQUE NOT NULL,
    subscription_tier VARCHAR(50) NOT NULL DEFAULT 'essential',
    multi_tenant_enabled BOOLEAN NOT NULL DEFAULT false,
    max_users INTEGER DEFAULT 10,
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by UUID,
    updated_by UUID
);

-- Enable multi-tenancy only for Enterprise tier
CREATE OR REPLACE FUNCTION check_multi_tenant_tier()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.multi_tenant_enabled = true AND NEW.subscription_tier != 'enterprise' THEN
        RAISE EXCEPTION 'Multi-tenant mode is only available for Enterprise subscription tier';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tenant_multi_tenant_check
    BEFORE INSERT OR UPDATE ON tenants
    FOR EACH ROW EXECUTE FUNCTION check_multi_tenant_tier();

-- Roles table with tenant isolation
CREATE TABLE IF NOT EXISTS roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    description TEXT,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    is_system_role BOOLEAN DEFAULT false,
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by UUID,
    updated_by UUID,
    UNIQUE(name, tenant_id)
);

-- Enable RLS on roles
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;

-- RLS Policy: Users can only see roles from their tenant or system roles
CREATE POLICY roles_tenant_isolation ON roles
    FOR ALL
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID 
        OR is_system_role = true
    );

-- Permissions table (global, not tenant-specific)
CREATE TABLE IF NOT EXISTS permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) UNIQUE NOT NULL,
    resource VARCHAR(100) NOT NULL,
    action VARCHAR(50) NOT NULL,
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(resource, action)
);

-- Role-Permission junction table with tenant scope
CREATE TABLE IF NOT EXISTS role_permissions (
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    granted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    granted_by UUID,
    PRIMARY KEY (role_id, permission_id, tenant_id)
);

-- Enable RLS on role_permissions
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY role_permissions_tenant_isolation ON role_permissions
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

-- Users table with tenant association
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255),
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    active BOOLEAN DEFAULT true,
    email_verified BOOLEAN DEFAULT false,
    last_login TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by UUID,
    updated_by UUID
);

-- Enable RLS on users
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

CREATE POLICY users_tenant_isolation ON users
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

-- User-Role junction table with tenant scope and expiration
CREATE TABLE IF NOT EXISTS user_roles (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    assigned_by UUID REFERENCES users(id),
    expires_at TIMESTAMP,
    PRIMARY KEY (user_id, role_id, tenant_id)
);

-- Enable RLS on user_roles
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_roles_tenant_isolation ON user_roles
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

-- Add tenant_id to existing tables for multi-tenancy

-- Incidents table
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS incidents_tenant_id_idx ON incidents(tenant_id);

-- Enable RLS on incidents
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;

CREATE POLICY incidents_tenant_isolation ON incidents
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

-- Assets table
ALTER TABLE assets ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS assets_tenant_id_idx ON assets(tenant_id);

ALTER TABLE assets ENABLE ROW LEVEL SECURITY;

CREATE POLICY assets_tenant_isolation ON assets
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

-- Vulnerabilities table
ALTER TABLE vulnerabilities ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS vulnerabilities_tenant_id_idx ON vulnerabilities(tenant_id);

ALTER TABLE vulnerabilities ENABLE ROW LEVEL SECURITY;

CREATE POLICY vulnerabilities_tenant_isolation ON vulnerabilities
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

-- Compliance reports table
ALTER TABLE compliance_reports ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS compliance_reports_tenant_id_idx ON compliance_reports(tenant_id);

ALTER TABLE compliance_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY compliance_reports_tenant_isolation ON compliance_reports
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

-- OAuth tokens table (already created, add tenant isolation)
ALTER TABLE oauth_tokens ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE;
UPDATE oauth_tokens SET tenant_id = (SELECT tenant_id FROM users WHERE id = oauth_tokens.user_id) WHERE tenant_id IS NULL;
CREATE INDEX IF NOT EXISTS oauth_tokens_tenant_id_idx ON oauth_tokens(tenant_id);

ALTER TABLE oauth_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY oauth_tokens_tenant_isolation ON oauth_tokens
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

-- Connector configs table
ALTER TABLE connector_configs ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE;
UPDATE connector_configs SET tenant_id = (SELECT tenant_id FROM users WHERE id = connector_configs.user_id) WHERE tenant_id IS NULL;
CREATE INDEX IF NOT EXISTS connector_configs_tenant_id_idx ON connector_configs(tenant_id);

ALTER TABLE connector_configs ENABLE ROW LEVEL SECURITY;

CREATE POLICY connector_configs_tenant_isolation ON connector_configs
    FOR ALL
    USING (tenant_id = current_setting('app.current_tenant_id')::UUID);

-- Insert default permissions
INSERT INTO permissions (name, resource, action, description) VALUES
    ('incidents.read', 'incidents', 'read', 'View incidents'),
    ('incidents.create', 'incidents', 'create', 'Create new incidents'),
    ('incidents.update', 'incidents', 'update', 'Update existing incidents'),
    ('incidents.delete', 'incidents', 'delete', 'Delete incidents'),
    
    ('assets.read', 'assets', 'read', 'View assets'),
    ('assets.create', 'assets', 'create', 'Create new assets'),
    ('assets.update', 'assets', 'update', 'Update existing assets'),
    ('assets.delete', 'assets', 'delete', 'Delete assets'),
    
    ('vulnerabilities.read', 'vulnerabilities', 'read', 'View vulnerabilities'),
    ('vulnerabilities.create', 'vulnerabilities', 'create', 'Create vulnerability records'),
    ('vulnerabilities.update', 'vulnerabilities', 'update', 'Update vulnerability records'),
    ('vulnerabilities.delete', 'vulnerabilities', 'delete', 'Delete vulnerability records'),
    
    ('compliance.read', 'compliance', 'read', 'View compliance reports'),
    ('compliance.create', 'compliance', 'create', 'Create compliance reports'),
    ('compliance.update', 'compliance', 'update', 'Update compliance reports'),
    ('compliance.delete', 'compliance', 'delete', 'Delete compliance reports'),
    
    ('users.read', 'users', 'read', 'View users'),
    ('users.create', 'users', 'create', 'Create new users'),
    ('users.update', 'users', 'update', 'Update user information'),
    ('users.delete', 'users', 'delete', 'Delete users'),
    
    ('roles.read', 'roles', 'read', 'View roles'),
    ('roles.create', 'roles', 'create', 'Create new roles'),
    ('roles.update', 'roles', 'update', 'Update role information'),
    ('roles.delete', 'roles', 'delete', 'Delete roles'),
    
    ('connectors.read', 'connectors', 'read', 'View connector configurations'),
    ('connectors.create', 'connectors', 'create', 'Create connector configurations'),
    ('connectors.update', 'connectors', 'update', 'Update connector configurations'),
    ('connectors.delete', 'connectors', 'delete', 'Delete connector configurations'),
    
    ('reports.read', 'reports', 'read', 'View reports'),
    ('reports.create', 'reports', 'create', 'Create reports'),
    ('reports.export', 'reports', 'export', 'Export reports'),
    
    ('admin.tenant', 'admin', 'tenant', 'Tenant administration'),
    ('admin.system', 'admin', 'system', 'System administration')
ON CONFLICT (name) DO NOTHING;

-- Function to set tenant context for RLS
CREATE OR REPLACE FUNCTION set_tenant_context(tenant_uuid UUID)
RETURNS void AS $$
BEGIN
    PERFORM set_config('app.current_tenant_id', tenant_uuid::text, true);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to get current tenant context
CREATE OR REPLACE FUNCTION get_current_tenant_id()
RETURNS UUID AS $$
BEGIN
    RETURN current_setting('app.current_tenant_id', true)::UUID;
EXCEPTION
    WHEN OTHERS THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Indexes for performance
CREATE INDEX IF NOT EXISTS roles_tenant_id_idx ON roles(tenant_id);
CREATE INDEX IF NOT EXISTS role_permissions_tenant_id_idx ON role_permissions(tenant_id);
CREATE INDEX IF NOT EXISTS user_roles_tenant_id_idx ON user_roles(tenant_id);
CREATE INDEX IF NOT EXISTS user_roles_expires_at_idx ON user_roles(expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_tenant_id_idx ON users(tenant_id);
CREATE INDEX IF NOT EXISTS users_email_idx ON users(email);

-- Function to cleanup expired role assignments
CREATE OR REPLACE FUNCTION cleanup_expired_user_roles()
RETURNS INTEGER AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM user_roles 
    WHERE expires_at IS NOT NULL AND expires_at <= NOW();
    
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

-- Create a scheduled job to cleanup expired roles (if pg_cron is available)
-- SELECT cron.schedule('cleanup-expired-roles', '0 2 * * *', 'SELECT cleanup_expired_user_roles();');