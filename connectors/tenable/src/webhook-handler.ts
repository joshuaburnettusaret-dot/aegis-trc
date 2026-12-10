import crypto from 'crypto';
import {
  WebhookHandler,
  WebhookPayload,
  NormalizedRecord,
  Normalizer,
  ConnectorLogger,
} from '@aegis/connectors-sdk';

export class TenableWebhookHandler implements WebhookHandler {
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

      // Validate Tenable webhook structure
      if (!this.isValidTenableWebhook(payload.body)) {
        this.logger.warn('Invalid Tenable webhook structure');
        return false;
      }

      return true;
    } catch (error: any) {
      this.logger.error('Webhook verification failed', { error: error.message });
      return false;
    }
  }

  async process(payload: WebhookPayload): Promise<NormalizedRecord[]> {
    this.logger.info('Processing Tenable webhook', {
      content_type: payload.headers['content-type'],
      body_size: JSON.stringify(payload.body).length,
    });

    try {
      const records: NormalizedRecord[] = [];

      // Handle different Tenable webhook types
      if (this.isAssetWebhook(payload.body)) {
        const assetRecords = await this.processAsset(payload.body);
        records.push(...assetRecords);
      } else if (this.isVulnerabilityWebhook(payload.body)) {
        const vulnRecords = await this.processVulnerability(payload.body);
        records.push(...vulnRecords);
      } else if (this.isScanWebhook(payload.body)) {
        const scanRecords = await this.processScan(payload.body);
        records.push(...scanRecords);
      } else {
        // Generic Tenable event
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

  private isValidTenableWebhook(body: any): boolean {
    return body && (body.event_type || body.scan_id || body.asset || body.vulnerability);
  }

  private isAssetWebhook(body: any): boolean {
    return body && (body.event_type === 'asset' || body.asset || 
           (body.data && body.data.asset));
  }

  private isVulnerabilityWebhook(body: any): boolean {
    return body && (body.event_type === 'vulnerability' || body.vulnerability ||
           (body.data && body.data.vulnerability));
  }

  private isScanWebhook(body: any): boolean {
    return body && (body.event_type === 'scan' || body.scan_id ||
           (body.data && body.data.scan));
  }

  private async processAsset(webhookData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing Tenable asset webhook', {
      asset_id: webhookData.asset?.id || webhookData.data?.asset?.id,
    });

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'tenable_webhook_asset',
      source_type: 'tenable',
      connector_config: {},
    };

    const asset = webhookData.asset || webhookData.data?.asset || webhookData;
    
    try {
      return await this.normalizer.normalize(asset, context);
    } catch (error: any) {
      this.logger.error('Failed to normalize asset webhook', {
        error: error.message,
        asset_id: asset.id || asset.uuid,
      });
      return [];
    }
  }

  private async processVulnerability(webhookData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing Tenable vulnerability webhook', {
      plugin_id: webhookData.vulnerability?.plugin_id || webhookData.data?.vulnerability?.plugin_id,
    });

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'tenable_webhook_vulnerability',
      source_type: 'tenable',
      connector_config: {},
    };

    const vulnerability = webhookData.vulnerability || webhookData.data?.vulnerability || webhookData;
    
    try {
      return await this.normalizer.normalize(vulnerability, context);
    } catch (error: any) {
      this.logger.error('Failed to normalize vulnerability webhook', {
        error: error.message,
        plugin_id: vulnerability.plugin_id,
      });
      return [];
    }
  }

  private async processScan(webhookData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing Tenable scan webhook', {
      scan_id: webhookData.scan_id || webhookData.data?.scan?.id,
    });

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'tenable_webhook_scan',
      source_type: 'tenable',
      connector_config: {},
    };

    // Convert scan event to incident format
    const scan = webhookData.data?.scan || webhookData;
    const incident = {
      id: scan.id || scan.scan_id,
      name: `Tenable Scan: ${scan.name || scan.id}`,
      description: `Scan completed: ${scan.name || 'Unknown scan'}`,
      status: scan.status,
      created_at: scan.created_at || new Date().toISOString(),
      updated_at: scan.updated_at || new Date().toISOString(),
    };
    
    try {
      return await this.normalizer.normalize(incident, context);
    } catch (error: any) {
      this.logger.error('Failed to normalize scan webhook', {
        error: error.message,
        scan_id: scan.id,
      });
      return [];
    }
  }

  private async processGeneric(webhookData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing generic Tenable webhook');

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'tenable_webhook_generic',
      source_type: 'tenable',
      connector_config: {},
    };

    try {
      return await this.normalizer.normalize(webhookData, context);
    } catch (error: any) {
      this.logger.error('Failed to normalize generic webhook', {
        error: error.message,
      });
      return [];
    }
  }

  private cleanupOldSignatures(): void {
    this.processedSignatures.clear();
    this.logger.debug('Cleaned up old webhook signatures');
  }
}