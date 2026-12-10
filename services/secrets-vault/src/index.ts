import { Pool } from 'pg';
import { KMSService } from '../../kms/src/index';
import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';

const logger = pino({ level: 'info' });

export interface Secret {
  id: string;
  tenant_id: string;
  secret_type: 'api_token' | 'integration_key' | 'certificate' | 'pii_data' | 'custom';
  secret_name: string;
  encrypted_value: string;
  encryption_key_version: number;
  metadata: any;
  created_at: Date;
  updated_at: Date;
  expires_at?: Date;
}

export interface SecretCreateRequest {
  tenant_id: string;
  secret_type: Secret['secret_type'];
  secret_name: string;
  secret_value: string;
  metadata?: any;
  expires_at?: Date;
}

export interface SecretUpdateRequest {
  secret_value?: string;
  metadata?: any;
  expires_at?: Date;
}

export class SecretsVaultService {
  private db: Pool;
  private kmsService: KMSService;

  constructor() {
    this.db = new Pool({
      connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/aegis_cyber',
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    });

    this.kmsService = new KMSService();
  }

  // Store encrypted secret
  async storeSecret(request: SecretCreateRequest): Promise<Secret> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: request.tenant_id,
      secret_name: request.secret_name,
      secret_type: request.secret_type,
      request_id: requestId 
    }, 'Storing secret');

    try {
      // Check if secret already exists
      const existingSecret = await this.getSecretByName(request.tenant_id, request.secret_name);
      if (existingSecret) {
        throw new Error(`Secret '${request.secret_name}' already exists for tenant`);
      }

      // Encrypt the secret value using KMS
      const encryptionResult = await this.kmsService.encryptData(
        request.tenant_id, 
        request.secret_value
      );

      // Store encrypted secret in database
      const result = await this.db.query(`
        INSERT INTO encrypted_secrets (
          tenant_id, secret_type, secret_name, encrypted_value, 
          encryption_key_version, metadata, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *
      `, [
        request.tenant_id,
        request.secret_type,
        request.secret_name,
        encryptionResult.encrypted_data,
        encryptionResult.key_version,
        request.metadata ? JSON.stringify(request.metadata) : null,
        request.expires_at
      ]);

      const secret = result.rows[0];

      // Audit log
      await this.auditLog({
        tenant_id: request.tenant_id,
        event_type: 'secret_storage',
        resource_type: 'secret',
        resource_id: secret.id,
        action: 'create',
        actor_type: 'system',
        success: true,
        details: {
          secret_name: request.secret_name,
          secret_type: request.secret_type,
          key_version: encryptionResult.key_version,
        },
      });

      logger.info({ 
        tenant_id: request.tenant_id,
        secret_id: secret.id,
        secret_name: request.secret_name,
        request_id: requestId 
      }, 'Secret stored successfully');

      return secret;
    } catch (error: any) {
      logger.error({ 
        tenant_id: request.tenant_id,
        secret_name: request.secret_name,
        error: error.message,
        request_id: requestId 
      }, 'Failed to store secret');

      await this.auditLog({
        tenant_id: request.tenant_id,
        event_type: 'secret_storage',
        resource_type: 'secret',
        action: 'create',
        actor_type: 'system',
        success: false,
        error_message: error.message,
        details: {
          secret_name: request.secret_name,
          secret_type: request.secret_type,
        },
      });

      throw error;
    }
  }

  // Retrieve and decrypt secret
  async getSecret(tenantId: string, secretName: string): Promise<string> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: tenantId,
      secret_name: secretName,
      request_id: requestId 
    }, 'Retrieving secret');

    try {
      // Get encrypted secret from database
      const result = await this.db.query(`
        SELECT * FROM encrypted_secrets 
        WHERE tenant_id = $1 AND secret_name = $2
      `, [tenantId, secretName]);

      if (result.rows.length === 0) {
        throw new Error(`Secret '${secretName}' not found`);
      }

      const secret = result.rows[0];

      // Check if secret has expired
      if (secret.expires_at && new Date(secret.expires_at) < new Date()) {
        throw new Error(`Secret '${secretName}' has expired`);
      }

      // Decrypt the secret value using KMS
      const decryptionResult = await this.kmsService.decryptData(
        tenantId,
        secret.encrypted_value,
        secret.encryption_key_version
      );

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'secret_retrieval',
        resource_type: 'secret',
        resource_id: secret.id,
        action: 'read',
        actor_type: 'system',
        success: true,
        details: {
          secret_name: secretName,
          secret_type: secret.secret_type,
          key_version: secret.encryption_key_version,
        },
      });

      logger.info({ 
        tenant_id: tenantId,
        secret_id: secret.id,
        secret_name: secretName,
        request_id: requestId 
      }, 'Secret retrieved successfully');

      return decryptionResult.decrypted_data;
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId,
        secret_name: secretName,
        error: error.message,
        request_id: requestId 
      }, 'Failed to retrieve secret');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'secret_retrieval',
        resource_type: 'secret',
        action: 'read',
        actor_type: 'system',
        success: false,
        error_message: error.message,
        details: {
          secret_name: secretName,
        },
      });

      throw error;
    }
  }

  // Update secret
  async updateSecret(tenantId: string, secretName: string, updates: SecretUpdateRequest): Promise<Secret> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: tenantId,
      secret_name: secretName,
      request_id: requestId 
    }, 'Updating secret');

    try {
      // Get existing secret
      const existingSecret = await this.getSecretByName(tenantId, secretName);
      if (!existingSecret) {
        throw new Error(`Secret '${secretName}' not found`);
      }

      let encryptedValue = existingSecret.encrypted_value;
      let keyVersion = existingSecret.encryption_key_version;

      // Re-encrypt if secret value is being updated
      if (updates.secret_value) {
        const encryptionResult = await this.kmsService.encryptData(
          tenantId,
          updates.secret_value
        );
        encryptedValue = encryptionResult.encrypted_data;
        keyVersion = encryptionResult.key_version;
      }

      // Update secret in database
      const result = await this.db.query(`
        UPDATE encrypted_secrets 
        SET encrypted_value = $1,
            encryption_key_version = $2,
            metadata = $3,
            expires_at = $4,
            updated_at = NOW()
        WHERE tenant_id = $5 AND secret_name = $6
        RETURNING *
      `, [
        encryptedValue,
        keyVersion,
        updates.metadata ? JSON.stringify(updates.metadata) : existingSecret.metadata,
        updates.expires_at !== undefined ? updates.expires_at : existingSecret.expires_at,
        tenantId,
        secretName
      ]);

      const updatedSecret = result.rows[0];

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'secret_update',
        resource_type: 'secret',
        resource_id: updatedSecret.id,
        action: 'update',
        actor_type: 'system',
        success: true,
        details: {
          secret_name: secretName,
          updated_fields: Object.keys(updates),
          key_version: keyVersion,
        },
      });

      logger.info({ 
        tenant_id: tenantId,
        secret_id: updatedSecret.id,
        secret_name: secretName,
        request_id: requestId 
      }, 'Secret updated successfully');

      return updatedSecret;
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId,
        secret_name: secretName,
        error: error.message,
        request_id: requestId 
      }, 'Failed to update secret');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'secret_update',
        resource_type: 'secret',
        action: 'update',
        actor_type: 'system',
        success: false,
        error_message: error.message,
        details: {
          secret_name: secretName,
        },
      });

      throw error;
    }
  }

  // Delete secret
  async deleteSecret(tenantId: string, secretName: string): Promise<void> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: tenantId,
      secret_name: secretName,
      request_id: requestId 
    }, 'Deleting secret');

    try {
      // Get existing secret for audit purposes
      const existingSecret = await this.getSecretByName(tenantId, secretName);
      if (!existingSecret) {
        throw new Error(`Secret '${secretName}' not found`);
      }

      // Delete secret from database
      await this.db.query(`
        DELETE FROM encrypted_secrets 
        WHERE tenant_id = $1 AND secret_name = $2
      `, [tenantId, secretName]);

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'secret_deletion',
        resource_type: 'secret',
        resource_id: existingSecret.id,
        action: 'delete',
        actor_type: 'system',
        success: true,
        details: {
          secret_name: secretName,
          secret_type: existingSecret.secret_type,
        },
      });

      logger.info({ 
        tenant_id: tenantId,
        secret_name: secretName,
        request_id: requestId 
      }, 'Secret deleted successfully');
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId,
        secret_name: secretName,
        error: error.message,
        request_id: requestId 
      }, 'Failed to delete secret');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'secret_deletion',
        resource_type: 'secret',
        action: 'delete',
        actor_type: 'system',
        success: false,
        error_message: error.message,
        details: {
          secret_name: secretName,
        },
      });

      throw error;
    }
  }

  // List secrets for tenant (without decrypting values)
  async listSecrets(tenantId: string, secretType?: Secret['secret_type']): Promise<Omit<Secret, 'encrypted_value'>[]> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: tenantId,
      secret_type: secretType,
      request_id: requestId 
    }, 'Listing secrets');

    try {
      let query = `
        SELECT 
          id, tenant_id, secret_type, secret_name, 
          encryption_key_version, metadata, created_at, updated_at, expires_at
        FROM encrypted_secrets 
        WHERE tenant_id = $1
      `;
      const params = [tenantId];

      if (secretType) {
        query += ' AND secret_type = $2';
        params.push(secretType);
      }

      query += ' ORDER BY created_at DESC';

      const result = await this.db.query(query, params);

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'secret_listing',
        resource_type: 'secret',
        action: 'list',
        actor_type: 'system',
        success: true,
        details: {
          secret_type: secretType,
          count: result.rows.length,
        },
      });

      logger.info({ 
        tenant_id: tenantId,
        secret_count: result.rows.length,
        request_id: requestId 
      }, 'Secrets listed successfully');

      return result.rows;
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId,
        error: error.message,
        request_id: requestId 
      }, 'Failed to list secrets');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'secret_listing',
        resource_type: 'secret',
        action: 'list',
        actor_type: 'system',
        success: false,
        error_message: error.message,
      });

      throw error;
    }
  }

  // Get expired secrets for cleanup
  async getExpiredSecrets(): Promise<Secret[]> {
    const result = await this.db.query(`
      SELECT * FROM encrypted_secrets 
      WHERE expires_at IS NOT NULL AND expires_at < NOW()
      ORDER BY expires_at ASC
    `);

    return result.rows;
  }

  // Cleanup expired secrets
  async cleanupExpiredSecrets(): Promise<{ deleted_count: number; errors: string[] }> {
    const requestId = uuidv4();
    logger.info({ request_id: requestId }, 'Starting expired secrets cleanup');

    const expiredSecrets = await this.getExpiredSecrets();
    const results = {
      deleted_count: 0,
      errors: [] as string[]
    };

    for (const secret of expiredSecrets) {
      try {
        await this.deleteSecret(secret.tenant_id, secret.secret_name);
        results.deleted_count++;
      } catch (error: any) {
        results.errors.push(`${secret.tenant_id}/${secret.secret_name}: ${error.message}`);
        logger.error({ 
          tenant_id: secret.tenant_id,
          secret_name: secret.secret_name,
          error: error.message,
          request_id: requestId 
        }, 'Failed to cleanup expired secret');
      }
    }

    logger.info({ 
      deleted_count: results.deleted_count,
      error_count: results.errors.length,
      request_id: requestId 
    }, 'Expired secrets cleanup completed');

    return results;
  }

  // Private helper methods
  private async getSecretByName(tenantId: string, secretName: string): Promise<Secret | null> {
    const result = await this.db.query(`
      SELECT * FROM encrypted_secrets 
      WHERE tenant_id = $1 AND secret_name = $2
    `, [tenantId, secretName]);

    return result.rows[0] || null;
  }

  private async auditLog(entry: {
    tenant_id?: string;
    event_type: string;
    resource_type?: string;
    resource_id?: string;
    action: string;
    actor_id?: string;
    actor_type?: string;
    success: boolean;
    error_message?: string;
    details?: any;
    ip_address?: string;
    user_agent?: string;
  }): Promise<void> {
    try {
      await this.db.query(`
        INSERT INTO security_audit_log (
          tenant_id, event_type, resource_type, resource_id, action,
          actor_id, actor_type, success, error_message, details,
          ip_address, user_agent
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      `, [
        entry.tenant_id,
        entry.event_type,
        entry.resource_type,
        entry.resource_id,
        entry.action,
        entry.actor_id,
        entry.actor_type || 'system',
        entry.success,
        entry.error_message,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.ip_address,
        entry.user_agent,
      ]);
    } catch (error: any) {
      logger.error({ error: error.message }, 'Failed to write audit log');
    }
  }

  async close(): Promise<void> {
    await this.db.end();
    await this.kmsService.close();
  }
}

export default SecretsVaultService;