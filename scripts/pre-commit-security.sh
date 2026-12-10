#!/bin/bash

# Pre-commit security check script
# This script should be added as a git pre-commit hook

set -e

echo "🔒 Running pre-commit security checks..."

# Check for secrets in staged files
echo "🔍 Scanning for secrets in staged files..."
if command -v gitleaks &> /dev/null; then
    gitleaks protect --staged --verbose
else
    echo "⚠️  Gitleaks not installed. Install with: brew install gitleaks"
fi

# Check for hardcoded Supabase credentials
echo "🔍 Checking for hardcoded Supabase credentials..."
staged_files=$(git diff --cached --name-only --diff-filter=ACM | grep -E '\.(ts|tsx|js|jsx)$' || true)

if [ -n "$staged_files" ]; then
    # Check for Supabase URLs
    if echo "$staged_files" | xargs grep -l "supabase\.co" 2>/dev/null; then
        echo "❌ Found hardcoded Supabase URLs in staged files!"
        echo "   Please use environment variables or secrets manager instead."
        exit 1
    fi
    
    # Check for JWT tokens
    if echo "$staged_files" | xargs grep -l "eyJ.*\..*\." 2>/dev/null; then
        echo "❌ Found potential JWT tokens in staged files!"
        echo "   Please remove hardcoded tokens and use secrets manager."
        exit 1
    fi
    
    # Check for service role references
    if echo "$staged_files" | xargs grep -l "service_role" 2>/dev/null; then
        echo "❌ Found service role references in staged files!"
        echo "   Ensure service role keys are not hardcoded."
        exit 1
    fi
    
    # Check for deprecated supabase.ts imports
    if echo "$staged_files" | xargs grep -l "from.*supabase\.ts" 2>/dev/null; then
        echo "❌ Found usage of deprecated supabase.ts file!"
        echo "   Please migrate to supabase-secure.ts"
        exit 1
    fi
fi

echo "✅ Security checks passed!"