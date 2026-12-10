import {
  BaseConnector,
  OAuthProvider,
  HttpFetcher,
  ConnectorConfig,
  NormalizedRecord,
  ConnectorLogger,
  RateLimiter,
} from '@aegis/connectors-sdk';
import { ServiceNowNormalizer } from './normalizer';
import { ServiceNowBackfill } from './backfill';
import { ServiceNowWebhookHandler } from './webhook-handler';

export interface ServiceNowConfig extends ConnectorConfig {
  credentials: {
    type: 'oauth';
    clientId: string;
    clientSecret: string;
    accessToken?: string;
    refreshToken?: string;
  };
  settings: {
    instanceUrl: string;
    tables: string[];
    pollInterval?: number; // minutes
    webhookSecret?: string;
    deltaField?: string; // Default: sys_updated_on
  };
}

export interface ServiceNowRecord {
  sys_id: string;
  sys_created_on: string;
  sys_updated_on: string;
  sys_created_by: string;
  sys_updated_by: string;
  [key: string]: any;
}

export interface ServiceNowIncident extends ServiceNowRecord {
  number: string;
  short_description: string;
  description: string;
  state: string;
  priority: string;
  severity: string;
  category: string;
  subcategory: string;
  assigned_to: string;
  assignment_group: string;
  caller_id: string;
  opened_at: string;
  resolved_at: string;
  closed_at: string;
}

export interface ServiceNowCMDB extends ServiceNowRecord {
  name: string;
  asset_tag: string;
  serial_number: string;
  model_id: string;
  manufacturer: string;
  location: string;
  ip_address: string;
  mac_address: string;
  operating_system: string;
  install_status: string;
  operational_status: string;
}

export class ServiceNowConnector extends BaseConnector {
  private config: ServiceNowConfig;
  private pollInterval?: NodeJS.Timeout;
  private lastSyncTimestamp: Date;

  constructor(config: ServiceNowConfig, logger?: ConnectorLogger) {
    const tokenEndpoint = `${config.settings.instanceUrl}/oauth_token.do`;
    const authProvider = new OAuthProvider(
      config.credentials.clientId,
      config.credentials.clientSecret,
      tokenEndpoint,
      logger
    );

    // Set initial tokens if provided
    if (config.credentials.accessToken) {
      authProvider.setTokens(
        config.credentials.accessToken,
        config.credentials.refreshToken
      );
    }

    const rateLimiter = new RateLimiter(
      config.rateLimits?.requestsPerMinute || 100,
      100 / 60 // ~1.67 requests per second
    );

    const fetcher = new HttpFetcher(
      `${config.settings.instanceUrl}/api/now`,
      authProvider,
      { rateLimiter, logger }
    );

    const normalizer = new ServiceNowNormalizer(logger);
    const backfill = new ServiceNowBackfill(fetcher, normalizer, logger);
    const webhookHandler = new ServiceNowWebhookHandler(
      config.settings.webhookSecret || '',
      normalizer,
      logger
    );

    super(config, authProvider, fetcher, normalizer, {
      backfill,
      webhookHandler,
      logger,
    });

    this.config = config;
    this.lastSyncTimestamp = new Date(Date.now() - 24 * 60 * 60 * 1000); // 24 hours ago
  }

