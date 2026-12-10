import {
  BaseConnector,
  ApiKeyAuthProvider,
  HttpFetcher,
  ConnectorConfig,
  NormalizedRecord,
  ConnectorLogger,
  RateLimiter,
} from '@aegis/connectors-sdk';
import { TenableNormalizer } from './normalizer';
import { TenableBackfill } from './backfill';
import { TenableWebhookHandler } from './webhook-handler';

export interface TenableConfig extends ConnectorConfig {
  credentials: {
    type: 'api_key';
    accessKey: string;
    secretKey: string;
  };
  settings: {
    baseUrl?: string;
    pollInterval?: number; // minutes
    webhookSecret?: string;
    deltaField?: string; // Default: last_seen
    scanTypes?: string[]; // credentialed, uncredentialed, etc.
  };
}

export interface TenableAsset {
  id: string;
  uuid: string;
  hostname: string;
  fqdn: string;
  ipv4: string[];
  ipv6: string[];
  mac_address: string[];
  operating_system: string[];
  system_type: string;
  first_seen: string;
  last_seen: string;
  sources: Array<{
    name: string;
    first_seen: string;
    last_seen: string;
  }>;
  tags: Array<{
    key: string;
    value: string;
    added_by: string;
    added_at: string;
  }>;
  network_id: string;
  agent_uuid?: string;
  bios_uuid?: string;
  aws_ec2_instance_id?: string;
  aws_ec2_instance_ami_id?: string;
  azure_vm_id?: string;
  gcp_instance_id?: string;
}

export interface TenableVulnerability {
  asset: {
    id: string;
    uuid: string;
    hostname: string;
    fqdn: string;
    ipv4: string;
    ipv6: string;
  };
  plugin: {
    id: number;
    name: string;
    family: string;
    type: string;
  };
  scan: {
    id: string;
    uuid: string;
    schedule_id: string;
    completed_at: string;
  };
  output: string;
  port: {
    port: number;
    protocol: string;
    service: string;
  };
  severity: {
    id: number;
    name: string;
    default_id: number;
    modification_type: string;
  };
  first_found: string;
  last_found: string;
  state: string;
  indexed: string;
}

export interface TenableFinding {
  asset: TenableAsset;
  plugin_id: number;
  plugin_name: string;
  plugin_family: string;
  severity: number;
  state: string;
  first_found: string;
  last_found: string;
  output: string;
  port: number;
  protocol: string;
  service: string;
}

export class TenableConnector extends BaseConnector {
  private config: TenableConfig;
  private pollInterval?: NodeJS.Timeout;
  private lastSyncTimestamp: Date;

  constructor(config: TenableConfig, logger?: ConnectorLogger) {
    const authProvider = new ApiKeyAuthProvider(
      config.credentials.accessKey,
      config.credentials.secretKey,
      logger
    );

    const rateLimiter = new RateLimiter(
      config.rateLimits?.requestsPerMinute || 200,
      200 / 60 // ~3.33 requests per second
    );

    const baseUrl = config.settings.baseUrl || 'https://cloud.tenable.com';
    const fetcher = new HttpFetcher(
      baseUrl,
      authProvider,
      { rateLimiter, logger }
    );

    const normalizer = new TenableNormalizer(logger);
    const backfill = new TenableBackfill(fetcher, normalizer, logger);
    const webhookHandler = new TenableWebhookHandler(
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
      this.logger.info('Testing Tenable connection');
      
      // Test basic connectivity and auth
      const response = await this.fetcher.fetch('/users/current');
      
      if (!response || !response.uuid) {
        throw new Error('Invalid response from Tenable API');
      }

      // Test assets endpoint
      await this.fetcher.fetch('/assets');

      // Test vulnerabilities endpoint
      await this.fetcher.fetch('/workbenches/vulnerabilities');

      this.logger.info('Tenable connection test successful');
      return true;
    } catch (error: any) {
      this.logger.error('Tenable connection test failed', { error: error.message });
      return false;
    }
  }

  async sync(): Promise<NormalizedRecord[]> {
    const startTime = Date.now();
    this.logger.info('Starting Tenable sync');

    try {
      const allRecords: NormalizedRecord[] = [];

      // Sync assets
      const assetRecords = await this.syncAssets();
      allRecords.push(...assetRecords);

      // Sync vulnerabilities
      const vulnRecords = await this.syncVulnerabilities();
      allRecords.push(...vulnRecords);

      const duration = Date.now() - startTime;
      this.updateMetrics(true, duration);

      this.logger.auditDataFetch(
        this.config.type,
        this.config.credentials.accessKey, // Using accessKey as tenant_id for demo
        allRecords.length
      );

      this.logger.info('Tenable sync completed', {
        records_count: allRecords.length,
        duration_ms: duration,
      });

      // Update last sync timestamp
      this.lastSyncTimestamp = new Date();

      return allRecords;
    } catch (error: any) {
      const duration = Date.now() - startTime;
      this.updateMetrics(false, duration);
      
      this.logger.error('Tenable sync failed', { error: error.message });
      throw error;
    }
  }

