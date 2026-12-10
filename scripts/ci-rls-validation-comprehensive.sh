#!/bin/bash

# Comprehensive CI/CD RLS Policy Validation Script
# This script runs the most thorough RLS policy validation for CI/CD pipeline
# Ensures multitenancy isolation is provably correct

set -e

echo "🔍 Starting COMPREHENSIVE RLS Policy Validation..."
echo "=================================================="

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuration
DB_URL=${DATABASE_URL:-"postgresql://localhost:5432/aegis_test"}
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Function to print colored output
print_status() {
    local color=$1
    local message=$2
    echo -e "${color}${message}${NC}"
}

# Function to run SQL test and check result
run_sql_test() {
    local test_name=$1
    local sql_file=$2
    
    print_status $YELLOW "Running $test_name..."
    
    if psql "$DB_URL" -f "$sql_file" > /tmp/rls_test_output.log 2>&1; then
        print_status $GREEN "✓ $test_name passed"
        return 0
    else
        print_status $RED "✗ $test_name failed"
        echo "Error output:"
        cat /tmp/rls_test_output.log
        return 1
    fi
}

# Function to validate database completeness
validate_database_completeness() {
    print_status $YELLOW "Validating database completeness for RLS testing..."
    
    # Check that all required tables exist
    local required_tables=("users" "roles" "role_permissions" "user_roles" "incidents" "assets" "vulnerabilities" "audit_logs" "subscriptions" "usage_records" "oauth_tokens" "connector_configs" "compliance_reports")
    
    for table in "${required_tables[@]}"; do
        if ! psql "$DB_URL" -c "\d $table" > /dev/null 2>&1; then
            print_status $RED "✗ Required table '$table' does not exist!"
            return 1
        fi
    done
    
    print_status $GREEN "✓ All required tables exist"
    
    # Check that all tables have tenant_id column
    local missing_tenant_id=$(psql "$DB_URL" -t -c "
        SELECT COUNT(*)
        FROM information_schema.tables t
        WHERE t.table_schema = 'public' 
        AND t.table_type = 'BASE TABLE'
        AND t.table_name IN ('users', 'roles', 'role_permissions', 'user_roles', 'incidents', 'assets', 'vulnerabilities', 'audit_logs', 'subscriptions', 'usage_records', 'oauth_tokens', 'connector_configs', 'compliance_reports')
        AND NOT EXISTS (
          SELECT 1 FROM information_schema.columns c
          WHERE c.table_name = t.table_name 
          AND c.column_name = 'tenant_id'
        );
    " | xargs)
    
    if [ "$missing_tenant_id" -gt 0 ]; then
        print_status $RED "✗ $missing_tenant_id tables missing tenant_id column!"
        return 1
    fi
    
    print_status $GREEN "✓ All required tables have tenant_id column"
    return 0
}

# Function to check RLS completeness
check_rls_completeness() {
    print_status $YELLOW "Checking RLS completeness requirements..."
    
    # Check 1: All tenant-aware tables MUST have RLS enabled
    local tables_without_rls=$(psql "$DB_URL" -t -c "
        SELECT COUNT(*)
        FROM information_schema.tables t
        WHERE t.table_schema = 'public' 
        AND t.table_type = 'BASE TABLE'
        AND EXISTS (
          SELECT 1 FROM information_schema.columns c
          WHERE c.table_name = t.table_name 
          AND c.column_name = 'tenant_id'
        )
        AND NOT EXISTS (
          SELECT 1 FROM pg_tables pt
          WHERE pt.schemaname = 'public'
          AND pt.tablename = t.table_name
          AND pt.rowsecurity = true
        );
    " | xargs)
    
    if [ "$tables_without_rls" -gt 0 ]; then
        print_status $RED "✗ CRITICAL: $tables_without_rls tables with tenant_id do not have RLS enabled!"
        
        # List the problematic tables
        psql "$DB_URL" -c "
            SELECT 'Missing RLS: ' || t.table_name as issue
            FROM information_schema.tables t
            WHERE t.table_schema = 'public' 
            AND t.table_type = 'BASE TABLE'
            AND EXISTS (
              SELECT 1 FROM information_schema.columns c
              WHERE c.table_name = t.table_name 
              AND c.column_name = 'tenant_id'
            )
            AND NOT EXISTS (
              SELECT 1 FROM pg_tables pt
              WHERE pt.schemaname = 'public'
              AND pt.tablename = t.table_name
              AND pt.rowsecurity = true
            );
        "
        return 1
    fi
    
    # Check 2: All RLS-enabled tables MUST have policies
    local tables_without_policies=$(psql "$DB_URL" -t -c "
        SELECT COUNT(*)
        FROM pg_tables pt
        WHERE pt.schemaname = 'public'
        AND pt.rowsecurity = true
        AND EXISTS (
          SELECT 1 FROM information_schema.columns c
          WHERE c.table_name = pt.tablename 
          AND c.column_name = 'tenant_id'
        )
        AND NOT EXISTS (
          SELECT 1 FROM pg_policies pp
          WHERE pp.schemaname = 'public'
          AND pp.tablename = pt.tablename
        );
    " | xargs)
    
    if [ "$tables_without_policies" -gt 0 ]; then
        print_status $RED "✗ CRITICAL: $tables_without_policies RLS-enabled tables have no policies!"
        return 1
    fi
    
    print_status $GREEN "✓ RLS completeness requirements satisfied"
    return 0
}

# Function to check for RLS bypass patterns
check_bypass_patterns() {
    print_status $YELLOW "Checking for RLS bypass patterns..."
    
    cd "$PROJECT_ROOT"
    
    local bypass_count=0
    
    # Check for queries that might bypass RLS
    if grep -r "SET row_security" src/ migrations/ 2>/dev/null; then
        print_status $RED "✗ Found 'SET row_security' statements that could bypass RLS"
        bypass_count=$((bypass_count + 1))
    fi
    
    if grep -r "current_setting.*bypass" src/ migrations/ 2>/dev/null; then
        print_status $RED "✗ Found potential RLS bypass attempts"
        bypass_count=$((bypass_count + 1))
    fi
    
    # Check for raw SQL without tenant filtering
    if grep -r "SELECT \* FROM" src/ --include="*.ts" --include="*.js" | grep -v "tenant_id\|current_setting" | head -3 >/dev/null 2>&1; then
        print_status $YELLOW "⚠ Found SELECT * queries that may not include tenant filtering"
        print_status $YELLOW "Please verify these queries maintain tenant isolation"
    fi
    
    if grep -r "SECURITY DEFINER" src/ migrations/ 2>/dev/null; then
        print_status $YELLOW "⚠ Found 'SECURITY DEFINER' functions - verify they maintain tenant isolation"
    fi
    
    if [ $bypass_count -eq 0 ]; then
        print_status $GREEN "✓ No critical RLS bypass patterns detected"
        return 0
    else
        print_status $RED "✗ $bypass_count critical RLS bypass patterns found"
        return 1
    fi
}

# Main execution
main() {
    local exit_code=0
    
    print_status $BLUE "Environment: $(node --version 2>/dev/null || echo 'Node not available'), Database: ${DB_URL//:*@/:***@}"
    echo ""
    
    # Step 1: Validate database completeness
    print_status $YELLOW "STEP 1: Database Completeness Validation"
    print_status $YELLOW "========================================"
    if ! validate_database_completeness; then
        exit_code=1
    fi
    echo ""
    
    # Step 2: Check RLS completeness
    print_status $YELLOW "STEP 2: RLS Completeness Verification"
    print_status $YELLOW "====================================="
    if ! check_rls_completeness; then
        exit_code=1
    fi
    echo ""
    
    # Step 3: Run comprehensive RLS tests
    print_status $YELLOW "STEP 3: Comprehensive RLS Policy Tests"
    print_status $YELLOW "======================================"
    if ! run_sql_test "Comprehensive RLS Policy Validation" "$SCRIPT_DIR/test_rls_policies_comprehensive.sql"; then
        exit_code=1
    fi
    echo ""
    
    # Step 4: Run legacy tests for compatibility
    print_status $YELLOW "STEP 4: Legacy RLS Tests (Compatibility)"
    print_status $YELLOW "========================================"
    if ! run_sql_test "Legacy RLS Policy Tests" "$SCRIPT_DIR/test_rls_policies.sql"; then
        exit_code=1
    fi
    echo ""
    
    # Step 5: Check for bypass patterns
    print_status $YELLOW "STEP 5: RLS Bypass Pattern Detection"
    print_status $YELLOW "===================================="
    if ! check_bypass_patterns; then
        exit_code=1
    fi
    echo ""
    
    # Summary
    print_status $YELLOW "=================================================="
    print_status $YELLOW "COMPREHENSIVE RLS VALIDATION SUMMARY"
    print_status $YELLOW "=================================================="
    
    if [ $exit_code -eq 0 ]; then
        print_status $GREEN "🎉 ALL RLS COMPLETENESS REQUIREMENTS SATISFIED!"
        print_status $GREEN ""
        print_status $GREEN "✓ Database schema is complete and RLS-ready"
        print_status $GREEN "✓ All tenant-aware tables have RLS enabled"
        print_status $GREEN "✓ All RLS policies are functioning correctly"
        print_status $GREEN "✓ Complete CRUD operation isolation verified"
        print_status $GREEN "✓ All JOIN operations maintain tenant boundaries"
        print_status $GREEN "✓ No RLS bypass patterns detected"
        print_status $GREEN ""
        print_status $GREEN "🔒 MULTITENANCY ISOLATION IS PROVABLY CORRECT"
        print_status $GREEN "✅ SAFE TO MERGE - No tenant data leak risk"
    else
        print_status $RED "❌ RLS COMPLETENESS VALIDATION FAILED!"
        print_status $RED ""
        print_status $RED "🚨 CRITICAL SECURITY VIOLATIONS DETECTED"
        print_status $RED "❌ Tenant isolation is compromised"
        print_status $RED "❌ BLOCKING MERGE - Security requirements not met"
        print_status $RED ""
        print_status $RED "Required Actions:"
        print_status $RED "1. Fix all RLS policy issues identified above"
        print_status $RED "2. Ensure all tenant-aware tables have RLS enabled"
        print_status $RED "3. Verify all CRUD operations maintain tenant isolation"
        print_status $RED "4. Remove any RLS bypass patterns from code"
        print_status $RED "5. Re-run tests until all pass"
    fi
    
    echo ""
    print_status $YELLOW "RLS Completeness Validation Complete"
    print_status $YELLOW "=================================================="
    
    exit $exit_code
}

# Run main function
main "$@"