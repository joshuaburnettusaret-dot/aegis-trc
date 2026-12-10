import crypto from 'crypto';
import {
  WebhookHandler,
  WebhookPayload,
  NormalizedRecord,
  Normalizer,
  ConnectorLogger,
} from '@aegis/connectors-sdk';

export class SplunkWebhookHandler implements WebhookHandler {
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

      return true;
    } catch (error: any) {
      this.logger.error('Webhook verification failed', { error: error.message });
      return false;
    }
  }

  async process(payload: WebhookPayload): Promise<NormalizedRecord[]> {
    this.logger.info('Processing Splunk webhook', {
      content_type: payload.headers['content-type'],
      body_size: JSON.stringify(payload.body).length,
    });

    try {
      const records: NormalizedRecord[] = [];

      // Handle different Splunk webhook formats
      if (this.isSplunkAlert(payload.body)) {
        const alertRecords = await this.processAlert(payload.body);
        records.push(...alertRecords);
      } else if (this.isSplunkEvent(payload.body)) {
        const eventRecords = await this.processEvent(payload.body);
        records.push(...eventRecords);
      } else {
        this.logger.warn('Unknown webhook payload format', {
          body_keys: Object.keys(payload.body || {}),
        });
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

  private isSplunkAlert(body: any): boolean {
    return body && (body.search_name || body.alert_name || body.trigger_time);
  }

  private isSplunkEvent(body: any): boolean {
    return body && (body._time || body.host || body.source);
  }

  private async processAlert(alertData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing Splunk alert', {
      alert_name: alertData.alert_name || alertData.search_name,
    });

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'splunk_webhook_alert',
      source_type: 'splunk',
      connector_config: {},
    };

    // Convert alert to event format for normalization
    const event = {
      _time: alertData.trigger_time || new Date().toISOString(),
      host: alertData.host || 'unknown',
      source: alertData.search_name || alertData.alert_name,
      sourcetype: 'splunk_alert',
      _raw: JSON.stringify(alertData),
      index: 'alerts',
      rule_name: alertData.alert_name || alertData.search_name,
      severity: alertData.severity || 'medium',
      urgency: alertData.urgency || 'medium',
      security_domain: 'security',
      ...alertData,
    };

    return this.normalizer.normalize(event, context);
  }

  private async processEvent(eventData: any): Promise<NormalizedRecord[]> {
    this.logger.debug('Processing Splunk event', {
      event_time: eventData._time,
      host: eventData.host,
    });

    const context = {
      tenant_id: 'webhook_tenant',
      source_id: 'splunk_webhook_event',
      source_type: 'splunk',
      connector_config: {},
    };

    return this.normalizer.normalize(eventData, context);
  }

  private cleanupOldSignatures(): void {
    // In a production environment, you'd want to implement a more sophisticated
    // cleanup mechanism, possibly with timestamps
    this.processedSignatures.clear();
    this.logger.debug('Cleaned up old webhook signatures');
  }
}