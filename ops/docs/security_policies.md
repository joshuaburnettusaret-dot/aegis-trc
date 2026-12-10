# PostgreSQL Row Level Security (RLS) Policies

## Overview

This document outlines the granular Row Level Security policies implemented in the Aegis Cyber platform to ensure proper tenant isolation and role-based access control.

## Policy Design Principles

1. **Principle of Least Privilege**: Each operation (SELECT, INSERT, UPDATE, DELETE) has separate policies with minimal required permissions
2. **Tenant Isolation**: All policies enforce tenant_id matching for multi-tenant data isolation
3. **Role-Based Access**: Policies check specific user roles via `auth.role()` function
4. **Explicit Permissions**: No blanket `(true)` policies - all access must be explicitly granted

## RLS Policy Structure

### Policy Naming Convention
- `{table_name}_{operation}_{role/condition}`
- Example: `users_select_admin`, `assets_insert_analyst`

### Standard Policy Categories

#### 1. Administrative Policies
- **Target Role**: `admin`, `system_admin`
- **Scope**: Full access within tenant boundaries
- **Usage**: System administration, tenant management

#### 2. Analyst Policies  
- **Target Role**: `analyst`, `security_analyst`
- **Scope**: Read/write access to security data
- **Usage**: Daily security operations, incident response

#### 3. Viewer Policies
- **Target Role**: `viewer`, `read_only`
- **Scope**: Read-only access to assigned data
- **Usage**: Reporting, compliance reviews

#### 4. Owner Policies
- **Target Role**: Any authenticated user
- **Scope**: Access to user's own records
- **Usage**: Profile management, personal settings

## Table-Specific Policies

### Users Table

```sql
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

-- UPDATE: Admins can update all, users can update themselves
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
```

### Assets Table

```sql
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
```

### Incidents Table

```sql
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
```

### Vulnerabilities Table

```sql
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
```

### Compliance Reports Table

```sql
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
```

### Roles Table

```sql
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
```

### Role Permissions Table

```sql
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
```

### User Roles Table

```sql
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
```

### OAuth Tokens Table

```sql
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
```

### Connector Configs Table

```sql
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
```

## Security Functions

### Required Authentication Functions

The RLS policies depend on these authentication functions:

```sql
-- Get current authenticated user ID
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS UUID AS $$
BEGIN
    RETURN current_setting('app.current_user_id', true)::UUID;
EXCEPTION
    WHEN OTHERS THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Get current user role
CREATE OR REPLACE FUNCTION auth.role()
RETURNS TEXT AS $$
BEGIN
    RETURN current_setting('app.current_user_role', true);
EXCEPTION
    WHEN OTHERS THEN
        RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
```

## Policy Management

### Enabling RLS
All tenant-isolated tables must have RLS enabled:
```sql
ALTER TABLE table_name ENABLE ROW LEVEL SECURITY;
```

### Policy Testing
Test policies with different user contexts:
```sql
-- Set user context for testing
SELECT set_config('app.current_tenant_id', 'tenant-uuid', true);
SELECT set_config('app.current_user_id', 'user-uuid', true);  
SELECT set_config('app.current_user_role', 'analyst', true);

-- Test queries
SELECT * FROM assets; -- Should only return tenant assets
```

### Performance Considerations

1. **Index Strategy**: Ensure tenant_id columns are indexed
2. **Policy Complexity**: Keep policies simple for better performance
3. **Function Caching**: Use STABLE functions where possible
4. **Query Planning**: Monitor query plans for policy overhead

## Compliance and Auditing

### Audit Requirements
- All policy changes must be logged
- Regular policy effectiveness reviews
- Quarterly access control testing
- Annual policy documentation updates

### Monitoring
- Track policy violations in security_audit_log
- Monitor query performance impact
- Alert on policy bypass attempts
- Regular access pattern analysis

## Policy Deployment

### Migration Process
1. Create new granular policies
2. Test with read-only operations
3. Drop old broad policies
4. Validate access patterns
5. Update application code if needed

### Rollback Plan
- Keep old policies as backup
- Document policy dependencies
- Test rollback procedures
- Maintain policy version history