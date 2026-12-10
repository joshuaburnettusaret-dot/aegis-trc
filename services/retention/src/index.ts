import { Pool } from 'pg';
import * as crypto from 'crypto';
import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';

const logger = pino({ level: 'info' });

export interface RetentionPolicy {
  id: string;
  tenant_id: string;
  dataset: 'raw_events' | 'normalized_events' | 'audit_events' | 'evidence';
  retention_days: number;
  action: 'delete' | 'anonymize';
  anonymization_fields?: string[];
  enabled: boolean;
  created_at: Date;
  updated_at: Date;
  created_by: string;
}

export interface RetentionPolicyRequest {
  tenant_id: string;
  dataset: RetentionPolicy['dataset'];
  retention_days: number;
  action: RetentionPolicy['action'];
  anonymization_fields?: string[];
  enabled?: boolean;
}

export interface RetentionExecutionResult {
  policy_id: string;
  dataset: string;
  records_processed: number;
  records_deleted: number;
  records_anonymized: number;
  execution_status: 'completed' | 'failed' | 'partial';
  error_message?: string;
}

export class RetentionService {
  private db: Pool;
  private anonymizationSalt: string;

  constructor() {
    this.db = new Pool({
      connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/aegis_cyber',
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    });

    // Generate or retrieve anonymization salt
    this.anonymizationSalt = process.env.ANONYMIZATION_SALT || crypto.randomBytes(32).toString('hex');
  }

  // Create retention policy
  async createRetentionPolicy(request: RetentionPolicyRequest, createdBy: string): Promise<RetentionPolicy> {
    const requestId = uuidv4();
    logger.info({ 
      tenant_id: request.tenant_id,
      dataset: request.dataset,
      retention_days: request.retention_days,
      action: request.action,
      created_by: createdBy,
      request_id: requestId 
    }, 'Creating retention policy');

    try {
      // Check if policy already exists for this tenant/dataset
      const existingPolicy = await this.db.query(`
        SELECT id FROM retention_policies 
        WHERE tenant_id = $1 AND dataset = $2
      `, [request.tenant_id, request.dataset]);

      if (existingPolicy.rows.length > 0) {
        throw new Error(`Retention policy already exists for dataset '${request.dataset}'`);
      }

      // Validate anonymization fields if action is anonymize
      if (request.action === 'anonymize' && (!request.anonymization_fields || request.anonymization_fields.length === 0)) {
        throw new Error('Anonymization fields are required when action is anonymize');
      }

      // Create policy
      const result = await this.db.query(`
        INSERT INTO retention_policies (
          tenant_id, dataset, retention_days, action, 
          anonymization_fields, enabled, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *
      `, [
        request.tenant_id,
        request.dataset,
        request.retention_days,
        request.action,
        request.anonymization_fields ? JSON.stringify(request.anonymization_fields) : null,
        request.enabled !== false, // Default to true
        createdBy
      ]);

      const policy = result.rows[0];

      // Audit log
      await this.auditLog({
        tenant_id: request.tenant_id,
        event_type: 'retention_policy_creation',
        resource_type: 'retention_policy',
        resource_id: policy.id,
        action: 'create',
        actor_id: createdBy,
        actor_type: 'user',
        success: true,
        details: {
          dataset: request.dataset,
          retention_days: request.retention_days,
          action: request.action,
          anonymization_fields: request.anonymization_fields,
        },
      });

      logger.info({ 
        tenant_id: request.tenant_id,
        policy_id: policy.id,
        dataset: request.dataset,
        request_id: requestId 
      }, 'Retention policy created successfully');

      return policy;
    } catch (error: any) {
      logger.error({ 
        tenant_id: request.tenant_id,
        dataset: request.dataset,
        error: error.message,
        request_id: requestId 
      }, 'Failed to create retention policy');

      await this.auditLog({
        tenant_id: request.tenant_id,
        event_type: 'retention_policy_creation',
        resource_type: 'retention_policy',
        action: 'create',
        actor_id: createdBy,
        actor_type: 'user',
        success: false,
        error_message: error.message,
        details: {
          dataset: request.dataset,
          retention_days: request.retention_days,
          action: request.action,
        },
      });

      throw error;
    }
  }

