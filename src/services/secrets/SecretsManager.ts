import { createHash } from 'crypto';

export type SecretProvider = 'env' | 'vault' | 'aws' | 'azure' | 'gcp';

export interface SecretConfig {
  provider: SecretProvider;
  vaultUrl?: string;
  vaultToken?: string;
  vaultPath?: string;
  awsRegion?: string;
  azureKeyVaultUrl?: string;
  gcpProjectId?: string;
  fallbackToEnv?: boolean;
  rotationEnabled?: boolean;
  cacheTtlSeconds?: number;
}

interface CachedSecret {
  value: string;
  timestamp: number;
  hash: string;
}

export class SecretsManager {
  private cache: Map<string, CachedSecret> = new Map();
  private config: SecretConfig;

  constructor(config: SecretConfig) {
    this.config = config;
  }

  async getSecret(key: string): Promise<string | null> {
    // Check cache first
    const cached = this.getCachedSecret(key);
    if (cached) {
      return cached;
    }

    let secret: string | null = null;

    try {
      switch (this.config.provider) {
        case 'vault':
          secret = await this.getVaultSecret(key);
          break;
        case 'aws':
          secret = await this.getAWSSecret(key);
          break;
        case 'azure':
          secret = await this.getAzureSecret(key);
          break;
        case 'gcp':
          secret = await this.getGCPSecret(key);
          break;
        case 'env':
        default:
          secret = process.env[key] || null;
          break;
      }
    } catch (error) {
      console.error(`Failed to retrieve secret ${key} from ${this.config.provider}:`, error);
      
      // Fallback to environment variables if enabled
      if (this.config.fallbackToEnv) {
        secret = process.env[key] || null;
      }
    }

    // Cache the secret if found
    if (secret) {
      this.cacheSecret(key, secret);
    }

    return secret;
  }

  private getCachedSecret(key: string): string | null {
    const cached = this.cache.get(key);
    if (!cached) return null;

    const ttlMs = (this.config.cacheTtlSeconds || 300) * 1000;
    const isExpired = Date.now() - cached.timestamp > ttlMs;

    if (isExpired) {
      this.cache.delete(key);
      return null;
    }

    return cached.value;
  }

  private cacheSecret(key: string, value: string): void {
    const hash = createHash('sha256').update(value).digest('hex');
    this.cache.set(key, {
      value,
      timestamp: Date.now(),
      hash
    });
  }

  private async getVaultSecret(key: string): Promise<string | null> {
    if (!this.config.vaultUrl || !this.config.vaultToken || !this.config.vaultPath) {
      throw new Error('Vault configuration incomplete');
    }

    const response = await fetch(`${this.config.vaultUrl}/v1/${this.config.vaultPath}`, {
      headers: {
        'X-Vault-Token': this.config.vaultToken,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error(`Vault request failed: ${response.statusText}`);
    }

    const data = await response.json();
    return data.data?.data?.[key] || null;
  }

  private async getAWSSecret(_key: string): Promise<string | null> {
    // AWS Secrets Manager implementation
    // This would require AWS SDK
    throw new Error('AWS Secrets Manager not implemented - install @aws-sdk/client-secrets-manager');
  }

  private async getAzureSecret(_key: string): Promise<string | null> {
    // Azure Key Vault implementation
    // This would require Azure SDK
    throw new Error('Azure Key Vault not implemented - install @azure/keyvault-secrets');
  }

  private async getGCPSecret(_key: string): Promise<string | null> {
    // GCP Secret Manager implementation
    // This would require GCP SDK
    throw new Error('GCP Secret Manager not implemented - install @google-cloud/secret-manager');
  }

  async rotateSecret(key: string, newValue: string): Promise<void> {
    if (!this.config.rotationEnabled) {
      throw new Error('Secret rotation is not enabled');
    }

    // Implementation depends on the provider
    switch (this.config.provider) {
      case 'vault':
        await this.rotateVaultSecret(key, newValue);
        break;
      default:
        throw new Error(`Secret rotation not supported for provider: ${this.config.provider}`);
    }

    // Clear cache after rotation
    this.cache.delete(key);
  }

  private async rotateVaultSecret(key: string, newValue: string): Promise<void> {
    if (!this.config.vaultUrl || !this.config.vaultToken || !this.config.vaultPath) {
      throw new Error('Vault configuration incomplete');
    }

    const response = await fetch(`${this.config.vaultUrl}/v1/${this.config.vaultPath}`, {
      method: 'POST',
      headers: {
        'X-Vault-Token': this.config.vaultToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        data: {
          [key]: newValue
        }
      })
    });

    if (!response.ok) {
      throw new Error(`Vault secret rotation failed: ${response.statusText}`);
    }
  }

  clearCache(key?: string): void {
    if (key) {
      this.cache.delete(key);
    } else {
      this.cache.clear();
    }
  }

  getCacheStats(): { size: number; keys: string[] } {
    return {
      size: this.cache.size,
      keys: Array.from(this.cache.keys())
    };
  }
}