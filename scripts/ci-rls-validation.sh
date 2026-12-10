#!/bin/bash

# CI/CD RLS Policy Validation Script
# This script runs comprehensive RLS policy validation as part of CI/CD pipeline

set -e

echo "🔍 Starting RLS Policy Validation..."
echo "=================================="

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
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

# Function to run TypeScript audit
run_code_audit() {
    print_status $YELLOW "Running code-level RLS audit..."
    
    cd "$PROJECT_ROOT"
    
    if npm run build > /dev/null 2>&1; then
        if node -e "
            const { RLSQueryAuditor } = require('./scripts/audit_rls_queries.ts');
            const auditor = new RLSQueryAuditor();
            const result = auditor.auditDirectory('./src');
            
            console.log('Files scanned:', result.totalFiles);
            console.log('Queries found:', result.totalQueries);
            console.log('Issues found:', result.issues.length);
            console.log('High severity:', result.summary.highSeverity);
            
            if (result.summary.highSeverity > 0) {
                console.log('CRITICAL ISSUES:');
                result.issues.filter(i => i.severity === 'high').forEach(issue => {
                    console.log('  -', issue.issue, '(' + issue.file + ':' + issue.line + ')');
                });
                process.exit(1);
            }
            
            process.exit(0);
        " 2>/dev/null; then
            print_status $GREEN "✓ Code audit passed"
            return 0
        else
            print_status $RED "✗ Code audit failed - critical RLS issues found"
            return 1
        fi
    else
        print_status $RED "✗ Code audit failed - build error"
        return 1
    fi
}

# Function to run Jest tests
run_jest_tests() {
    print_status $YELLOW "Running RLS policy tests..."
    
    cd "$PROJECT_ROOT"
    
    if npm test -- tests/security/rls-policy-validation.test.ts > /tmp/jest_output.log 2>&1; then
        print_status $GREEN "✓ Jest RLS tests passed"
        return 0
    else
        print_status $RED "✗ Jest RLS tests failed"
        echo "Test output:"
        cat /tmp/jest_output.log
        return 1
    fi
}

# Function to validate database schema
validate_schema() {
    print_status $YELLOW "Validating database schema for RLS compliance..."
    
    # Check that all required tables have RLS enabled
    local rls_check=$(psql "$DB_URL" -t -c "
        SELECT COUNT(*) 
        FROM pg_tables 
        WHERE schemaname = 'public' 
        AND tablename IN ('incidents', 'users', 'audit_logs', 'assets', 'vulnerabilities')
        AND rowsecurity = false;
    " 2>/dev/null || echo "ERROR")
    
    if [ "$rls_check" = "ERROR" ]; then
        print_status $RED "✗ Database connection failed"
        return 1
    elif [ "$rls_check" -gt 0 ]; then
        print_status $RED "✗ $rls_check tables missing RLS policies"
        return 1
    else
        print_status $GREEN "✓ All required tables have RLS enabled"
    fi
    
    # Check that all required tables have tenant_id columns
    local tenant_id_check=$(psql "$DB_URL" -t -c "
        SELECT COUNT(DISTINCT table_name) 
        FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name IN ('incidents', 'users', 'audit_logs', 'assets', 'vulnerabilities')
        AND column_name = 'tenant_id';
    " 2>/dev/null || echo "ERROR")
    
    if [ "$tenant_id_check" = "ERROR" ]; then
        print_status $RED "✗ Database connection failed"
        return 1
    elif [ "$tenant_id_check" -lt 5 ]; then
        print_status $RED "✗ Some tables missing tenant_id column"
        return 1
    else
        print_status $GREEN "✓ All required tables have tenant_id column"
    fi
    
    return 0
}

# Function to check for common RLS bypass patterns
check_bypass_patterns() {
    print_status $YELLOW "Checking for common RLS bypass patterns..."
    
    cd "$PROJECT_ROOT"
    
    # Look for potential RLS bypasses in code
    local bypass_count=0
    
    # Check for queries that might bypass RLS
    if grep -r "SET row_security" src/ 2>/dev/null; then
        print_status $RED "✗ Found 'SET row_security' statements that could bypass RLS"
        bypass_count=$((bypass_count + 1))
    fi
    
    if grep -r "SECURITY DEFINER" src/ 2>/dev/null; then
        print_status $YELLOW "⚠ Found 'SECURITY DEFINER' functions - verify they maintain tenant isolation"
    fi
    
    if grep -r "current_setting.*bypass" src/ 2>/dev/null; then
        print_status $RED "✗ Found potential RLS bypass attempts"
        bypass_count=$((bypass_count + 1))
    fi
    
    if [ $bypass_count -eq 0 ]; then
        print_status $GREEN "✓ No RLS bypass patterns detected"
        return 0
    else
        print_status $RED "✗ $bypass_count potential RLS bypass patterns found"
        return 1
    fi
}

# Main execution
main() {
    local exit_code=0
    
    print_status $YELLOW "Environment: $(node --version), Database: $DB_URL"
    echo ""
    
    # Step 1: Validate database schema
    if ! validate_schema; then
        exit_code=1
    fi
    echo ""
    
    # Step 2: Run SQL-based RLS tests
    if ! run_sql_test "SQL RLS Policy Tests" "$SCRIPT_DIR/test_rls_policies.sql"; then
        exit_code=1
    fi
    echo ""
    
    # Step 3: Run code-level audit
    if ! run_code_audit; then
        exit_code=1
    fi
    echo ""
    
    # Step 4: Run Jest tests
    if ! run_jest_tests; then
        exit_code=1
    fi
    echo ""
    
    # Step 5: Check for bypass patterns
    if ! check_bypass_patterns; then
        exit_code=1
    fi
    echo ""
    
    # Summary
    if [ $exit_code -eq 0 ]; then
        print_status $GREEN "🎉 All RLS policy validations passed!"
        print_status $GREEN "✓ Database schema compliant"
        print_status $GREEN "✓ SQL policy tests passed"
        print_status $GREEN "✓ Code audit passed"
        print_status $GREEN "✓ Unit tests passed"
        print_status $GREEN "✓ No bypass patterns detected"
    else
        print_status $RED "❌ RLS policy validation failed!"
        print_status $RED "Critical security issues detected that could allow lateral data access."
        print_status $RED "Please fix all issues before deploying to production."
    fi
    
    echo ""
    print_status $YELLOW "RLS Validation Complete"
    echo "=================================="
    
    exit $exit_code
}

# Run main function
main "$@"