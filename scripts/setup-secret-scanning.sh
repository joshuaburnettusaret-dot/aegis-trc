#!/bin/bash

# Setup Secret Scanning for Aegis Dashboard
# This script installs and configures secret scanning tools

set -e

echo "🔐 Setting up secret scanning for Aegis Dashboard..."

# Check if running in CI environment
if [ "$CI" = "true" ]; then
    echo "📋 Running in CI environment"
    CI_MODE=true
else
    echo "💻 Running in local development environment"
    CI_MODE=false
fi

# Install Gitleaks
echo "📦 Installing Gitleaks..."
if command -v gitleaks &> /dev/null; then
    echo "✅ Gitleaks already installed"
    gitleaks version
else
    if [[ "$OSTYPE" == "darwin"* ]]; then
        # macOS
        if command -v brew &> /dev/null; then
            brew install gitleaks
        else
            echo "❌ Homebrew not found. Please install Gitleaks manually."
            exit 1
        fi
    elif [[ "$OSTYPE" == "linux-gnu"* ]]; then
        # Linux
        GITLEAKS_VERSION="8.18.0"
        wget -O gitleaks.tar.gz "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"
        tar -xzf gitleaks.tar.gz
        sudo mv gitleaks /usr/local/bin/
        rm gitleaks.tar.gz
    else
        echo "❌ Unsupported operating system: $OSTYPE"
        exit 1
    fi
fi

# Install TruffleHog (if not in CI)
if [ "$CI_MODE" = "false" ]; then
    echo "📦 Installing TruffleHog..."
    if command -v trufflehog &> /dev/null; then
        echo "✅ TruffleHog already installed"
        trufflehog --version
    else
        if [[ "$OSTYPE" == "darwin"* ]]; then
            # macOS
            if command -v brew &> /dev/null; then
                brew install trufflesecurity/trufflehog/trufflehog
            else
                echo "❌ Homebrew not found. Please install TruffleHog manually."
                exit 1
            fi
        elif [[ "$OSTYPE" == "linux-gnu"* ]]; then
            # Linux
            TRUFFLEHOG_VERSION="3.63.2"
            wget -O trufflehog.tar.gz "https://github.com/trufflesecurity/trufflehog/releases/download/v${TRUFFLEHOG_VERSION}/trufflehog_${TRUFFLEHOG_VERSION}_linux_amd64.tar.gz"
            tar -xzf trufflehog.tar.gz
            sudo mv trufflehog /usr/local/bin/
            rm trufflehog.tar.gz
        fi
    fi
fi

# Create pre-commit hook
echo "🪝 Setting up pre-commit hook..."
mkdir -p .git/hooks

cat > .git/hooks/pre-commit << 'EOF'
#!/bin/bash

# Pre-commit hook for secret scanning
echo "🔍 Running secret scan before commit..."

# Run Gitleaks on staged files
if ! gitleaks protect --staged --verbose; then
    echo "❌ Secret scan failed! Commit blocked."
    echo "Please remove any detected secrets and try again."
    exit 1
fi

echo "✅ Secret scan passed!"
exit 0
EOF

chmod +x .git/hooks/pre-commit

# Run initial scan
echo "🔍 Running initial secret scan..."
if gitleaks detect --source . --verbose; then
    echo "✅ No secrets detected in repository"
else
    echo "⚠️  Secrets detected! Please review and remove them."
    echo "Use 'pnpm run security:scan' to run the scan again."
fi

# Create security documentation
echo "📚 Creating security documentation..."
cat > SECURITY.md << 'EOF'
# Security Policy

## Secret Management

This repository uses automated secret scanning to prevent accidental exposure of sensitive information.

### Tools Used

- **Gitleaks**: Detects secrets in git repositories
- **TruffleHog**: Finds and verifies secrets in various sources

### Pre-commit Hooks

A pre-commit hook automatically scans for secrets before each commit. If secrets are detected, the commit will be blocked.

### CI/CD Integration

Our CI/CD pipeline includes secret scanning that will:
- Block any pull request containing secrets
- Prevent deployment of code with exposed secrets
- Generate security reports for review

### Key Rotation

We have automated key rotation in place:
- Supabase keys are rotated every 30 days
- Rotated keys are stored securely in our vault system
- Notifications are sent when rotation completes

### Reporting Security Issues

If you discover a security vulnerability, please report it to:
- Email: security@aegis-dashboard.com
- Use our private security reporting feature on GitHub

### Best Practices

1. Never commit secrets directly to the repository
2. Use environment variables for all sensitive configuration
3. Use the provided `.env.example` as a template
4. Regularly rotate API keys and tokens
5. Monitor for unauthorized access to secrets

### Emergency Response

If secrets are accidentally committed:
1. Immediately rotate the exposed secrets
2. Remove the secrets from git history using `git filter-branch` or BFG
3. Notify the security team
4. Review access logs for potential unauthorized use
EOF

echo "✅ Secret scanning setup complete!"
echo ""
echo "Next steps:"
echo "1. Copy .env.example to .env and fill in your values"
echo "2. Run 'pnpm run security:scan' to verify no secrets are present"
echo "3. Set up your vault provider credentials"
echo "4. Test key rotation with 'pnpm run rotate-keys:dry-run'"
echo ""
echo "For more information, see SECURITY.md"