  private async syncAssets(): Promise<NormalizedRecord[]> {
    this.logger.debug('Syncing Tenable assets');

    try {
      const deltaField = this.config.settings.deltaField || 'last_seen';
      const lastSync = this.formatTenableDate(this.lastSyncTimestamp);

      // Get assets with delta sync
      const response = await this.fetcher.fetch('/assets', {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      if (!response.assets) {
        this.logger.warn('No assets returned from Tenable');
        return [];
      }

      // Filter assets by last_seen timestamp
      const recentAssets = response.assets.filter((asset: TenableAsset) => {
        const lastSeen = new Date(asset.last_seen);
        return lastSeen >= this.lastSyncTimestamp;
      });

      return this.processRecords(recentAssets, {
        tenant_id: this.config.credentials.accessKey,
        source_id: 'tenable_assets',
        source_type: 'tenable',
        connector_config: this.config,
      });
    } catch (error: any) {
      this.logger.error('Failed to sync Tenable assets', { error: error.message });
      return [];
    }
  }

  private async syncVulnerabilities(): Promise<NormalizedRecord[]> {
    this.logger.debug('Syncing Tenable vulnerabilities');

    try {
      const lastSync = this.formatTenableDate(this.lastSyncTimestamp);

      // Get vulnerabilities from workbenches endpoint
      const response = await this.fetcher.fetch('/workbenches/vulnerabilities', {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      if (!response.vulnerabilities) {
        this.logger.warn('No vulnerabilities returned from Tenable');
        return [];
      }

      // Get detailed vulnerability data
      const detailedVulns: TenableVulnerability[] = [];
      
      for (const vuln of response.vulnerabilities.slice(0, 100)) { // Limit for demo
        try {
          const detailResponse = await this.fetcher.fetch(`/workbenches/vulnerabilities/${vuln.plugin_id}/info`);
          if (detailResponse) {
            detailedVulns.push({
              ...vuln,
              ...detailResponse,
            });
          }
        } catch (error: any) {
          this.logger.warn('Failed to get vulnerability details', {
            plugin_id: vuln.plugin_id,
            error: error.message,
          });
        }
      }

      return this.processRecords(detailedVulns, {
        tenant_id: this.config.credentials.accessKey,
        source_id: 'tenable_vulnerabilities',
        source_type: 'tenable',
        connector_config: this.config,
      });
    } catch (error: any) {
      this.logger.error('Failed to sync Tenable vulnerabilities', { error: error.message });
      return [];
    }
  }

  async syncFindings(): Promise<NormalizedRecord[]> {
    this.logger.debug('Syncing Tenable findings');

    try {
      // Get export job for findings
      const exportResponse = await this.fetcher.fetch('/vulns/export', {
        method: 'POST',
        body: JSON.stringify({
          num_assets: 1000,
          filters: {
            last_found: this.formatTenableDate(this.lastSyncTimestamp),
          },
        }),
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (!exportResponse.export_uuid) {
        throw new Error('Failed to create export job');
      }

      // Wait for export to complete
      const exportUuid = exportResponse.export_uuid;
      await this.waitForExportCompletion(exportUuid);

      // Download export chunks
      const findings: TenableFinding[] = [];
      const statusResponse = await this.fetcher.fetch(`/vulns/export/${exportUuid}/status`);
      
      if (statusResponse.chunks_available) {
        for (let i = 0; i < statusResponse.chunks_available.length; i++) {
          const chunkResponse = await this.fetcher.fetch(`/vulns/export/${exportUuid}/chunks/${i}`);
          if (chunkResponse && Array.isArray(chunkResponse)) {
            findings.push(...chunkResponse);
          }
        }
      }

      return this.processRecords(findings, {
        tenant_id: this.config.credentials.accessKey,
        source_id: 'tenable_findings',
        source_type: 'tenable',
        connector_config: this.config,
      });
    } catch (error: any) {
      this.logger.error('Failed to sync Tenable findings', { error: error.message });
      return [];
    }
  }

  private async waitForExportCompletion(exportUuid: string, maxWaitTime: number = 300000): Promise<void> {
    const startTime = Date.now();
    
    while (Date.now() - startTime < maxWaitTime) {
      const statusResponse = await this.fetcher.fetch(`/vulns/export/${exportUuid}/status`);
      
      if (statusResponse.status === 'FINISHED') {
        return;
      } else if (statusResponse.status === 'ERROR') {
        throw new Error('Tenable export job failed');
      }
      
      // Wait 5 seconds before checking again
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
    
    throw new Error('Tenable export job timed out');
  }

  private formatTenableDate(date: Date): string {
    return Math.floor(date.getTime() / 1000).toString();
  }

  startPolling(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
    }

    const intervalMs = (this.config.settings.pollInterval || 60) * 60 * 1000;
    
    this.pollInterval = setInterval(async () => {
      try {
        await this.sync();
      } catch (error: any) {
        this.logger.error('Polling sync failed', { error: error.message });
      }
    }, intervalMs);

    this.logger.info('Started Tenable polling', { 
      interval_minutes: this.config.settings.pollInterval || 60 
    });
  }

  stopPolling(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = undefined;
      this.logger.info('Stopped Tenable polling');
    }
  }

  protected async cleanup(): Promise<void> {
    this.stopPolling();
    await super.cleanup();
  }
}

export default TenableConnector;