  async test(): Promise<boolean> {
    try {
      this.logger.info('Testing ServiceNow connection');
      
      // Test basic connectivity and auth
      const response = await this.fetcher.fetch('/table/sys_user', {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      if (!response || !response.result) {
        throw new Error('Invalid response from ServiceNow instance');
      }

      // Test table access for configured tables
      for (const table of this.config.settings.tables) {
        await this.fetcher.fetch(`/table/${table}`, {
          method: 'GET',
          headers: {
            'Accept': 'application/json',
          },
        });
      }

      this.logger.info('ServiceNow connection test successful');
      return true;
    } catch (error: any) {
      this.logger.error('ServiceNow connection test failed', { error: error.message });
      return false;
    }
  }

  async sync(): Promise<NormalizedRecord[]> {
    const startTime = Date.now();
    this.logger.info('Starting ServiceNow sync');

    try {
      const allRecords: NormalizedRecord[] = [];

      // Sync configured tables
      for (const table of this.config.settings.tables) {
        const records = await this.syncTable(table);
        allRecords.push(...records);
      }

      const duration = Date.now() - startTime;
      this.updateMetrics(true, duration);

      this.logger.auditDataFetch(
        this.config.type,
        this.config.credentials.clientId, // Using clientId as tenant_id for demo
        allRecords.length
      );

      this.logger.info('ServiceNow sync completed', {
        records_count: allRecords.length,
        duration_ms: duration,
      });

      // Update last sync timestamp
      this.lastSyncTimestamp = new Date();

      return allRecords;
    } catch (error: any) {
      const duration = Date.now() - startTime;
      this.updateMetrics(false, duration);
      
      this.logger.error('ServiceNow sync failed', { error: error.message });
      throw error;
    }
  }

  private async syncTable(tableName: string): Promise<NormalizedRecord[]> {
    this.logger.debug('Syncing ServiceNow table', { table: tableName });

    try {
      const deltaField = this.config.settings.deltaField || 'sys_updated_on';
      const lastSync = this.lastSyncTimestamp.toISOString();

      // Build query for delta sync
      const query = `${deltaField}>=${lastSync}`;
      
      const response = await this.fetcher.fetch(`/table/${tableName}`, {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      if (!response.result) {
        this.logger.warn('No results returned from ServiceNow table', { table: tableName });
        return [];
      }

      const records = response.result;
      
      return this.processRecords(records, {
        tenant_id: this.config.credentials.clientId,
        source_id: `servicenow_${tableName}`,
        source_type: 'servicenow',
        connector_config: this.config,
      });
    } catch (error: any) {
      this.logger.error('Failed to sync ServiceNow table', {
        table: tableName,
        error: error.message,
      });
      return [];
    }
  }

  async syncIncidents(): Promise<NormalizedRecord[]> {
    this.logger.debug('Syncing ServiceNow incidents');

    try {
      const deltaField = 'sys_updated_on';
      const lastSync = this.lastSyncTimestamp.toISOString();
      
      const response = await this.fetcher.fetch('/table/incident', {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      const incidents = response.result || [];
      
      return this.processRecords(incidents, {
        tenant_id: this.config.credentials.clientId,
        source_id: 'servicenow_incidents',
        source_type: 'servicenow',
        connector_config: this.config,
      });
    } catch (error: any) {
      this.logger.error('Failed to sync ServiceNow incidents', { error: error.message });
      return [];
    }
  }

  async syncCMDB(): Promise<NormalizedRecord[]> {
    this.logger.debug('Syncing ServiceNow CMDB');

    try {
      const response = await this.fetcher.fetch('/table/cmdb_ci', {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      const assets = response.result || [];
      
      return this.processRecords(assets, {
        tenant_id: this.config.credentials.clientId,
        source_id: 'servicenow_cmdb',
        source_type: 'servicenow',
        connector_config: this.config,
      });
    } catch (error: any) {
      this.logger.error('Failed to sync ServiceNow CMDB', { error: error.message });
      return [];
    }
  }

  startPolling(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
    }

    const intervalMs = (this.config.settings.pollInterval || 30) * 60 * 1000;
    
    this.pollInterval = setInterval(async () => {
      try {
        await this.sync();
      } catch (error: any) {
        this.logger.error('Polling sync failed', { error: error.message });
      }
    }, intervalMs);

    this.logger.info('Started ServiceNow polling', { 
      interval_minutes: this.config.settings.pollInterval || 30 
    });
  }

  stopPolling(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = undefined;
      this.logger.info('Stopped ServiceNow polling');
    }
  }

  protected async cleanup(): Promise<void> {
    this.stopPolling();
    await super.cleanup();
  }
}

export default ServiceNowConnector;