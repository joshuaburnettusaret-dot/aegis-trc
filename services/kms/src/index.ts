import { Pool } from 'pg';
import { KMSClient, GenerateDataKeyCommand, DecryptCommand, EncryptCommand } from '@aws-sdk/client-kms';
import { KeyManagementServiceClient } from '@google-cloud/kms';
import * as crypto from 'crypto';
import { randomUUID as uuidv4 } from 'crypto';
import pino from 'pino';

const logger = pino({ level: 'info' });

export interface MasterKey {
  id: string;
  key_id: string;
  provider: 'aws_kms' | 'gcp_kms' | 'azure_kv';
  region: string;
  key_arn: string;
  status: 'active' | 'disabled' | 'pending_deletion';
}

export interface TenantEncryptionKey {
  id: string;
  tenant_id: string;
  master_key_id: string;
  wrapped_dek: string;
  key_version: number;
  status: 'active' | 'rotating' | 'retired';
  expires_at: Date;
}

export interface EncryptionResult {
  encrypted_data: string;
  key_version: number;
  algorithm: string;
}

export interface DecryptionResult {
  decrypted_data: string;
  key_version: number;
}

export interface KeyRotationResult {
  success: boolean;
  old_key_id: string;
  new_key_id: string;
  records_re_encrypted: number;
  error?: string;
}

export class KMSService {
  private db: Pool;
  private awsKms: KMSClient;
  private gcpKms: KeyManagementServiceClient;

  constructor() {
    this.db = new Pool({
      connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/aegis_cyber',
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    });

    // Initialize AWS KMS client
    this.awsKms = new KMSClient({
      region: process.env.AWS_REGION || 'us-east-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
      },
    });

