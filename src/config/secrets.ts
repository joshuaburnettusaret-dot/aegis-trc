import { SecretsManager, SecretConfig } from '../services/secrets/SecretsManager';

export function createSecretsManager(): SecretsManager {
  const environment = process.env.NODE_ENV || 'development';
  
  // Default configuration based on environment
  let config: SecretConfig = {
    provider: 'env',
    fallbackToEnv: true,
    rotationEnabled: false,
    cacheTtlSeconds: 300 // 5 minutes
  };

  // Override with environment-specific settings
  switch (environment) {
    case 'production':
      config = {
        provider: (process.env.SECRETS_PROVIDER as any) || 'vault',
        vaultUrl: process.env.VAULT_URL,
        vaultToken: process.env.VAULT_TOKEN,
        vaultPath: process.env.VAULT_PATH || 'secret/data/aegis',
        fallbackToEnv: false, // No fallback in production
        rotationEnabled: true,
        cacheTtlSeconds: 300
      };
      break;

    case 'staging':
      config = {
        provider: (process.env.SECRETS_PROVIDER as any) || 'vault',
        vaultUrl: process.env.VAULT_URL,
        vaultToken: process.env.VAULT_TOKEN,
        vaultPath: process.env.VAULT_PATH || 'secret/data/aegis-staging',
        fallbackToEnv: true, // Allow fallback in staging
        rotationEnabled: true,
        cacheTtlSeconds: 180 // 3 minutes
      };
      break;

    case 'development':
    case 'test':
    default:
      config = {
        provider: 'env',
        fallbackToEnv: true,
        rotationEnabled: false,
        cacheTtlSeconds: 60 // 1 minute for faster development
      };
      break;
  }

  // Allow override via environment variables
  if (process.env.SECRETS_PROVIDER) {
    config.provider = process.env.SECRETS_PROVIDER as any;
  }

  if (process.env.VAULT_URL) {
    config.vaultUrl = process.env.VAULT_URL;
  }

  if (process.env.VAULT_TOKEN) {
    config.vaultToken = process.env.VAULT_TOKEN;
  }

  if (process.env.VAULT_PATH) {
    config.vaultPath = process.env.VAULT_PATH;
  }

  return new SecretsManager(config);
}

// Environment-specific secret keys
export const SECRET_KEYS = {
  // Supabase
  SUPABASE_URL: 'SUPABASE_URL',
  SUPABASE_ANON_KEY: 'SUPABASE_ANON_KEY',
  SUPABASE_SERVICE_ROLE_KEY: 'SUPABASE_SERVICE_ROLE_KEY',
  
  // Development
  DEV_STRIPE_SECRET_KEY: 'DEV_STRIPE_SECRET_KEY',
  DEV_STRIPE_PUBLISHABLE_KEY: 'DEV_STRIPE_PUBLISHABLE_KEY',
  DEV_STRIPE_WEBHOOK_SECRET: 'DEV_STRIPE_WEBHOOK_SECRET',
  
  // Staging
  STAGING_STRIPE_SECRET_KEY: 'STAGING_STRIPE_SECRET_KEY',
  STAGING_STRIPE_PUBLISHABLE_KEY: 'STAGING_STRIPE_PUBLISHABLE_KEY',
  STAGING_STRIPE_WEBHOOK_SECRET: 'STAGING_STRIPE_WEBHOOK_SECRET',
  
  // Production
  PROD_STRIPE_SECRET_KEY: 'PROD_STRIPE_SECRET_KEY',
  PROD_STRIPE_PUBLISHABLE_KEY: 'PROD_STRIPE_PUBLISHABLE_KEY',
  PROD_STRIPE_WEBHOOK_SECRET: 'PROD_STRIPE_WEBHOOK_SECRET',
  
  // Database
  DATABASE_URL: 'DATABASE_URL',
  DB_PASSWORD: 'DB_PASSWORD',
  
  // JWT
  JWT_SECRET: 'JWT_SECRET',
  
  // API Keys
  OPENAI_API_KEY: 'OPENAI_API_KEY',
  SENDGRID_API_KEY: 'SENDGRID_API_KEY'
} as const;