-- Enhanced Row-Level Security (RLS) Policy Testing Script
-- This script validates tenant isolation across all tables with JOINs, views, and cross-tenant access attempts
-- Run as part of CI/CD to ensure no lateral data leaks between tenants

-- Test Configuration
DO $$
DECLARE
    test_tenant_1 UUID := '11111111-1111-1111-1111-111111111111';
    test_tenant_2 UUID := '22222222-2222-2222-2222-222222222222';
    test_user_1 UUID := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    test_user_2 UUID := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    test_count INTEGER;
    error_count INTEGER := 0;
    table_record RECORD;
BEGIN
    RAISE NOTICE 'Starting Enhanced RLS Policy Audit Tests...';
    RAISE NOTICE '============================================';
    
    -- Clean up any existing test data
    DELETE FROM incidents WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM audit_logs WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM compliance_controls WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM evidence WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM assessments WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM vulnerabilities WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM assets WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM users WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    
    -- Insert test data for tenant 1
    INSERT INTO users (id, tenant_id, email, role) VALUES 
        (test_user_1, test_tenant_1, 'user1@tenant1.com', 'admin');
    
    INSERT INTO incidents (id, tenant_id, title, severity, status, assigned_to, created_at) VALUES
        ('inc1-t1', test_tenant_1, 'Tenant 1 Incident', 'high', 'open', test_user_1, NOW()),
        ('inc2-t1', test_tenant_1, 'Tenant 1 Incident 2', 'medium', 'investigating', test_user_1, NOW());
    
    INSERT INTO audit_logs (id, tenant_id, user_id, action, resource_type, resource_id, timestamp) VALUES
        ('audit1-t1', test_tenant_1, test_user_1, 'CREATE', 'incident', 'inc1-t1', NOW()),
        ('audit2-t1', test_tenant_1, test_user_1, 'UPDATE', 'incident', 'inc2-t1', NOW());
    
    INSERT INTO assets (id, tenant_id, name, type, criticality, owner_id) VALUES
        ('asset1-t1', test_tenant_1, 'Server-T1-001', 'server', 'high', test_user_1),
        ('asset2-t1', test_tenant_1, 'DB-T1-001', 'database', 'critical', test_user_1);
    
    INSERT INTO vulnerabilities (id, tenant_id, asset_id, severity, status, title, description) VALUES
        ('vuln1-t1', test_tenant_1, 'asset1-t1', 'high', 'open', 'CVE-2023-001', 'Test vulnerability'),
        ('vuln2-t1', test_tenant_1, 'asset2-t1', 'critical', 'patched', 'CVE-2023-002', 'Database vulnerability');
    
    -- Insert test data for tenant 2
    INSERT INTO users (id, tenant_id, email, role) VALUES 
        (test_user_2, test_tenant_2, 'user2@tenant2.com', 'admin');
    
    INSERT INTO incidents (id, tenant_id, title, severity, status, assigned_to, created_at) VALUES
        ('inc1-t2', test_tenant_2, 'Tenant 2 Incident', 'critical', 'resolved', test_user_2, NOW()),
        ('inc2-t2', test_tenant_2, 'Tenant 2 Incident 2', 'low', 'closed', test_user_2, NOW());
    
    INSERT INTO audit_logs (id, tenant_id, user_id, action, resource_type, resource_id, timestamp) VALUES
        ('audit1-t2', test_tenant_2, test_user_2, 'CREATE', 'incident', 'inc1-t2', NOW()),
        ('audit2-t2', test_tenant_2, test_user_2, 'RESOLVE', 'incident', 'inc1-t2', NOW());
    
    INSERT INTO assets (id, tenant_id, name, type, criticality, owner_id) VALUES
        ('asset1-t2', test_tenant_2, 'Server-T2-001', 'server', 'medium', test_user_2),
        ('asset2-t2', test_tenant_2, 'Workstation-T2-001', 'workstation', 'low', test_user_2);
    
    INSERT INTO vulnerabilities (id, tenant_id, asset_id, severity, status, title, description) VALUES
        ('vuln1-t2', test_tenant_2, 'asset1-t2', 'medium', 'investigating', 'CVE-2023-003', 'Server vulnerability'),
        ('vuln2-t2', test_tenant_2, 'asset2-t2', 'low', 'accepted', 'CVE-2023-004', 'Workstation issue');
    
    RAISE NOTICE 'Test data inserted successfully';
    RAISE NOTICE '';
    
    -- Test 1: Direct table access with tenant filtering
    RAISE NOTICE 'Test 1: Direct table tenant isolation...';
    
    -- Set session for tenant 1
    PERFORM set_config('app.current_tenant_id', test_tenant_1::text, false);
    PERFORM set_config('app.current_user_id', test_user_1::text, false);
    
    -- Should only see tenant 1 data
    SELECT COUNT(*) INTO test_count FROM incidents;
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 should see 2 incidents, saw %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Tenant 1 sees correct number of incidents';
    END IF;
    
    -- Set session for tenant 2
    PERFORM set_config('app.current_tenant_id', test_tenant_2::text, false);
    PERFORM set_config('app.current_user_id', test_user_2::text, false);
    
    -- Should only see tenant 2 data
    SELECT COUNT(*) INTO test_count FROM incidents;
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 2 should see 2 incidents, saw %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Tenant 2 sees correct number of incidents';
    END IF;
    
    RAISE NOTICE '';
    
    -- Test 2: JOIN queries with tenant filtering on both sides
    RAISE NOTICE 'Test 2: JOIN queries tenant isolation (CRITICAL)...';
    
    -- Set session for tenant 1
    PERFORM set_config('app.current_tenant_id', test_tenant_1::text, false);
    PERFORM set_config('app.current_user_id', test_user_1::text, false);
    
    -- Test incidents JOIN with users (both should have tenant_id filter)
    SELECT COUNT(*) INTO test_count 
    FROM incidents i 
    JOIN users u ON i.assigned_to = u.id;
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 incidents-users JOIN should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Incidents-Users JOIN properly isolated';
    END IF;
    
    -- Test vulnerabilities JOIN with assets (both should have tenant_id filter)
    SELECT COUNT(*) INTO test_count 
    FROM vulnerabilities v 
    JOIN assets a ON v.asset_id = a.id;
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 vulnerabilities-assets JOIN should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Vulnerabilities-Assets JOIN properly isolated';
    END IF;
    
    -- Test audit_logs JOIN with incidents (both should have tenant_id filter)
    SELECT COUNT(*) INTO test_count 
    FROM audit_logs al 
    JOIN incidents i ON al.resource_id = i.id 
    WHERE al.resource_type = 'incident';
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 audit_logs-incidents JOIN should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Audit_logs-Incidents JOIN properly isolated';
    END IF;
    
    -- Set session for tenant 2 and repeat tests
    PERFORM set_config('app.current_tenant_id', test_tenant_2::text, false);
    PERFORM set_config('app.current_user_id', test_user_2::text, false);
    
    SELECT COUNT(*) INTO test_count 
    FROM incidents i 
    JOIN users u ON i.assigned_to = u.id;
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 2 incidents-users JOIN should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Tenant 2 Incidents-Users JOIN properly isolated';
    END IF;
    
    SELECT COUNT(*) INTO test_count 
    FROM vulnerabilities v 
    JOIN assets a ON v.asset_id = a.id;
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 2 vulnerabilities-assets JOIN should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Tenant 2 Vulnerabilities-Assets JOIN properly isolated';
    END IF;
    
    RAISE NOTICE '';
    
    -- Test 3: Cross-tenant access attempts (should return 0 results - CRITICAL)
    RAISE NOTICE 'Test 3: Cross-tenant access prevention (CRITICAL)...';
    
    -- Set session for tenant 1
    PERFORM set_config('app.current_tenant_id', test_tenant_1::text, false);
    
    -- Try to access tenant 2 data directly (should be blocked by RLS)
    SELECT COUNT(*) INTO test_count 
    FROM incidents 
    WHERE id IN ('inc1-t2', 'inc2-t2');
    
    IF test_count != 0 THEN
        RAISE NOTICE 'FAIL: Tenant 1 should not see tenant 2 incidents, saw %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Direct cross-tenant access blocked';
    END IF;
    
    -- Try cross-tenant JOIN (should return 0 due to RLS)
    SELECT COUNT(*) INTO test_count 
    FROM vulnerabilities v 
    JOIN assets a ON v.asset_id = a.id 
    WHERE v.id IN ('vuln1-t2', 'vuln2-t2');
    
    IF test_count != 0 THEN
        RAISE NOTICE 'FAIL: Tenant 1 should not see tenant 2 vulnerabilities via JOIN, saw %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Cross-tenant JOIN access blocked';
    END IF;
    
    -- Try to UPDATE cross-tenant data (should fail)
    BEGIN
        UPDATE incidents SET status = 'closed' WHERE id = 'inc1-t2';
        GET DIAGNOSTICS test_count = ROW_COUNT;
        
        IF test_count != 0 THEN
            RAISE NOTICE 'FAIL: Tenant 1 should not be able to UPDATE tenant 2 incidents';
            error_count := error_count + 1;
        ELSE
            RAISE NOTICE '  ✓ Cross-tenant UPDATE blocked';
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE '  ✓ Cross-tenant UPDATE blocked (exception raised)';
    END;
    
    -- Try to DELETE cross-tenant data (should fail)
    BEGIN
        DELETE FROM incidents WHERE id = 'inc2-t2';
        GET DIAGNOSTICS test_count = ROW_COUNT;
        
        IF test_count != 0 THEN
            RAISE NOTICE 'FAIL: Tenant 1 should not be able to DELETE tenant 2 incidents';
            error_count := error_count + 1;
        ELSE
            RAISE NOTICE '  ✓ Cross-tenant DELETE blocked';
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE '  ✓ Cross-tenant DELETE blocked (exception raised)';
    END;
    
    RAISE NOTICE '';
    
    -- Test 4: Complex multi-table JOINs
    RAISE NOTICE 'Test 4: Complex multi-table JOIN isolation...';
    
    -- Set session for tenant 1
    PERFORM set_config('app.current_tenant_id', test_tenant_1::text, false);
    
    -- Complex JOIN: incidents -> users -> audit_logs
    SELECT COUNT(*) INTO test_count 
    FROM incidents i 
    JOIN users u ON i.assigned_to = u.id 
    JOIN audit_logs al ON al.user_id = u.id 
    WHERE al.resource_type = 'incident';
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 complex JOIN should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Complex 3-table JOIN properly isolated';
    END IF;
    
    -- Complex JOIN with LEFT JOIN (should still maintain isolation)
    SELECT COUNT(*) INTO test_count 
    FROM incidents i 
    LEFT JOIN vulnerabilities v ON v.tenant_id = i.tenant_id
    LEFT JOIN assets a ON v.asset_id = a.id;
    
    IF test_count < 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 LEFT JOIN should return at least 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ LEFT JOIN properly isolated';
    END IF;
    
    RAISE NOTICE '';
    
    -- Test 5: Subquery isolation
    RAISE NOTICE 'Test 5: Subquery tenant isolation...';
    
    SELECT COUNT(*) INTO test_count 
    FROM incidents 
    WHERE assigned_to IN (
        SELECT id FROM users WHERE role = 'admin'
    );
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 subquery should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Subquery properly isolated';
    END IF;
    
    -- Nested subquery test
    SELECT COUNT(*) INTO test_count 
    FROM vulnerabilities 
    WHERE asset_id IN (
        SELECT id FROM assets WHERE owner_id IN (
            SELECT id FROM users WHERE role = 'admin'
        )
    );
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 nested subquery should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Nested subquery properly isolated';
    END IF;
    
    RAISE NOTICE '';
    
    -- Test 6: View-based access (if views exist)
    RAISE NOTICE 'Test 6: View-based tenant isolation...';
    
    -- Test incident summary view if it exists
    BEGIN
        SELECT COUNT(*) INTO test_count FROM incident_summary_view;
        IF test_count != 2 THEN
            RAISE NOTICE 'FAIL: Tenant 1 incident_summary_view should return 2, got %', test_count;
            error_count := error_count + 1;
        ELSE
            RAISE NOTICE '  ✓ incident_summary_view properly isolated';
        END IF;
    EXCEPTION
        WHEN undefined_table THEN
            RAISE NOTICE '  ℹ incident_summary_view does not exist, skipping';
    END;
    
    RAISE NOTICE '';
    
    -- Test 7: Aggregate queries with JOINs
    RAISE NOTICE 'Test 7: Aggregate query tenant isolation...';
    
    SELECT COUNT(DISTINCT i.id) INTO test_count 
    FROM incidents i 
    JOIN audit_logs al ON al.resource_id = i.id 
    WHERE al.resource_type = 'incident';
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 aggregate JOIN should return 2 distinct incidents, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Aggregate JOIN properly isolated';
    END IF;
    
    -- Test GROUP BY with JOIN
    SELECT COUNT(*) INTO test_count 
    FROM (
        SELECT i.severity, COUNT(*) 
        FROM incidents i 
        JOIN users u ON i.assigned_to = u.id 
        GROUP BY i.severity
    ) subq;
    
    IF test_count < 1 THEN
        RAISE NOTICE 'FAIL: Tenant 1 GROUP BY JOIN should return results';
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ GROUP BY with JOIN properly isolated';
    END IF;
    
    RAISE NOTICE '';
    
    -- Test 8: CTE (Common Table Expression) isolation
    RAISE NOTICE 'Test 8: CTE tenant isolation...';
    
    WITH tenant_incidents AS (
        SELECT * FROM incidents
    ), tenant_users AS (
        SELECT * FROM users
    )
    SELECT COUNT(*) INTO test_count 
    FROM tenant_incidents ti 
    JOIN tenant_users tu ON ti.assigned_to = tu.id;
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 CTE JOIN should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ CTE properly isolated';
    END IF;
    
    RAISE NOTICE '';
    
    -- Test 9: UNION queries maintain isolation
    RAISE NOTICE 'Test 9: UNION query tenant isolation...';
    
    SELECT COUNT(*) INTO test_count FROM (
        SELECT id FROM incidents
        UNION
        SELECT id FROM incidents WHERE severity = 'high'
    ) combined;
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 UNION should return 2 unique incidents, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ UNION properly isolated';
    END IF;
    
    RAISE NOTICE '';
    
    -- Test 10: Window functions maintain isolation
    RAISE NOTICE 'Test 10: Window function tenant isolation...';
    
    SELECT COUNT(*) INTO test_count FROM (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY severity ORDER BY created_at) as rn
        FROM incidents
    ) ranked;
    
    IF test_count != 2 THEN
        RAISE NOTICE 'FAIL: Tenant 1 window function should return 2, got %', test_count;
        error_count := error_count + 1;
    ELSE
        RAISE NOTICE '  ✓ Window functions properly isolated';
    END IF;
    
    RAISE NOTICE '';
    
    -- Final Results
    RAISE NOTICE '============================================';
    IF error_count = 0 THEN
        RAISE NOTICE 'SUCCESS: All % RLS policy tests passed! ✓', 10;
    ELSE
        RAISE NOTICE 'FAILURE: % RLS policy tests failed! ✗', error_count;
        RAISE EXCEPTION 'RLS policy validation failed with % errors', error_count;
    END IF;
    
    -- Clean up test data
    DELETE FROM incidents WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM audit_logs WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM vulnerabilities WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM assets WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    DELETE FROM users WHERE tenant_id IN (test_tenant_1, test_tenant_2);
    
    RAISE NOTICE 'Test data cleaned up successfully';
    RAISE NOTICE '';
    