  // Update retention policy
  async updateRetentionPolicy(policyId: string, updates: Partial<RetentionPolicyRequest>, updatedBy: string): Promise<RetentionPolicy> {
    const requestId = uuidv4();
    logger.info({ 
      policy_id: policyId,
      updates,
      updated_by: updatedBy,
      request_id: requestId 
    }, 'Updating retention policy');

    try {
      // Get existing policy
      const existingResult = await this.db.query(`
        SELECT * FROM retention_policies WHERE id = $1
      `, [policyId]);

      if (existingResult.rows.length === 0) {
        throw new Error('Retention policy not found');
      }

      const existingPolicy = existingResult.rows[0];

      // Validate anonymization fields if action is being changed to anonymize
      if (updates.action === 'anonymize' && (!updates.anonymization_fields || updates.anonymization_fields.length === 0)) {
        throw new Error('Anonymization fields are required when action is anonymize');
      }

      // Build update query
      const updateFields = [];
      const updateValues = [];
      let paramCount = 1;

      if (updates.retention_days !== undefined) {
        updateFields.push(`retention_days = $${paramCount++}`);
        updateValues.push(updates.retention_days);
      }

      if (updates.action !== undefined) {
        updateFields.push(`action = $${paramCount++}`);
        updateValues.push(updates.action);
      }

      if (updates.anonymization_fields !== undefined) {
        updateFields.push(`anonymization_fields = $${paramCount++}`);
        updateValues.push(JSON.stringify(updates.anonymization_fields));
      }

      if (updates.enabled !== undefined) {
        updateFields.push(`enabled = $${paramCount++}`);
        updateValues.push(updates.enabled);
      }

      updateFields.push(`updated_at = NOW()`);
      updateValues.push(policyId);

      const result = await this.db.query(`
        UPDATE retention_policies 
        SET ${updateFields.join(', ')}
        WHERE id = $${paramCount}
        RETURNING *
      `, updateValues);

      const updatedPolicy = result.rows[0];

      // Audit log
      await this.auditLog({
        tenant_id: existingPolicy.tenant_id,
        event_type: 'retention_policy_update',
        resource_type: 'retention_policy',
        resource_id: policyId,
        action: 'update',
        actor_id: updatedBy,
        actor_type: 'user',
        success: true,
        details: {
          dataset: existingPolicy.dataset,
          updated_fields: Object.keys(updates),
          old_values: {
            retention_days: existingPolicy.retention_days,
            action: existingPolicy.action,
            enabled: existingPolicy.enabled,
          },
          new_values: updates,
        },
      });

      logger.info({ 
        policy_id: policyId,
        tenant_id: existingPolicy.tenant_id,
        request_id: requestId 
      }, 'Retention policy updated successfully');

      return updatedPolicy;
    } catch (error: any) {
      logger.error({ 
        policy_id: policyId,
        error: error.message,
        request_id: requestId 
      }, 'Failed to update retention policy');

      await this.auditLog({
        event_type: 'retention_policy_update',
        resource_type: 'retention_policy',
        resource_id: policyId,
        action: 'update',
        actor_id: updatedBy,
        actor_type: 'user',
        success: false,
        error_message: error.message,
      });

      throw error;
    }
  }

  // Delete retention policy
  async deleteRetentionPolicy(policyId: string, deletedBy: string): Promise<void> {
    const requestId = uuidv4();
    logger.info({ 
      policy_id: policyId,
      deleted_by: deletedBy,
      request_id: requestId 
    }, 'Deleting retention policy');

    try {
      // Get existing policy for audit
      const existingResult = await this.db.query(`
        SELECT * FROM retention_policies WHERE id = $1
      `, [policyId]);

      if (existingResult.rows.length === 0) {
        throw new Error('Retention policy not found');
      }

      const existingPolicy = existingResult.rows[0];

      // Delete policy
      await this.db.query(`
        DELETE FROM retention_policies WHERE id = $1
      `, [policyId]);

      // Audit log
      await this.auditLog({
        tenant_id: existingPolicy.tenant_id,
        event_type: 'retention_policy_deletion',
        resource_type: 'retention_policy',
        resource_id: policyId,
        action: 'delete',
        actor_id: deletedBy,
        actor_type: 'user',
        success: true,
        details: {
          dataset: existingPolicy.dataset,
          retention_days: existingPolicy.retention_days,
          action: existingPolicy.action,
        },
      });

      logger.info({ 
        policy_id: policyId,
        tenant_id: existingPolicy.tenant_id,
        request_id: requestId 
      }, 'Retention policy deleted successfully');
    } catch (error: any) {
      logger.error({ 
        policy_id: policyId,
        error: error.message,
        request_id: requestId 
      }, 'Failed to delete retention policy');

      await this.auditLog({
        event_type: 'retention_policy_deletion',
        resource_type: 'retention_policy',
        resource_id: policyId,
        action: 'delete',
        actor_id: deletedBy,
        actor_type: 'user',
        success: false,
        error_message: error.message,
      });

      throw error;
    }
  }

