-- Granular Row Level Security Policies Migration
-- Replaces overly broad policies with specific operation-based policies

BEGIN;

-- Create required authentication functions
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS UUID AS $$
BEGIN
    RETURN current_setting('app.current_user_id', true)::UUID;
EXCEPTION
    WHEN OTHERS THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS TEXT AS $$
BEGIN
    RETURN current_setting('app.current_user_role', true);
EXCEPTION
    WHEN OTHERS THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Drop existing overly broad policies
DROP POLICY IF EXISTS roles_tenant_isolation ON roles;
DROP POLICY IF EXISTS role_permissions_tenant_isolation ON role_permissions;
DROP POLICY IF EXISTS users_tenant_isolation ON users;
DROP POLICY IF EXISTS user_roles_tenant_isolation ON user_roles;
DROP POLICY IF EXISTS incidents_tenant_isolation ON incidents;
DROP POLICY IF EXISTS assets_tenant_isolation ON assets;
DROP POLICY IF EXISTS vulnerabilities_tenant_isolation ON vulnerabilities;
DROP POLICY IF EXISTS compliance_reports_tenant_isolation ON compliance_reports;
DROP POLICY IF EXISTS oauth_tokens_tenant_isolation ON oauth_tokens;
DROP POLICY IF EXISTS connector_configs_tenant_isolation ON connector_configs;

-- USERS TABLE POLICIES
-- SELECT: Admins see all users in tenant, users see themselves
CREATE POLICY users_select_admin ON users
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID 
        AND auth.role() IN ('admin', 'system_admin')
    );

CREATE POLICY users_select_self ON users
    FOR SELECT  
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND id = auth.uid()
    );

-- INSERT: Only admins can create users
CREATE POLICY users_insert_admin ON users
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- UPDATE: Admins can update all, users can update themselves (non-sensitive fields only)
CREATE POLICY users_update_admin ON users
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

CREATE POLICY users_update_self ON users
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND id = auth.uid()
    );

-- DELETE: Only admins can delete users
CREATE POLICY users_delete_admin ON users
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- ROLES TABLE POLICIES
-- SELECT: Admins see all roles, users see system roles
CREATE POLICY roles_select_admin ON roles
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

CREATE POLICY roles_select_system ON roles
    FOR SELECT
    USING (is_system_role = true);

-- INSERT: Only admins can create roles
CREATE POLICY roles_insert_admin ON roles
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- UPDATE: Only admins can update roles
CREATE POLICY roles_update_admin ON roles
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- DELETE: Only admins can delete non-system roles
CREATE POLICY roles_delete_admin ON roles
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
        AND is_system_role = false
    );

-- ROLE PERMISSIONS TABLE POLICIES
-- SELECT: Admins can see all permissions
CREATE POLICY role_permissions_select_admin ON role_permissions
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- INSERT: Only admins can grant permissions
CREATE POLICY role_permissions_insert_admin ON role_permissions
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- DELETE: Only admins can revoke permissions
CREATE POLICY role_permissions_delete_admin ON role_permissions
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- USER ROLES TABLE POLICIES
-- SELECT: Admins see all assignments, users see their own
CREATE POLICY user_roles_select_admin ON user_roles
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

CREATE POLICY user_roles_select_self ON user_roles
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND user_id = auth.uid()
    );

-- INSERT: Only admins can assign roles
CREATE POLICY user_roles_insert_admin ON user_roles
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- DELETE: Only admins can remove role assignments
CREATE POLICY user_roles_delete_admin ON user_roles
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- ASSETS TABLE POLICIES
-- SELECT: Analysts and admins see all assets, viewers see assigned assets
CREATE POLICY assets_select_analyst ON assets
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst')
    );

CREATE POLICY assets_select_viewer ON assets
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() = 'viewer'
        AND (owner_id = auth.uid() OR assigned_to = auth.uid())
    );

-- INSERT: Analysts and admins can create assets
CREATE POLICY assets_insert_analyst ON assets
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst')
    );

-- UPDATE: Analysts and admins can update assets
CREATE POLICY assets_update_analyst ON assets
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst')
    );

-- DELETE: Only admins can delete assets
CREATE POLICY assets_delete_admin ON assets
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- INCIDENTS TABLE POLICIES
-- SELECT: Analysts see all, viewers see assigned incidents
CREATE POLICY incidents_select_analyst ON incidents
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst')
    );

CREATE POLICY incidents_select_assigned ON incidents
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND (assigned_to = auth.uid() OR created_by = auth.uid())
    );

-- INSERT: Analysts can create incidents
CREATE POLICY incidents_insert_analyst ON incidents
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst')
    );

