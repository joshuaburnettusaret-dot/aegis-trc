#!/usr/bin/env deno run --allow-net --allow-env --allow-read --allow-write

/**
 * Environment Vault Manager
 * 
 * Manages secure storage and retrieval of environment variables and secrets
 * across different cloud providers and vault systems.
 */

interface VaultConfig {
  provider: 'aws' | 'azure' | 'gcp' | 'hashicorp';
  region?: string;
  url?: string;
  credentials: Record<string, string>;
}

interface SecretMetadata {
  name: string;
  version?: string;
  createdAt: string;
  rotatedAt?: string;
  tags?: Record<string, string>;
}

interface SecretValue {
  value: string;
  metadata: SecretMetadata;
}

class EnvironmentVaultManager {
  private config: VaultConfig;

  constructor(config: VaultConfig) {
    this.config = config;
  }

  /**
   * Store a secret in the configured vault
   */
  async storeSecret(name: string, value: string, metadata?: Partial<SecretMetadata>): Promise<void> {
    const secretMetadata: SecretMetadata = {
      name,
      createdAt: new Date().toISOString(),
      ...metadata,
    };

    switch (this.config.provider) {
      case 'aws':
        await this.storeAWSSecret(name, value, secretMetadata);
        break;
      case 'azure':
        await this.storeAzureSecret(name, value, secretMetadata);
        break;
      case 'gcp':
        await this.storeGCPSecret(name, value, secretMetadata);
        break;
      case 'hashicorp':
        await this.storeHashiCorpSecret(name, value, secretMetadata);
        break;
      default:
        throw new Error(`Unsupported vault provider: ${this.config.provider}`);
    }

    console.log(`✅ Secret '${name}' stored successfully in ${this.config.provider} vault`);
  }

  /**
   * Retrieve a secret from the configured vault
   */
  async getSecret(name: string): Promise<SecretValue> {
    switch (this.config.provider) {
      case 'aws':
        return await this.getAWSSecret(name);
      case 'azure':
        return await this.getAzureSecret(name);
      case 'gcp':
        return await this.getGCPSecret(name);
      case 'hashicorp':
        return await this.getHashiCorpSecret(name);
      default:
        throw new Error(`Unsupported vault provider: ${this.config.provider}`);
    }
  }

  /**
   * List all secrets in the vault
   */
  async listSecrets(): Promise<SecretMetadata[]> {
    switch (this.config.provider) {
      case 'aws':
        return await this.listAWSSecrets();
      case 'azure':
        return await this.listAzureSecrets();
      case 'gcp':
        return await this.listGCPSecrets();
      case 'hashicorp':
        return await this.listHashiCorpSecrets();
      default:
        throw new Error(`Unsupported vault provider: ${this.config.provider}`);
    }
  }

  /**
   * Delete a secret from the vault
   */
  async deleteSecret(name: string): Promise<void> {
    switch (this.config.provider) {
      case 'aws':
        await this.deleteAWSSecret(name);
        break;
      case 'azure':
        await this.deleteAzureSecret(name);
        break;
      case 'gcp':
        await this.deleteGCPSecret(name);
        break;
      case 'hashicorp':
        await this.deleteHashiCorpSecret(name);
        break;
      default:
        throw new Error(`Unsupported vault provider: ${this.config.provider}`);
    }

    console.log(`✅ Secret '${name}' deleted successfully from ${this.config.provider} vault`);
  }

  // AWS Secrets Manager implementation
  private async storeAWSSecret(name: string, value: string, metadata: SecretMetadata): Promise<void> {
    const { SecretsManagerClient, CreateSecretCommand, UpdateSecretCommand } = await import('https://esm.sh/@aws-sdk/client-secrets-manager@3.454.0');
    
    const client = new SecretsManagerClient({
      region: this.config.region,
      credentials: {
        accessKeyId: this.config.credentials.accessKeyId,
        secretAccessKey: this.config.credentials.secretAccessKey,
      },
    });

    const secretData = {
      value,
      metadata,
    };

    try {
      // Try to update existing secret
      const updateCommand = new UpdateSecretCommand({
        SecretId: name,
        SecretString: JSON.stringify(secretData),
      });
      await client.send(updateCommand);
    } catch (error) {
      // If secret doesn't exist, create it
      if (error.name === 'ResourceNotFoundException') {
        const createCommand = new CreateSecretCommand({
          Name: name,
          SecretString: JSON.stringify(secretData),
          Description: `Aegis Dashboard secret: ${name}`,
        });
        await client.send(createCommand);
      } else {
        throw error;
      }
    }
  }