    // Initialize GCP KMS client
    this.gcpKms = new KeyManagementServiceClient({
      projectId: process.env.GCP_PROJECT_ID,
      keyFilename: process.env.GCP_KEY_FILE,
    });
  }

  // Generate new DEK for tenant using envelope encryption
  async generateTenantDEK(tenantId: string, masterKeyId?: string): Promise<TenantEncryptionKey> {
    const requestId = uuidv4();
    logger.info({ tenant_id: tenantId, request_id: requestId }, 'Generating new tenant DEK');

    try {
      // Get active master key
      const masterKey = await this.getActiveMasterKey(masterKeyId);
      if (!masterKey) {
        throw new Error('No active master key found');
      }

      // Generate DEK using cloud KMS
      const { wrappedDek, keyVersion } = await this.generateWrappedDEK(masterKey);

      // Store DEK in database
      const result = await this.db.query(`
        INSERT INTO tenant_encryption_keys (
          tenant_id, master_key_id, wrapped_dek, key_version, status, expires_at
        ) VALUES ($1, $2, $3, $4, 'active', NOW() + INTERVAL '90 days')
        RETURNING *
      `, [tenantId, masterKey.id, wrappedDek, keyVersion]);

      const tenantKey = result.rows[0];

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'key_generation',
        resource_type: 'tenant_dek',
        resource_id: tenantKey.id,
        action: 'create',
        actor_type: 'system',
        success: true,
        details: { key_version: keyVersion, expires_at: tenantKey.expires_at },
      });

      logger.info({ 
        tenant_id: tenantId, 
        key_id: tenantKey.id, 
        key_version: keyVersion,
        request_id: requestId 
      }, 'Tenant DEK generated successfully');

      return tenantKey;
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId, 
        error: error.message,
        request_id: requestId 
      }, 'Failed to generate tenant DEK');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'key_generation',
        resource_type: 'tenant_dek',
        action: 'create',
        actor_type: 'system',
        success: false,
        error_message: error.message,
      });

      throw error;
    }
  }

  // Encrypt data using tenant's DEK
  async encryptData(tenantId: string, plaintext: string): Promise<EncryptionResult> {
    const requestId = uuidv4();
    logger.debug({ tenant_id: tenantId, request_id: requestId }, 'Encrypting data');

    try {
      // Get active tenant DEK
      const tenantKey = await this.getActiveTenantKey(tenantId);
      if (!tenantKey) {
        // Generate new DEK if none exists
        const newKey = await this.generateTenantDEK(tenantId);
        return this.encryptData(tenantId, plaintext);
      }

      // Unwrap DEK using master key
      const dekPlaintext = await this.unwrapDEK(tenantKey);

      // Encrypt data with DEK using AES-256-GCM
      const algorithm = 'aes-256-gcm';
      const iv = crypto.randomBytes(16);
      const cipher = crypto.createCipher(algorithm, dekPlaintext);
      
      let encrypted = cipher.update(plaintext, 'utf8', 'base64');
      encrypted += cipher.final('base64');
      
      const authTag = cipher.getAuthTag();
      const encryptedData = Buffer.concat([iv, authTag, Buffer.from(encrypted, 'base64')]).toString('base64');

      // Clear DEK from memory
      dekPlaintext.fill(0);

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'encryption',
        resource_type: 'data',
        action: 'encrypt',
        actor_type: 'system',
        success: true,
        details: { 
          key_version: tenantKey.key_version,
          algorithm,
          data_size: plaintext.length 
        },
      });

      return {
        encrypted_data: encryptedData,
        key_version: tenantKey.key_version,
        algorithm,
      };
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId, 
        error: error.message,
        request_id: requestId 
      }, 'Failed to encrypt data');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'encryption',
        resource_type: 'data',
        action: 'encrypt',
        actor_type: 'system',
        success: false,
        error_message: error.message,
      });

      throw error;
    }
  }

  // Decrypt data using tenant's DEK
  async decryptData(tenantId: string, encryptedData: string, keyVersion: number): Promise<DecryptionResult> {
    const requestId = uuidv4();
    logger.debug({ tenant_id: tenantId, key_version: keyVersion, request_id: requestId }, 'Decrypting data');

    try {
      // Get tenant key by version
      const tenantKey = await this.getTenantKeyByVersion(tenantId, keyVersion);
      if (!tenantKey) {
        throw new Error(`Tenant key version ${keyVersion} not found`);
      }

      // Unwrap DEK using master key
      const dekPlaintext = await this.unwrapDEK(tenantKey);

      // Decrypt data with DEK
      const encryptedBuffer = Buffer.from(encryptedData, 'base64');
      const iv = encryptedBuffer.slice(0, 16);
      const authTag = encryptedBuffer.slice(16, 32);
      const encrypted = encryptedBuffer.slice(32);

      const algorithm = 'aes-256-gcm';
      const decipher = crypto.createDecipher(algorithm, dekPlaintext);
      decipher.setAuthTag(authTag);

      let decrypted = decipher.update(encrypted, undefined, 'utf8');
      decrypted += decipher.final('utf8');

      // Clear DEK from memory
      dekPlaintext.fill(0);

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'decryption',
        resource_type: 'data',
        action: 'decrypt',
        actor_type: 'system',
        success: true,
        details: { 
          key_version: keyVersion,
          algorithm,
          data_size: decrypted.length 
        },
      });

      return {
        decrypted_data: decrypted,
        key_version: keyVersion,
      };
    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId, 
        key_version: keyVersion,
        error: error.message,
        request_id: requestId 
      }, 'Failed to decrypt data');

      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'decryption',
        resource_type: 'data',
        action: 'decrypt',
        actor_type: 'system',
        success: false,
        error_message: error.message,
      });

      throw error;
    }
  }

  // Rotate tenant DEK (90-day rotation)
  async rotateTenantKey(tenantId: string, rotationType: 'scheduled' | 'manual' | 'emergency' = 'scheduled', initiatedBy?: string): Promise<KeyRotationResult> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: tenantId, 
      rotation_type: rotationType,
      initiated_by: initiatedBy,
      request_id: requestId 
    }, 'Starting key rotation');

    let rotationLogId: string;
    let oldKey: TenantEncryptionKey | null = null;
    let newKey: TenantEncryptionKey | null = null;

    try {
      // Get current active key
      oldKey = await this.getActiveTenantKey(tenantId);
      if (!oldKey) {
        throw new Error('No active key found for tenant');
      }

      // Create rotation log entry
      const rotationLog = await this.db.query(`
        INSERT INTO key_rotation_log (
          tenant_id, old_key_id, rotation_type, status, initiated_by
        ) VALUES ($1, $2, $3, 'started', $4)
        RETURNING id
      `, [tenantId, oldKey.id, rotationType, initiatedBy]);
      
      rotationLogId = rotationLog.rows[0].id;

      // Generate new DEK
      newKey = await this.generateTenantDEK(tenantId);

      // Update rotation log with new key
      await this.db.query(`
        UPDATE key_rotation_log 
        SET new_key_id = $1, updated_at = NOW()
        WHERE id = $2
      `, [newKey.id, rotationLogId]);

      // Re-encrypt data with new key
      const reEncryptionResult = await this.reEncryptTenantData(tenantId, oldKey, newKey);

      // Mark old key as retired
      await this.db.query(`
        UPDATE tenant_encryption_keys 
        SET status = 'retired', retired_at = NOW(), updated_at = NOW()
        WHERE id = $1
      `, [oldKey.id]);

      // Update rotation log as completed
      await this.db.query(`
        UPDATE key_rotation_log 
        SET status = 'completed', 
            records_re_encrypted = $1,
            total_records = $2,
            completed_at = NOW()
        WHERE id = $3
      `, [reEncryptionResult.records_processed, reEncryptionResult.total_records, rotationLogId]);

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'key_rotation',
        resource_type: 'tenant_dek',
        resource_id: newKey.id,
        action: 'rotate',
        actor_type: initiatedBy ? 'user' : 'system',
        actor_id: initiatedBy,
        success: true,
        details: {
          old_key_version: oldKey.key_version,
          new_key_version: newKey.key_version,
          records_re_encrypted: reEncryptionResult.records_processed,
          rotation_type: rotationType,
        },
      });

      logger.info({ 
        tenant_id: tenantId,
        old_key_version: oldKey.key_version,
        new_key_version: newKey.key_version,
        records_re_encrypted: reEncryptionResult.records_processed,
        request_id: requestId 
      }, 'Key rotation completed successfully');

      return {
        success: true,
        old_key_id: oldKey.id,
        new_key_id: newKey.id,
        records_re_encrypted: reEncryptionResult.records_processed,
      };

    } catch (error: any) {
      logger.error({ 
        tenant_id: tenantId, 
        error: error.message,
        request_id: requestId 
      }, 'Key rotation failed');

      // Update rotation log as failed
      if (rotationLogId) {
        await this.db.query(`
          UPDATE key_rotation_log 
          SET status = 'failed', error_message = $1, completed_at = NOW()
          WHERE id = $2
        `, [error.message, rotationLogId]);
      }

      // Rollback: reactivate old key if new key was created
      if (oldKey && newKey) {
        await this.rollbackKeyRotation(oldKey, newKey);
      }

      // Audit log
      await this.auditLog({
        tenant_id: tenantId,
        event_type: 'key_rotation',
        resource_type: 'tenant_dek',
        action: 'rotate',
        actor_type: initiatedBy ? 'user' : 'system',
        actor_id: initiatedBy,
        success: false,
        error_message: error.message,
      });

      return {
        success: false,
        old_key_id: oldKey?.id || '',
        new_key_id: newKey?.id || '',
        records_re_encrypted: 0,
        error: error.message,
      };
    }
  }

  // Get keys expiring soon (for scheduled rotation)
  async getKeysForRotation(daysBeforeExpiry: number = 7): Promise<TenantEncryptionKey[]> {
    const result = await this.db.query(`
      SELECT * FROM tenant_encryption_keys 
      WHERE status = 'active' 
      AND expires_at <= NOW() + INTERVAL '${daysBeforeExpiry} days'
      ORDER BY expires_at ASC
    `);

    return result.rows;
  }

  // Private helper methods
  private async getActiveMasterKey(masterKeyId?: string): Promise<MasterKey | null> {
    const query = masterKeyId 
      ? 'SELECT * FROM master_keys WHERE id = $1 AND status = \'active\''
      : 'SELECT * FROM master_keys WHERE status = \'active\' ORDER BY created_at DESC LIMIT 1';
    
    const params = masterKeyId ? [masterKeyId] : [];
    const result = await this.db.query(query, params);
    
    return result.rows[0] || null;
  }

  private async getActiveTenantKey(tenantId: string): Promise<TenantEncryptionKey | null> {
    const result = await this.db.query(`
      SELECT * FROM tenant_encryption_keys 
      WHERE tenant_id = $1 AND status = 'active'
      ORDER BY created_at DESC LIMIT 1
    `, [tenantId]);

    return result.rows[0] || null;
  }

  private async getTenantKeyByVersion(tenantId: string, keyVersion: number): Promise<TenantEncryptionKey | null> {
    const result = await this.db.query(`
      SELECT * FROM tenant_encryption_keys 
      WHERE tenant_id = $1 AND key_version = $2
    `, [tenantId, keyVersion]);

    return result.rows[0] || null;
  }

  private async generateWrappedDEK(masterKey: MasterKey): Promise<{ wrappedDek: string; keyVersion: number }> {
    if (masterKey.provider === 'aws_kms') {
      const command = new GenerateDataKeyCommand({
        KeyId: masterKey.key_arn,
        KeySpec: 'AES_256',
      });

      const response = await this.awsKms.send(command);
      
      return {
        wrappedDek: Buffer.from(response.CiphertextBlob!).toString('base64'),
        keyVersion: 1, // AWS doesn't provide version in response
      };
    } else if (masterKey.provider === 'gcp_kms') {
      // GCP KMS implementation
      const [response] = await this.gcpKms.generateRandomBytes({
        location: masterKey.region,
        lengthBytes: 32, // 256 bits
      });

      // Encrypt the random bytes with the master key
      const [encryptResponse] = await this.gcpKms.encrypt({
        name: masterKey.key_arn,
        plaintext: response.data,
      });

      return {
        wrappedDek: Buffer.from(encryptResponse.ciphertext!).toString('base64'),
        keyVersion: 1,
      };
    }

    throw new Error(`Unsupported KMS provider: ${masterKey.provider}`);
  }

  private async unwrapDEK(tenantKey: TenantEncryptionKey): Promise<Buffer> {
    const masterKey = await this.getActiveMasterKey(tenantKey.master_key_id);
    if (!masterKey) {
      throw new Error('Master key not found');
    }

    const wrappedDekBuffer = Buffer.from(tenantKey.wrapped_dek, 'base64');

    if (masterKey.provider === 'aws_kms') {
      const command = new DecryptCommand({
        CiphertextBlob: wrappedDekBuffer,
      });

      const response = await this.awsKms.send(command);
      return Buffer.from(response.Plaintext!);
    } else if (masterKey.provider === 'gcp_kms') {
      const [response] = await this.gcpKms.decrypt({
        name: masterKey.key_arn,
        ciphertext: wrappedDekBuffer,
      });

      return Buffer.from(response.plaintext!);
    }

    throw new Error(`Unsupported KMS provider: ${masterKey.provider}`);
  }

  private async reEncryptTenantData(tenantId: string, oldKey: TenantEncryptionKey, newKey: TenantEncryptionKey): Promise<{ records_processed: number; total_records: number }> {
    let recordsProcessed = 0;
    let totalRecords = 0;

    // Re-encrypt secrets
    const secretsResult = await this.db.query(`
      SELECT id, encrypted_value FROM encrypted_secrets 
      WHERE tenant_id = $1 AND encryption_key_version = $2
    `, [tenantId, oldKey.key_version]);

    totalRecords += secretsResult.rows.length;

    for (const secret of secretsResult.rows) {
      try {
        // Decrypt with old key
        const decrypted = await this.decryptData(tenantId, secret.encrypted_value, oldKey.key_version);
        
        // Encrypt with new key
        const encrypted = await this.encryptData(tenantId, decrypted.decrypted_data);
        
        // Update database
        await this.db.query(`
          UPDATE encrypted_secrets 
          SET encrypted_value = $1, encryption_key_version = $2, updated_at = NOW()
          WHERE id = $3
        `, [encrypted.encrypted_data, newKey.key_version, secret.id]);

        recordsProcessed++;
      } catch (error: any) {
        logger.error({ 
          tenant_id: tenantId, 
          secret_id: secret.id, 
          error: error.message 
        }, 'Failed to re-encrypt secret');
      }
    }

    // Re-encrypt evidence metadata
    const evidenceResult = await this.db.query(`
      SELECT id, encrypted_metadata FROM encrypted_evidence 
      WHERE tenant_id = $1 AND encryption_key_version = $2
    `, [tenantId, oldKey.key_version]);

    totalRecords += evidenceResult.rows.length;

    for (const evidence of evidenceResult.rows) {
      try {
        // Decrypt with old key
        const decrypted = await this.decryptData(tenantId, evidence.encrypted_metadata, oldKey.key_version);
        
        // Encrypt with new key
        const encrypted = await this.encryptData(tenantId, decrypted.decrypted_data);
        
        // Update database
        await this.db.query(`
          UPDATE encrypted_evidence 
          SET encrypted_metadata = $1, encryption_key_version = $2
          WHERE id = $3
        `, [encrypted.encrypted_data, newKey.key_version, evidence.id]);

        recordsProcessed++;
      } catch (error: any) {
        logger.error({ 
          tenant_id: tenantId, 
          evidence_id: evidence.id, 
          error: error.message 
        }, 'Failed to re-encrypt evidence');
      }
    }

    return { records_processed: recordsProcessed, total_records: totalRecords };
  }

  private async rollbackKeyRotation(oldKey: TenantEncryptionKey, newKey: TenantEncryptionKey): Promise<void> {
    logger.info({ 
      tenant_id: oldKey.tenant_id,
      old_key_id: oldKey.id,
      new_key_id: newKey.id 
    }, 'Rolling back key rotation');

    try {
      // Reactivate old key
      await this.db.query(`
        UPDATE tenant_encryption_keys 
        SET status = 'active', retired_at = NULL, updated_at = NOW()
        WHERE id = $1
      `, [oldKey.id]);

      // Mark new key as retired
      await this.db.query(`
        UPDATE tenant_encryption_keys 
        SET status = 'retired', retired_at = NOW(), updated_at = NOW()
        WHERE id = $1
      `, [newKey.id]);

      logger.info({ 
        tenant_id: oldKey.tenant_id 
      }, 'Key rotation rollback completed');
    } catch (error: any) {
      logger.error({ 
        tenant_id: oldKey.tenant_id, 
        error: error.message 
      }, 'Failed to rollback key rotation');
    }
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
  }
}

export default KMSService;