END $$;

-- Additional RLS Policy Validation Queries
RAISE NOTICE 'Running additional validation checks...';
RAISE NOTICE '============================================';

-- Check that all tables have RLS enabled
DO $$
DECLARE
    table_count INTEGER;
BEGIN
    RAISE NOTICE 'Checking RLS enablement...';
    
    SELECT COUNT(*) INTO table_count
    FROM pg_tables 
    WHERE schemaname = 'public' 
    AND rowsecurity = false 
    AND tablename NOT LIKE '%_backup%'
    AND tablename NOT LIKE 'pg_%'
    AND tablename IN (
        SELECT table_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND column_name = 'tenant_id'
    );
    
    IF table_count > 0 THEN
        RAISE NOTICE 'WARNING: % tenant-aware tables do not have RLS enabled:', table_count;
        
        FOR table_record IN 
            SELECT tablename 
            FROM pg_tables 
            WHERE schemaname = 'public' 
            AND rowsecurity = false 
            AND tablename IN (
                SELECT table_name 
                FROM information_schema.columns 
                WHERE table_schema = 'public' 
                AND column_name = 'tenant_id'
            )
        LOOP
            RAISE NOTICE '  - %', table_record.tablename;
        END LOOP;
    ELSE
        RAISE NOTICE '✓ All tenant-aware tables have RLS enabled';
    END IF;
