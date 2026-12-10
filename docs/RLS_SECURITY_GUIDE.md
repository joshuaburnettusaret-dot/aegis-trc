# Row-Level Security (RLS) Implementation Guide

## Overview

This document describes the comprehensive Row-Level Security (RLS) implementation in the Aegis Cyber Security Dashboard to ensure complete tenant isolation and prevent lateral data access.

## Critical Security Requirements

### 1. All Tenant-Aware Tables MUST Have RLS

Any table with a `tenant_id` column **MUST** have:

1. **RLS Enabled**
   ```sql
   ALTER TABLE <table_name> ENABLE ROW LEVEL SECURITY;
   ```

2. **RLS Policies for All Operations**
   ```sql
   -- SELECT policy
   CREATE POLICY <table>_select_policy ON <table_name>
     FOR SELECT
     USING (tenant_id = current_setting('app.current_tenant_id')::uuid);
   
   -- INSERT policy
   CREATE POLICY <table>_insert_policy ON <table_name>
     FOR INSERT
     WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);
   
   -- UPDATE policy
   CREATE POLICY <table>_update_policy ON <table_name>
     FOR UPDATE
     USING (tenant_id = current_setting('app.current_tenant_id')::uuid);
   
   -- DELETE policy
   CREATE POLICY <table>_delete_policy ON <table_name>
     FOR DELETE
     USING (tenant_id = current_setting('app.current_tenant_id')::uuid);
   ```

### 2. JOIN Queries and Tenant Isolation

**CRITICAL**: JOIN queries can accidentally bypass RLS if not properly configured.

#### The Problem

```sql
-- ❌ DANGEROUS: This JOIN might leak data if RLS is not on BOTH tables
SELECT i.*, u.email 
FROM incidents i 
JOIN users u ON i.assigned_to = u.id;
```

If `users` table doesn't have RLS or has misconfigured policies, tenant 1 could see tenant 2's user data through the JOIN.

#### The Solution

1. **Ensure RLS on ALL tables in the JOIN**
2. **Test cross-tenant JOIN attempts** (should return 0 rows)
3. **Use explicit tenant filtering when possible**

```sql
-- ✅ SAFE: Both tables have RLS, explicit filtering
SELECT i.*, u.email 
FROM incidents i 
JOIN users u ON i.assigned_to = u.id 
WHERE i.tenant_id = current_setting('app.current_tenant_id')::uuid
AND u.tenant_id = current_setting('app.current_tenant_id')::uuid;
```

### 3. Views Must Enforce Tenant Isolation

Views can bypass RLS if not carefully designed.

#### Creating Secure Views

```sql
-- ❌ DANGEROUS: View without tenant filtering
CREATE VIEW incident_summary AS
SELECT i.id, i.title, u.email
FROM incidents i
JOIN users u ON i.assigned_to = u.id;

-- ✅ SAFE: View with explicit tenant filtering
CREATE VIEW incident_summary AS
SELECT i.id, i.title, u.email
FROM incidents i
JOIN users u ON i.assigned_to = u.id
WHERE i.tenant_id = current_setting('app.current_tenant_id')::uuid
AND u.tenant_id = current_setting('app.current_tenant_id')::uuid;
```

### 4. Subqueries and CTEs

Subqueries and Common Table Expressions (CTEs) inherit RLS policies but should be tested.

```sql
-- Subquery - RLS applies to inner query
SELECT * FROM incidents
WHERE assigned_to IN (
  SELECT id FROM users WHERE role = 'admin'
);

-- CTE - RLS applies to each CTE
WITH tenant_users AS (
  SELECT * FROM users
), tenant_incidents AS (
  SELECT * FROM incidents
)
SELECT * FROM tenant_incidents ti
JOIN tenant_users tu ON ti.assigned_to = tu.id;
```

## Testing Framework

### 1. SQL-Based Tests (`scripts/test_rls_policies.sql`)

Comprehensive SQL tests that validate:
- Direct table access isolation
- JOIN query isolation on both sides
- Cross-tenant access prevention (SELECT, UPDATE, DELETE)
- Complex multi-table JOINs
- Subquery isolation
- View-based access
- Aggregate queries
- CTEs
- UNION queries
- Window functions

**Run tests:**
```bash
psql $DATABASE_URL -f scripts/test_rls_policies.sql
```

### 2. Code-Level Audit (`scripts/audit_rls_queries.ts`)

