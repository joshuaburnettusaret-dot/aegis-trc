import {
  AuthProvider,
  Fetcher,
  Normalizer,
  Backfill,
  WebhookHandler,
  ConnectorConfig,
  ConnectorMetrics,
  ObservabilityHooks,
  NormalizedRecord,
} from './interfaces';
import { ConnectorLogger } from './utils/logger';
import { randomUUID as uuidv4 } from 'crypto';

export abstract class BaseConnector {
  protected config: ConnectorConfig;
  protected authProvider: AuthProvider;
  protected fetcher: Fetcher;
  protected normalizer: Normalizer;
  protected backfill?: Backfill;
  protected webhookHandler?: WebhookHandler;
  protected logger: ConnectorLogger;
  protected metrics: ConnectorMetrics;
  protected hooks?: ObservabilityHooks;

  constructor(
    config: ConnectorConfig,
    authProvider: AuthProvider,
    fetcher: Fetcher,
    normalizer: Normalizer,
    options: {
      backfill?: Backfill;
      webhookHandler?: WebhookHandler;
      logger?: ConnectorLogger;
      hooks?: ObservabilityHooks;
    } = {}
  ) {
    this.config = config;
    this.authProvider = authProvider;
    this.fetcher = fetcher;
    this.normalizer = normalizer;
    this.backfill = options.backfill;
    this.webhookHandler = options.webhookHandler;
    this.logger = options.logger || new ConnectorLogger({
      connector_type: config.type,
      connector_name: config.name,
    });
    this.hooks = options.hooks;

    this.metrics = {
      requests_total: 0,
      requests_success: 0,
      requests_error: 0,
      response_time_ms: 0,
      records_processed: 0,
      records_normalized: 0,
      records_quarantined: 0,
    };
  }

  abstract test(): Promise<boolean>;
  abstract sync(): Promise<NormalizedRecord[]>;

  async install(tenantId: string): Promise<void> {
    this.logger.info('Installing connector', { tenant_id: tenantId });
    
    try {
      // Test authentication
      const isValid = await this.authProvider.isValid();
      if (!isValid) {
        throw new Error('Authentication validation failed');
      }

      // Test connection
      const testResult = await this.test();
      if (!testResult) {
        throw new Error('Connection test failed');
      }

      this.logger.auditConnect(this.config.type, tenantId);
      this.logger.info('Connector installed successfully', { tenant_id: tenantId });
    } catch (error: any) {
      this.logger.error('Connector installation failed', { 
        tenant_id: tenantId, 
        error: error.message 
      });
      throw error;
    }
  }

  async uninstall(tenantId: string): Promise<void> {
    this.logger.info('Uninstalling connector', { tenant_id: tenantId });
    
    try {
      // Perform any cleanup operations
      await this.cleanup();
      
      this.logger.auditDisconnect(this.config.type, tenantId);
      this.logger.info('Connector uninstalled successfully', { tenant_id: tenantId });
    } catch (error: any) {
      this.logger.error('Connector uninstallation failed', { 
        tenant_id: tenantId, 
        error: error.message 
      });
      throw error;
    }
  }

  async getStatus(): Promise<{
    status: 'healthy' | 'degraded' | 'unhealthy';
    last_sync?: Date;
    metrics: ConnectorMetrics;
    errors?: string[];
  }> {
    const errors: string[] = [];
    let status: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';

    try {
      // Check auth
      const authValid = await this.authProvider.isValid();
      if (!authValid) {
        errors.push('Authentication invalid');
        status = 'unhealthy';
      }

      // Check connection
      const healthCheck = await this.fetcher.healthCheck();
      if (!healthCheck) {
        errors.push('Health check failed');
        status = status === 'unhealthy' ? 'unhealthy' : 'degraded';
      }

      // Check error rate
      const errorRate = this.metrics.requests_total > 0 
        ? this.metrics.requests_error / this.metrics.requests_total 
        : 0;
      
      if (errorRate > 0.5) {
        errors.push('High error rate detected');
        status = 'degraded';
      }

    } catch (error: any) {
      errors.push(`Status check failed: ${error.message}`);
      status = 'unhealthy';
    }

    return {
      status,
      metrics: this.metrics,
      errors: errors.length > 0 ? errors : undefined,
    };
  }

  protected async processRecords(rawRecords: any[], context: any): Promise<NormalizedRecord[]> {
    const normalizedRecords: NormalizedRecord[] = [];
    const quarantinedRecords: Array<{ record: any; reason: string }> = [];

    for (const rawRecord of rawRecords) {
      try {
        const normalized = await this.normalizer.normalize(rawRecord, context);
        
        for (const record of normalized) {
          const validation = await this.normalizer.validate(record);
          
          if (validation.valid) {
            normalizedRecords.push(record);
            this.metrics.records_normalized++;
          } else {
            const reason = validation.errors.join('; ');
            quarantinedRecords.push({ record: rawRecord, reason });
            this.metrics.records_quarantined++;
            
            if (this.hooks?.onQuarantined) {
              this.hooks.onQuarantined(rawRecord, reason);
            }
          }
        }
      } catch (error: any) {
        const reason = `Normalization failed: ${error.message}`;
        quarantinedRecords.push({ record: rawRecord, reason });
        this.metrics.records_quarantined++;
        
        if (this.hooks?.onQuarantined) {
          this.hooks.onQuarantined(rawRecord, reason);
        }
      }
    }

    this.metrics.records_processed += rawRecords.length;

    if (this.hooks?.onNormalized) {
      this.hooks.onNormalized(normalizedRecords);
    }

    this.logger.auditNormalization(
      context.tenant_id,
      normalizedRecords.length,
      quarantinedRecords.length
    );

    if (quarantinedRecords.length > 0) {
      this.logger.warn('Records quarantined during processing', {
        quarantined_count: quarantinedRecords.length,
        total_processed: rawRecords.length,
        quarantined_records: quarantinedRecords.slice(0, 5), // Log first 5 for debugging
      });
    }

    return normalizedRecords;
  }

  protected updateMetrics(success: boolean, responseTime: number): void {
    this.metrics.requests_total++;
    this.metrics.response_time_ms = 
      (this.metrics.response_time_ms * (this.metrics.requests_total - 1) + responseTime) / 
      this.metrics.requests_total;
    
    if (success) {
      this.metrics.requests_success++;
    } else {
      this.metrics.requests_error++;
    }
  }

  protected async cleanup(): Promise<void> {
    // Override in subclasses for specific cleanup logic
    this.logger.debug('Performing connector cleanup');
  }
}