  // Get retention policies for tenant
  async getRetentionPolicies(tenantId: string): Promise<RetentionPolicy[]> {
    const result = await this.db.query(`
      SELECT * FROM retention_policies 
      WHERE tenant_id = $1 
      ORDER BY dataset, created_at DESC
    `, [tenantId]);

    return result.rows;
  }

  // Execute retention policies (scheduled job)
  async executeRetentionPolicies(): Promise<RetentionExecutionResult[]> {
    const sessionId = uuidv4();
    logger.info({ session_id: sessionId }, 'Starting retention policy execution');

    try {
      // Get all enabled retention policies
      const policies = await this.db.query(`
        SELECT * FROM retention_policies 
        WHERE enabled = true 
        ORDER BY tenant_id, dataset
      `);

      const results: RetentionExecutionResult[] = [];

      for (const policy of policies.rows) {
        try {
          logger.info({ 
            session_id: sessionId,
            policy_id: policy.id,
            tenant_id: policy.tenant_id,
            dataset: policy.dataset,
            action: policy.action 
          }, 'Executing retention policy');

          const result = await this.executePolicy(policy);
          results.push(result);

          logger.info({ 
            session_id: sessionId,
            policy_id: policy.id,
            records_processed: result.records_processed,
            records_deleted: result.records_deleted,
            records_anonymized: result.records_anonymized 
          }, 'Retention policy executed successfully');

        } catch (error: any) {
          logger.error({ 
            session_id: sessionId,
            policy_id: policy.id,
            error: error.message 
          }, 'Failed to execute retention policy');

          results.push({
            policy_id: policy.id,
            dataset: policy.dataset,
            records_processed: 0,
            records_deleted: 0,
            records_anonymized: 0,
            execution_status: 'failed',
            error_message: error.message,
          });
        }

        // Add delay between policy executions
        await this.sleep(2000); // 2 second delay
      }

      // Log execution summary
      const summary = {
        total_policies: results.length,
        successful: results.filter(r => r.execution_status === 'completed').length,
        failed: results.filter(r => r.execution_status === 'failed').length,
        total_records_deleted: results.reduce((sum, r) => sum + r.records_deleted, 0),
        total_records_anonymized: results.reduce((sum, r) => sum + r.records_anonymized, 0),
      };

      logger.info({ 
        session_id: sessionId,
        summary 
      }, 'Retention policy execution completed');

      // Audit summary
      await this.auditLog({
        event_type: 'retention_execution_batch',
        resource_type: 'retention_policies',
        action: 'execute',
        actor_type: 'scheduler',
        success: summary.failed === 0,
        details: {
          session_id: sessionId,
          ...summary,
        },
      });

      return results;
    } catch (error: any) {
      logger.error({ 
        session_id: sessionId,
        error: error.message 
      }, 'Retention policy execution failed');

      throw error;
    }
  }