  private async getAWSSecret(name: string): Promise<SecretValue> {
    const { SecretsManagerClient, GetSecretValueCommand } = await import('https://esm.sh/@aws-sdk/client-secrets-manager@3.454.0');
    
    const client = new SecretsManagerClient({
      region: this.config.region,
      credentials: {
        accessKeyId: this.config.credentials.accessKeyId,
        secretAccessKey: this.config.credentials.secretAccessKey,
      },
    });

    const command = new GetSecretValueCommand({
      SecretId: name,
    });

    const response = await client.send(command);
    const secretData = JSON.parse(response.SecretString!);
    
    return {
      value: secretData.value,
      metadata: secretData.metadata,
    };
  }

  private async listAWSSecrets(): Promise<SecretMetadata[]> {
    const { SecretsManagerClient, ListSecretsCommand } = await import('https://esm.sh/@aws-sdk/client-secrets-manager@3.454.0');
    
    const client = new SecretsManagerClient({
      region: this.config.region,
      credentials: {
        accessKeyId: this.config.credentials.accessKeyId,
        secretAccessKey: this.config.credentials.secretAccessKey,
      },
    });

    const command = new ListSecretsCommand({});
    const response = await client.send(command);

    return response.SecretList?.map(secret => ({
      name: secret.Name!,
      createdAt: secret.CreatedDate!.toISOString(),
      tags: secret.Tags?.reduce((acc, tag) => ({ ...acc, [tag.Key!]: tag.Value! }), {}),
    })) || [];
  }

  private async deleteAWSSecret(name: string): Promise<void> {
    const { SecretsManagerClient, DeleteSecretCommand } = await import('https://esm.sh/@aws-sdk/client-secrets-manager@3.454.0');
    
    const client = new SecretsManagerClient({
      region: this.config.region,
      credentials: {
        accessKeyId: this.config.credentials.accessKeyId,
        secretAccessKey: this.config.credentials.secretAccessKey,
      },
    });

    const command = new DeleteSecretCommand({
      SecretId: name,
      ForceDeleteWithoutRecovery: true,
    });

    await client.send(command);
  }

  // Azure Key Vault implementation (placeholder)
  private async storeAzureSecret(name: string, value: string, metadata: SecretMetadata): Promise<void> {
    console.log(`🔵 Storing Azure Key Vault secret: ${name}`);
    // Implementation would use Azure SDK
  }

  private async getAzureSecret(name: string): Promise<SecretValue> {
    console.log(`🔵 Retrieving Azure Key Vault secret: ${name}`);
    // Implementation would use Azure SDK
    return {
      value: 'placeholder',
      metadata: { name, createdAt: new Date().toISOString() },
    };
  }

  private async listAzureSecrets(): Promise<SecretMetadata[]> {
    console.log('🔵 Listing Azure Key Vault secrets');
    return [];
  }

  private async deleteAzureSecret(name: string): Promise<void> {
    console.log(`🔵 Deleting Azure Key Vault secret: ${name}`);
  }

  // GCP Secret Manager implementation (placeholder)
  private async storeGCPSecret(name: string, value: string, metadata: SecretMetadata): Promise<void> {
    console.log(`🟡 Storing GCP Secret Manager secret: ${name}`);
    // Implementation would use Google Cloud SDK
  }

  private async getGCPSecret(name: string): Promise<SecretValue> {
    console.log(`🟡 Retrieving GCP Secret Manager secret: ${name}`);
    return {
      value: 'placeholder',
      metadata: { name, createdAt: new Date().toISOString() },
    };
  }

  private async listGCPSecrets(): Promise<SecretMetadata[]> {
    console.log('🟡 Listing GCP Secret Manager secrets');
    return [];
  }

  private async deleteGCPSecret(name: string): Promise<void> {
    console.log(`🟡 Deleting GCP Secret Manager secret: ${name}`);
  }