Static analysis tool that scans TypeScript/JavaScript code for:
- Queries on tenant-aware tables without filtering
- JOIN queries that might bypass isolation
- Subqueries that could leak data
- Views without proper tenant filtering

**Run audit:**
```bash
pnpm run audit:rls
```

### 3. New Table Validation (`scripts/check-new-tables-rls.ts`)

Checks that all tables with `tenant_id` have:
- RLS enabled
- RLS policies defined
- Proper migration file configuration

**Run check:**
```bash
pnpm run check:new-tables
```

### 4. Unit Tests (`tests/security/rls-policy-validation.test.ts`)

Jest/Vitest tests that validate:
- Database RLS configuration
- Tenant isolation in direct queries
- JOIN query isolation
- Subquery isolation
- Complex multi-table scenarios
- Performance impact

**Run tests:**
```bash
pnpm run test:rls
```

## CI/CD Integration

### GitHub Actions Workflow

The `.github/workflows/rls-security-check.yml` workflow runs on:
- Every push to `main` or `develop`
- Every pull request
- Daily at 2 AM UTC

**Workflow Steps:**
1. Setup test database with RLS policies
2. Check new tables for RLS compliance
3. Run comprehensive SQL RLS tests
4. Run code-level RLS audit
5. Run unit tests
6. Check for RLS bypass patterns
7. Validate JOIN queries
8. Generate security reports
9. Comment on PR with results
10. Fail build on critical issues

### PR Checks

Pull requests are automatically checked for:
- New tables without RLS
- Migration files without RLS configuration
- Code with potential RLS bypasses
- JOIN queries without proper filtering

**The build will FAIL if:**
- Any table with `tenant_id` lacks RLS
- High-severity code issues are found
- SQL validation tests fail
- RLS bypass patterns are detected

## Development Guidelines

### Adding a New Table

When creating a new table with `tenant_id`:

1. **In the migration file, include:**
   ```sql
   BEGIN;
   
   -- Create table
   CREATE TABLE my_new_table (
     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
     tenant_id UUID NOT NULL REFERENCES tenants(id),
     -- other columns...
   );
   
   -- Enable RLS
   ALTER TABLE my_new_table ENABLE ROW LEVEL SECURITY;
   
   -- Create policies
   CREATE POLICY my_new_table_tenant_isolation ON my_new_table
     FOR ALL
     USING (tenant_id = current_setting('app.current_tenant_id')::uuid);
   
   COMMIT;
   ```

2. **Test the table:**
   - Add test cases to `scripts/test_rls_policies.sql`
   - Run `pnpm run check:new-tables`
   - Verify in unit tests

### Writing Queries with JOINs

1. **Always verify both tables have RLS:**
   ```sql
   SELECT rowsecurity FROM pg_tables 
   WHERE tablename IN ('table1', 'table2');
   ```

2. **Test cross-tenant access:**
   ```sql
   -- Set tenant 1 context
   SELECT set_config('app.current_tenant_id', '<tenant1_id>', false);
   
   -- Try to access tenant 2 data via JOIN
   SELECT COUNT(*) FROM table1 t1
   JOIN table2 t2 ON t1.ref_id = t2.id
   WHERE t1.id IN ('<tenant2_ids>');
   -- Should return 0
   ```

3. **Add explicit filtering when possible:**
   ```sql
   SELECT * FROM table1 t1
   JOIN table2 t2 ON t1.ref_id = t2.id
   WHERE t1.tenant_id = current_setting('app.current_tenant_id')::uuid
   AND t2.tenant_id = current_setting('app.current_tenant_id')::uuid;
   ```

### Creating Views

1. **Always include tenant filtering:**
   ```sql
   CREATE VIEW my_view AS
   SELECT t1.*, t2.name
   FROM table1 t1
   JOIN table2 t2 ON t1.ref_id = t2.id
   WHERE t1.tenant_id = current_setting('app.current_tenant_id')::uuid
   AND t2.tenant_id = current_setting('app.current_tenant_id')::uuid;
   ```

2. **Test the view:**
   ```sql
   -- Set tenant 1 context
   SELECT set_config('app.current_tenant_id', '<tenant1_id>', false);
   SELECT COUNT(*) FROM my_view; -- Should only see tenant 1 data
   
   -- Set tenant 2 context
   SELECT set_config('app.current_tenant_id', '<tenant2_id>', false);
   SELECT COUNT(*) FROM my_view; -- Should only see tenant 2 data
   ```

## Common Pitfalls

### 1. Forgetting RLS on Lookup Tables