  // Execute single retention policy
  private async executePolicy(policy: RetentionPolicy): Promise<RetentionExecutionResult> {
    const startTime = new Date();
    let recordsProcessed = 0;
    let recordsDeleted = 0;
    let recordsAnonymized = 0;

    try {
      // Calculate cutoff date
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - policy.retention_days);

      // Get table name based on dataset
      const tableName = this.getTableName(policy.dataset);
      
      if (policy.action === 'delete') {
        // Delete old records
        const deleteResult = await this.db.query(`
          DELETE FROM ${tableName} 
          WHERE tenant_id = $1 AND created_at < $2
        `, [policy.tenant_id, cutoffDate]);

        recordsDeleted = deleteResult.rowCount || 0;
        recordsProcessed = recordsDeleted;

      } else if (policy.action === 'anonymize') {
        // Anonymize old records
        const anonymizationFields = JSON.parse(policy.anonymization_fields || '[]');
        
        // Get records to anonymize
        const recordsResult = await this.db.query(`
          SELECT * FROM ${tableName} 
          WHERE tenant_id = $1 AND created_at < $2
        `, [policy.tenant_id, cutoffDate]);

        recordsProcessed = recordsResult.rows.length;

        // Anonymize each record
        for (const record of recordsResult.rows) {
          const anonymizedData = this.anonymizeRecord(record, anonymizationFields);
          
          // Update record with anonymized data
          const updateFields = anonymizationFields.map((field: string, index: number) => 
            `${field} = $${index + 3}`
          ).join(', ');

          const updateValues = [
            record.id,
            policy.tenant_id,
            ...anonymizationFields.map((field: string) => anonymizedData[field])
          ];

          await this.db.query(`
            UPDATE ${tableName} 
            SET ${updateFields}, updated_at = NOW()
            WHERE id = $1 AND tenant_id = $2
          `, updateValues);

          recordsAnonymized++;
        }
      }

      // Log execution result
      await this.db.query(`
        INSERT INTO retention_execution_log (
          tenant_id, policy_id, dataset, action, records_processed,
          records_deleted, records_anonymized, execution_status,
          started_at, completed_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
      `, [
        policy.tenant_id,
        policy.id,
        policy.dataset,
        policy.action,
        recordsProcessed,
        recordsDeleted,
        recordsAnonymized,
        'completed',
        startTime
      ]);

      // Audit log
      await this.auditLog({
        tenant_id: policy.tenant_id,
        event_type: 'retention_execution',
        resource_type: 'retention_policy',
        resource_id: policy.id,
        action: policy.action,
        actor_type: 'scheduler',
        success: true,
        details: {
          dataset: policy.dataset,
          cutoff_date: cutoffDate.toISOString(),
          records_processed: recordsProcessed,
          records_deleted: recordsDeleted,
          records_anonymized: recordsAnonymized,
        },
      });

      return {
        policy_id: policy.id,
        dataset: policy.dataset,
        records_processed: recordsProcessed,
        records_deleted: recordsDeleted,
        records_anonymized: recordsAnonymized,
        execution_status: 'completed',
      };

    } catch (error: any) {
      // Log execution error
      await this.db.query(`
        INSERT INTO retention_execution_log (
          tenant_id, policy_id, dataset, action, records_processed,
          records_deleted, records_anonymized, execution_status,
          error_message, started_at, completed_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
      `, [
        policy.tenant_id,
        policy.id,
        policy.dataset,
        policy.action,
        recordsProcessed,
        recordsDeleted,
        recordsAnonymized,
        'failed',
        error.message,
        startTime
      ]);

      // Audit log
      await this.auditLog({
        tenant_id: policy.tenant_id,
        event_type: 'retention_execution',
        resource_type: 'retention_policy',
        resource_id: policy.id,
        action: policy.action,
        actor_type: 'scheduler',
        success: false,
        error_message: error.message,
        details: {
          dataset: policy.dataset,
        },
      });

      throw error;
    }
  }

  // Anonymize record fields
  private anonymizeRecord(record: any, fields: string[]): any {
    const anonymized: any = {};

    for (const field of fields) {
      if (record[field]) {
        // Use irreversible hashing with salt for anonymization
        const hash = crypto.createHash('sha256');
        hash.update(record[field] + this.anonymizationSalt);
        anonymized[field] = 'anon_' + hash.digest('hex').substring(0, 16);
      } else {
        anonymized[field] = null;
      }
    }

    return anonymized;
  }

  // Get table name for dataset
  private getTableName(dataset: string): string {
    switch (dataset) {
      case 'raw_events':
        return 'raw_events';
      case 'normalized_events':
        return 'normalized_events';
      case 'audit_events':
        return 'security_audit_log';
      case 'evidence':
        return 'encrypted_evidence';
      default:
        throw new Error(`Unknown dataset: ${dataset}`);
    }
  }

  // Get retention execution history
  async getRetentionHistory(tenantId?: string, limit: number = 50): Promise<any[]> {
    let query = `
      SELECT 
        rel.*,
        rp.dataset,
        rp.action,
        rp.retention_days
      FROM retention_execution_log rel
      JOIN retention_policies rp ON rel.policy_id = rp.id
    `;
    const params = [];

    if (tenantId) {
      query += ' WHERE rel.tenant_id = $1';
      params.push(tenantId);
    }

    query += ' ORDER BY rel.started_at DESC LIMIT $' + (params.length + 1);
    params.push(limit);

    const result = await this.db.query(query, params);
    return result.rows;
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

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async close(): Promise<void> {
    await this.db.end();
  }
}

export default RetentionService;