# Security Guidelines for Aegis Dashboard

## Secrets Management

### ⚠️ CRITICAL: Supabase Key Security

The Aegis Dashboard has implemented secure secrets management to prevent exposure of Supabase service-role keys and other sensitive credentials.

### Key Rotation Status

**IMMEDIATE ACTION REQUIRED:**
- The hardcoded Supabase keys in `src/lib/supabase.ts` have been identified and flagged for rotation
- These keys should be considered compromised and must be rotated immediately
- New keys must be stored in a proper secrets management system (Vault, AWS Secrets Manager, etc.)

### Implementation

#### 1. Secure Supabase Client

Use the secure Supabase client instead of the deprecated one:

```typescript
// ✅ CORRECT - Use secure client
import { getSupabaseClient } from '../lib/supabase-secure';

const client = await getSupabaseClient();

// ❌ WRONG - Deprecated with hardcoded keys
import { supabase } from '../lib/supabase';
```

#### 2. Environment Configuration

**Development:**
```bash
# .env (development only)
SUPABASE_URL=your_supabase_url
SUPABASE_ANON_KEY=your_anon_key
# Never put service role key in .env files
```

**Production:**
```bash
# Use secrets manager (Vault, AWS, etc.)
SECRETS_PROVIDER=vault
VAULT_URL=https://vault.company.com
VAULT_TOKEN=hvs.your_vault_token
VAULT_PATH=secret/data/aegis
```

#### 3. Key Rotation

Run the key rotation script:
```bash
npm run keys:rotate
```

Or manually:
1. Generate new keys in Supabase dashboard
2. Update secrets manager
3. Deploy new configuration
4. Revoke old keys

### Security Scanning

#### Automated Scanning

The project includes automated security scanning:

- **Gitleaks**: Scans for secrets in commits
- **TruffleHog**: Advanced secret detection
- **Custom checks**: Supabase-specific validation

#### Manual Scanning

Run security scans locally:

```bash
# Scan entire repository
npm run security:scan

# Scan staged files only
npm run security:scan-staged

# Validate key rotation setup
npm run keys:validate
```

#### Pre-commit Hooks

Install the pre-commit security hook:

```bash
# Copy the security check script to git hooks
cp scripts/pre-commit-security.sh .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
```

### CI/CD Integration

The GitHub Actions workflow automatically:

1. Scans for secrets on every push/PR
2. Validates proper secrets management usage
3. Runs dependency security audits
4. Tests key rotation functionality

### Secrets Manager Configuration

#### HashiCorp Vault

```typescript
const config = {
  provider: 'vault',
  vaultUrl: 'https://vault.company.com',
  vaultToken: process.env.VAULT_TOKEN,
  vaultPath: 'secret/data/aegis'
};
```

#### AWS Secrets Manager

```typescript
const config = {
  provider: 'aws',
  awsRegion: 'us-east-1'
};
```

### Best Practices

1. **Never commit secrets**: Use `.gitignore` and secret scanning
2. **Rotate regularly**: Implement automated key rotation
3. **Principle of least privilege**: Use anon keys in client, service role only on server
4. **Monitor access**: Log and audit secret access
5. **Encrypt in transit**: Always use HTTPS/TLS
6. **Separate environments**: Different keys for dev/staging/prod

### Incident Response

If keys are compromised:

1. **Immediate**: Revoke compromised keys in Supabase dashboard
2. **Generate**: Create new keys
3. **Update**: Deploy new keys via secrets manager
4. **Audit**: Review access logs for unauthorized usage
5. **Monitor**: Watch for suspicious activity

### Compliance

Key management and rotation practices here are intended to help an operator meet the key-management controls found in frameworks such as SOC 2 and ISO 27001. AEGIS-TRC itself holds no SOC 2, ISO 27001 or other third-party certification.

### Contact

For security issues:
- Create a private security advisory on GitHub
- Email: security@aegis-dashboard.com
- Slack: #security-alerts

### Resources

- [Supabase Security Best Practices](https://supabase.com/docs/guides/platform/security)
- [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
- [NIST Cryptographic Key Management](https://csrc.nist.gov/publications/detail/sp/800-57-part-1/rev-5/final)