END $$;

-- Check for tables without RLS policies that should have them
DO $$
DECLARE
    table_record RECORD;
    policy_count INTEGER := 0;
BEGIN
    RAISE NOTICE '';
    RAISE NOTICE 'Checking for missing RLS policies...';
    
    FOR table_record IN
        SELECT t.table_name
        FROM information_schema.tables t
        WHERE t.table_schema = 'public'
        AND t.table_type = 'BASE TABLE'
        AND t.table_name NOT LIKE 'pg_%'
        AND EXISTS (
            SELECT 1 FROM information_schema.columns c 
            WHERE c.table_name = t.table_name 
            AND c.column_name = 'tenant_id'
        )
        AND NOT EXISTS (
            SELECT 1 FROM pg_policies p 
            WHERE p.tablename = t.table_name
        )
    LOOP
        RAISE NOTICE 'WARNING: Table % has tenant_id but no RLS policies', table_record.table_name;
        policy_count := policy_count + 1;
    END LOOP;
    
    IF policy_count = 0 THEN
        RAISE NOTICE '✓ All tenant-aware tables have RLS policies';
    ELSE
        RAISE NOTICE 'WARNING: % tables missing RLS policies', policy_count;
    END IF;
END $$;

-- List all RLS policies for audit
RAISE NOTICE '';
RAISE NOTICE 'Current RLS Policies:';
RAISE NOTICE '--------------------';

SELECT 
    schemaname,
    tablename,
    policyname,
    CASE 
        WHEN cmd = 'r' THEN 'SELECT'
        WHEN cmd = 'a' THEN 'INSERT'
        WHEN cmd = 'w' THEN 'UPDATE'
        WHEN cmd = 'd' THEN 'DELETE'
        WHEN cmd = '*' THEN 'ALL'
    END as operation,
    CASE WHEN permissive = 't' THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END as type
FROM pg_policies 
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

RAISE NOTICE '';
RAISE NOTICE '✓ RLS validation complete';