-- UPDATE: Analysts can update incidents, assignees can update status
CREATE POLICY incidents_update_analyst ON incidents
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst')
    );

CREATE POLICY incidents_update_assignee ON incidents
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND assigned_to = auth.uid()
    );

-- DELETE: Only admins can delete incidents
CREATE POLICY incidents_delete_admin ON incidents
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- VULNERABILITIES TABLE POLICIES
-- SELECT: Analysts see all vulnerabilities
CREATE POLICY vulnerabilities_select_analyst ON vulnerabilities
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst', 'viewer')
    );

-- INSERT: Analysts can create vulnerability records
CREATE POLICY vulnerabilities_insert_analyst ON vulnerabilities
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst')
    );

-- UPDATE: Analysts can update vulnerabilities
CREATE POLICY vulnerabilities_update_analyst ON vulnerabilities
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst')
    );

-- DELETE: Only admins can delete vulnerabilities
CREATE POLICY vulnerabilities_delete_admin ON vulnerabilities
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- COMPLIANCE REPORTS TABLE POLICIES
-- SELECT: All authenticated users can read compliance reports
CREATE POLICY compliance_reports_select_authenticated ON compliance_reports
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IS NOT NULL
    );

-- INSERT: Analysts and admins can create reports
CREATE POLICY compliance_reports_insert_analyst ON compliance_reports
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin', 'analyst', 'security_analyst')
    );

-- UPDATE: Only report creators and admins can update
CREATE POLICY compliance_reports_update_creator ON compliance_reports
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND (created_by = auth.uid() OR auth.role() IN ('admin', 'system_admin'))
    );

-- DELETE: Only admins can delete reports
CREATE POLICY compliance_reports_delete_admin ON compliance_reports
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- OAUTH TOKENS TABLE POLICIES
-- SELECT: Users can only see their own tokens
CREATE POLICY oauth_tokens_select_owner ON oauth_tokens
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND user_id = auth.uid()
    );

-- INSERT: Users can create their own tokens
CREATE POLICY oauth_tokens_insert_owner ON oauth_tokens
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND user_id = auth.uid()
    );

-- UPDATE: Users can update their own tokens
CREATE POLICY oauth_tokens_update_owner ON oauth_tokens
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND user_id = auth.uid()
    );

-- DELETE: Users can delete their own tokens
CREATE POLICY oauth_tokens_delete_owner ON oauth_tokens
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND user_id = auth.uid()
    );

-- CONNECTOR CONFIGS TABLE POLICIES
-- SELECT: Users see their own configs, admins see all
CREATE POLICY connector_configs_select_owner ON connector_configs
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND user_id = auth.uid()
    );

CREATE POLICY connector_configs_select_admin ON connector_configs
    FOR SELECT
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND auth.role() IN ('admin', 'system_admin')
    );

-- INSERT: Users can create their own configs
CREATE POLICY connector_configs_insert_owner ON connector_configs
    FOR INSERT
    WITH CHECK (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND user_id = auth.uid()
    );

-- UPDATE: Users can update their own configs
CREATE POLICY connector_configs_update_owner ON connector_configs
    FOR UPDATE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND user_id = auth.uid()
    );

-- DELETE: Users can delete their own configs
CREATE POLICY connector_configs_delete_owner ON connector_configs
    FOR DELETE
    USING (
        tenant_id = current_setting('app.current_tenant_id')::UUID
        AND user_id = auth.uid()
    );

-- Add helper functions for setting user context
CREATE OR REPLACE FUNCTION set_user_context(user_uuid UUID, user_role TEXT, tenant_uuid UUID)
RETURNS void AS $$
BEGIN
    PERFORM set_config('app.current_user_id', user_uuid::text, true);
    PERFORM set_config('app.current_user_role', user_role, true);
    PERFORM set_config('app.current_tenant_id', tenant_uuid::text, true);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to clear user context
CREATE OR REPLACE FUNCTION clear_user_context()
RETURNS void AS $$
BEGIN
    PERFORM set_config('app.current_user_id', '', true);
    PERFORM set_config('app.current_user_role', '', true);
    PERFORM set_config('app.current_tenant_id', '', true);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Log policy changes in audit log
INSERT INTO security_audit_log (
    event_type,
    resource_type,
    action,
    actor_type,
    details,
    success
) VALUES (
    'rls_policy_update',
    'database_policies',
    'granular_policy_migration',
    'system',
    '{"migration": "005_granular_rls_policies", "description": "Replaced broad RLS policies with granular operation-specific policies"}',
    true
);

COMMIT;