Even small lookup tables need RLS if they have `tenant_id`:

```sql
-- ❌ WRONG: Lookup table without RLS
CREATE TABLE incident_types (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL,
  name TEXT NOT NULL
);

-- ✅ CORRECT: Lookup table with RLS
CREATE TABLE incident_types (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL,
  name TEXT NOT NULL
);
ALTER TABLE incident_types ENABLE ROW LEVEL SECURITY;
CREATE POLICY incident_types_isolation ON incident_types
  FOR ALL USING (tenant_id = current_setting('app.current_tenant_id')::uuid);
```

### 2. SECURITY DEFINER Functions

Functions with `SECURITY DEFINER` bypass RLS. Use with extreme caution:

```sql
-- ⚠️  DANGEROUS: This function bypasses RLS
CREATE FUNCTION get_all_incidents()
RETURNS SETOF incidents
SECURITY DEFINER
AS $$
  SELECT * FROM incidents; -- Sees ALL tenants!
$$ LANGUAGE SQL;

-- ✅ SAFE: Include tenant filtering
CREATE FUNCTION get_tenant_incidents()
RETURNS SETOF incidents
SECURITY DEFINER
AS $$
  SELECT * FROM incidents 
  WHERE tenant_id = current_setting('app.current_tenant_id')::uuid;
$$ LANGUAGE SQL;
```

### 3. Batch Operations

Batch operations must respect tenant boundaries:

```sql
-- ❌ DANGEROUS: Could affect multiple tenants
UPDATE incidents SET status = 'closed' WHERE severity = 'low';

-- ✅ SAFE: Explicit tenant filtering
UPDATE incidents SET status = 'closed' 
WHERE severity = 'low' 
AND tenant_id = current_setting('app.current_tenant_id')::uuid;
```

## Monitoring and Auditing

### Check RLS Status

```sql
-- List all tables and their RLS status
SELECT schemaname, tablename, rowsecurity 
FROM pg_tables 
WHERE schemaname = 'public'
ORDER BY tablename;

-- List all RLS policies
SELECT schemaname, tablename, policyname, cmd, qual
FROM pg_policies 
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- Find tables with tenant_id but no RLS
SELECT t.table_name
FROM information_schema.tables t
WHERE t.table_schema = 'public'
AND EXISTS (
  SELECT 1 FROM information_schema.columns c 
  WHERE c.table_name = t.table_name 
  AND c.column_name = 'tenant_id'
)
AND NOT EXISTS (
  SELECT 1 FROM pg_tables pt
  WHERE pt.tablename = t.table_name
  AND pt.rowsecurity = true
);
```

### Audit Logs

All RLS policy changes are logged:

```sql
SELECT * FROM security_audit_log
WHERE event_type = 'rls_policy_update'
ORDER BY created_at DESC;
```

## Emergency Procedures

### If RLS Bypass is Suspected

1. **Immediately investigate:**
   ```bash
   pnpm run audit:rls
   pnpm run test:rls
   ```

2. **Check recent changes:**
   ```bash
   git log --all --grep="RLS\|tenant" --oneline -20
   ```

3. **Verify database state:**
   ```sql
   -- Check all tables have RLS
   SELECT tablename FROM pg_tables 
   WHERE schemaname = 'public' 
   AND rowsecurity = false
   AND tablename IN (
     SELECT table_name FROM information_schema.columns 
     WHERE column_name = 'tenant_id'
   );
   ```

4. **Run comprehensive tests:**
   ```bash
   psql $DATABASE_URL -f scripts/test_rls_policies.sql
   ```

### Rollback Procedure

If a migration breaks RLS:

1. **Identify the problematic migration**
2. **Create a rollback migration:**
   ```sql
   BEGIN;
   
   -- Re-enable RLS
   ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;
   
   -- Recreate policies
   CREATE POLICY <table>_isolation ON <table>
     FOR ALL USING (tenant_id = current_setting('app.current_tenant_id')::uuid);
   
   COMMIT;
   ```

3. **Test thoroughly before deploying**

## Resources

- [PostgreSQL RLS Documentation](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [Supabase RLS Guide](https://supabase.com/docs/guides/auth/row-level-security)
- Internal: `migrations/005_granular_rls_policies.sql`
- Internal: `scripts/test_rls_policies.sql`

## Support

For RLS-related questions or issues:
1. Check this guide
2. Run the test suite
3. Review recent audit logs
4. Contact the security team

---

**Remember: RLS is our last line of defense against data leaks. Never compromise on RLS implementation.**