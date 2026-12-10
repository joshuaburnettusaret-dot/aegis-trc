import crypto from 'crypto';
import {
  WebhookHandler,
  WebhookPayload,
  NormalizedRecord,
  Normalizer,
  ConnectorLogger,
} from '@aegis/connectors-sdk';

export class ServiceNowWebhookHandler implements WebhookHandler {
  private secret: string;
  private normalizer: Normalizer;
  private logger: ConnectorLogger;
  private processedSignatures = new Set<string>();
  private readonly maxSignatureAge = 5 * 60 * 1000; // 5 minutes

  constructor(secret: string, normalizer: Normalizer, logger?: ConnectorLogger) {
    this.secret = secret;
    this.normalizer = normalizer;
    this.logger = logger || new ConnectorLogger();
  }

  async verify(payload: WebhookPayload): Promise<boolean> {
    try {
      // Check for replay protection
      if (this.isReplayAttack(payload)) {
        this.logger.warn('Potential replay attack detected', {
          timestamp: payload.timestamp.toISOString(),
        });
        return false;
      }

      // Verify HMAC signature if present
      if (payload.signature && this.secret) {
        const isValid = this.verifyHmacSignature(payload);
        if (!isValid) {
          this.logger.warn('Invalid HMAC signature', {
            provided_signature: payload.signature,
          });
          return false;
        }
      }

      // Check timestamp freshness (within 5 minutes)
      const age = Date.now() - payload.timestamp.getTime();
      if (age > this.maxSignatureAge) {
        this.logger.warn('Webhook payload too old', {
          age_ms: age,
          max_age_ms: this.maxSignatureAge,
        });
        return false;
      }

      // Validate ServiceNow webhook structure
      if (!this.isValidServiceNowWebhook(payload.body)) {
        this.logger.warn('Invalid ServiceNow webhook structure');
        return false;
      }

      return true;
    } catch (error: any) {
      this.logger.error('Webhook verification failed', { error: error.message });
      return false;
    }
  }

  async process(payload: WebhookPayload): Promise<NormalizedRecord[]> {
    this.logger.info('Processing ServiceNow webhook', {
      content_type: payload.headers['content-type'],
      body_size: JSON.stringify(payload.body).length,
    });

    try {
      const records: NormalizedRecord[] = [];

      // Handle different ServiceNow webhook types
      if (this.isIncidentWebhook(payload.body)) {
        const incidentRecords = await this.processIncident(payload.body);
        records.push(...incidentRecords);
      } else if (this.isCMDBWebhook(payload.body)) {
        const assetRecords = await this.processAsset(payload.body);
        records.push(...assetRecords);
      } else if (this.isChangeRequestWebhook(payload.body)) {
        const changeRecords = await this.processChangeRequest(payload.body);
        records.push(...changeRecords);
      } else {
        // Generic ServiceNow record
        const genericRecords = await this.processGeneric(payload.body);
        records.push(...genericRecords);
      }

      // Mark signature as processed for replay protection
      if (payload.signature) {
        this.processedSignatures.add(payload.signature);
        
        // Clean up old signatures periodically
        if (this.processedSignatures.size > 1000) {
          this.cleanupOldSignatures();
        }
      }

      this.logger.info('Webhook processing completed', {
        records_count: records.length,
      });

      return records;
    } catch (error: any) {
      this.logger.error('Webhook processing failed', { error: error.message });
      throw error;
    }
  }

  private verifyHmacSignature(payload: WebhookPayload): boolean {
    if (!payload.signature || !this.secret) return false;

    try {
      const bodyString = JSON.stringify(payload.body);
      const expectedSignature = crypto
        .createHmac('sha256', this.secret)
        .update(bodyString)
        .digest('hex');

      const providedSignature = payload.signature.replace('sha256=', '');
      
      return crypto.timingSafeEqual(
        Buffer.from(expectedSignature, 'hex'),
        Buffer.from(providedSignature, 'hex')
      );
    } catch (error: any) {
      this.logger.error('HMAC verification error', { error: error.message });
      return false;
    }
  }

  private isReplayAttack(payload: WebhookPayload): boolean {
    if (!payload.signature) return false;
    return this.processedSignatures.has(payload.signature);
  }

  private isValidServiceNowWebhook(body: any): boolean {
    return body && (body.sys_id || body.number || body.records);
  }

  private isIncidentWebhook(body: any): boolean {
    return body && (body.number && body.short_description) || 
           (body.table === 'incident') ||
           (body.records && body.records.some((r: any) => r.number));
  }

  private isCMDBWebhook(body: any): boolean {
    return body && (body.table === 'cmdb_ci' || body.asset_tag || 
           (body.records && body.records.some((r: any) => r.asset_tag)));
  }

  private isChangeRequestWebhook(body: any): boolean {
    return body && (body.table === 'change_request' || 
           (body.records && body.records.some((r: any) => r.type === 'change')));
  }

  private async processIncident(webhookData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing ServiceNow incident webhook', {
      incident_number: webhookData.number,
    });

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'servicenow_webhook_incident',
      source_type: 'servicenow',
      connector_config: {},
    };

    // Handle both single record and batch formats
    const incidents = webhookData.records || [webhookData];
    const allRecords: NormalizedRecord[] = [];

    for (const incident of incidents) {
      try {
        const normalized = await this.normalizer.normalize(incident, context);
        allRecords.push(...normalized);
      } catch (error: any) {
        this.logger.error('Failed to normalize incident webhook', {
          error: error.message,
          sys_id: incident.sys_id,
        });
      }
    }

    return allRecords;
  }

  private async processAsset(webhookData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing ServiceNow CMDB webhook', {
      asset_tag: webhookData.asset_tag,
    });

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'servicenow_webhook_cmdb',
      source_type: 'servicenow',
      connector_config: {},
    };

    const assets = webhookData.records || [webhookData];
    const allRecords: NormalizedRecord[] = [];

    for (const asset of assets) {
      try {
        const normalized = await this.normalizer.normalize(asset, context);
        allRecords.push(...normalized);
      } catch (error: any) {
        this.logger.error('Failed to normalize asset webhook', {
          error: error.message,
          sys_id: asset.sys_id,
        });
      }
    }

    return allRecords;
  }

  private async processChangeRequest(webhookData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing ServiceNow change request webhook', {
      change_number: webhookData.number,
    });

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'servicenow_webhook_change',
      source_type: 'servicenow',
      connector_config: {},
    };

    const changes = webhookData.records || [webhookData];
    const allRecords: NormalizedRecord[] = [];

    for (const change of changes) {
      try {
        const normalized = await this.normalizer.normalize(change, context);
        allRecords.push(...normalized);
      } catch (error: any) {
        this.logger.error('Failed to normalize change request webhook', {
          error: error.message,
          sys_id: change.sys_id,
        });
      }
    }

    return allRecords;
  }

  private async processGeneric(webhookData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing generic ServiceNow webhook');

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'servicenow_webhook_generic',
      source_type: 'servicenow',
      connector_config: {},
    };

    const records = webhookData.records || [webhookData];
    const allRecords: NormalizedRecord[] = [];

    for (const record of records) {
      try {
        const normalized = await this.normalizer.normalize(record, context);
        allRecords.push(...normalized);
      } catch (error: any) {
        this.logger.error('Failed to normalize generic webhook', {
          error: error.message,
          sys_id: record.sys_id,
        });
      }
    }

    return allRecords;
  }

  private cleanupOldSignatures(): void {
    this.processedSignatures.clear();
    this.logger.debug('Cleaned up old webhook signatures');
  }
}