  // HashiCorp Vault implementation
  private async storeHashiCorpSecret(name: string, value: string, metadata: SecretMetadata): Promise<void> {
    const vaultUrl = this.config.url;
    const vaultToken = this.config.credentials.token;

    const secretPath = `secret/data/${name}`;
    
    const response = await fetch(`${vaultUrl}/v1/${secretPath}`, {
      method: 'POST',
      headers: {
        'X-Vault-Token': vaultToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        data: {
          value,
          metadata: JSON.stringify(metadata),
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Failed to store HashiCorp Vault secret: ${response.statusText}`);
    }
  }

  private async getHashiCorpSecret(name: string): Promise<SecretValue> {
    const vaultUrl = this.config.url;
    const vaultToken = this.config.credentials.token;

    const secretPath = `secret/data/${name}`;
    
    const response = await fetch(`${vaultUrl}/v1/${secretPath}`, {
      method: 'GET',
      headers: {
        'X-Vault-Token': vaultToken,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to retrieve HashiCorp Vault secret: ${response.statusText}`);
    }

    const data = await response.json();
    const secretData = data.data.data;

    return {
      value: secretData.value,
      metadata: JSON.parse(secretData.metadata),
    };
  }

  private async listHashiCorpSecrets(): Promise<SecretMetadata[]> {
    const vaultUrl = this.config.url;
    const vaultToken = this.config.credentials.token;

    const response = await fetch(`${vaultUrl}/v1/secret/metadata?list=true`, {
      method: 'GET',
      headers: {
        'X-Vault-Token': vaultToken,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to list HashiCorp Vault secrets: ${response.statusText}`);
    }

    const data = await response.json();
    const secretNames = data.data.keys || [];

    const secrets: SecretMetadata[] = [];
    for (const name of secretNames) {
      try {
        const secret = await this.getHashiCorpSecret(name);
        secrets.push(secret.metadata);
      } catch (error) {
        console.warn(`Failed to retrieve metadata for secret '${name}':`, error.message);
      }
    }

    return secrets;
  }

  private async deleteHashiCorpSecret(name: string): Promise<void> {
    const vaultUrl = this.config.url;
    const vaultToken = this.config.credentials.token;

    const secretPath = `secret/metadata/${name}`;
    
    const response = await fetch(`${vaultUrl}/v1/${secretPath}`, {
      method: 'DELETE',
      headers: {
        'X-Vault-Token': vaultToken,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to delete HashiCorp Vault secret: ${response.statusText}`);
    }
  }
}

// CLI Interface
async function main() {
  const args = Deno.args;
  
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`
Environment Vault Manager

Usage:
  deno run --allow-net --allow-env --allow-read --allow-write env-vault-manager.ts <command> [options]

Commands:
  store <name> <value>    Store a secret
  get <name>              Retrieve a secret
  list                    List all secrets
  delete <name>           Delete a secret

Options:
  --provider <provider>   Vault provider (aws|azure|gcp|hashicorp)
  --config <file>         Load configuration from file
  --help, -h              Show this help message

Environment Variables:
  VAULT_PROVIDER          Default vault provider
  VAULT_URL               Vault URL (for HashiCorp Vault)
  VAULT_TOKEN             Vault token (for HashiCorp Vault)
  AWS_REGION              AWS region
  AWS_ACCESS_KEY_ID       AWS access key
  AWS_SECRET_ACCESS_KEY   AWS secret key
    `);
    Deno.exit(0);
  }

  const command = args[0];
  if (!command) {
    console.error('❌ No command specified. Use --help for usage information.');
    Deno.exit(1);
  }

  const providerIndex = args.indexOf('--provider');
  const configFileIndex = args.indexOf('--config');

  let config: VaultConfig;

  if (configFileIndex !== -1 && args[configFileIndex + 1]) {
    const configFile = args[configFileIndex + 1];
    const configContent = await Deno.readTextFile(configFile);
    config = JSON.parse(configContent);
  } else {
    config = {
      provider: (providerIndex !== -1 ? args[providerIndex + 1] : Deno.env.get('VAULT_PROVIDER')) as any || 'hashicorp',
      region: Deno.env.get('AWS_REGION'),
      url: Deno.env.get('VAULT_URL'),
      credentials: {
        token: Deno.env.get('VAULT_TOKEN') || '',
        accessKeyId: Deno.env.get('AWS_ACCESS_KEY_ID') || '',
        secretAccessKey: Deno.env.get('AWS_SECRET_ACCESS_KEY') || '',
      },
    };
  }

  const manager = new EnvironmentVaultManager(config);

  try {
    switch (command) {
      case 'store': {
        const name = args[1];
        const value = args[2];
        if (!name || !value) {
          console.error('❌ Usage: store <name> <value>');
          Deno.exit(1);
        }
        await manager.storeSecret(name, value);
        break;
      }

      case 'get': {
        const name = args[1];
        if (!name) {
          console.error('❌ Usage: get <name>');
          Deno.exit(1);
        }
        const secret = await manager.getSecret(name);
        console.log(`Secret '${name}':`, secret.value);
        break;
      }

      case 'list': {
        const secrets = await manager.listSecrets();
        console.log('Secrets:');
        secrets.forEach(secret => {
          console.log(`  - ${secret.name} (created: ${secret.createdAt})`);
        });
        break;
      }

      case 'delete': {
        const name = args[1];
        if (!name) {
          console.error('❌ Usage: delete <name>');
          Deno.exit(1);
        }
        await manager.deleteSecret(name);
        break;
      }

      default:
        console.error(`❌ Unknown command: ${command}`);
        Deno.exit(1);
    }
  } catch (error) {
    console.error('❌ Error:', error.message);
    Deno.exit(1);
  }
}

if (import.meta.main) {
  await main();
}

export { EnvironmentVaultManager };