import {
  BaseConnector,
  TokenAuthProvider,
  HttpFetcher,
  ConnectorConfig,
  NormalizedRecord,
  BackfillOptions,
  BackfillResult,
  WebhookPayload,
  ConnectorLogger,
  RateLimiter,
} from '@aegis/connectors-sdk';
import { SplunkNormalizer } from './normalizer';
import { SplunkBackfill } from './backfill';
import { SplunkWebhookHandler } from './webhook-handler';
import crypto from 'crypto';

export interface SplunkConfig extends ConnectorConfig {
  credentials: {
    type: 'token';
    token: string;
  };
  settings: {
    baseUrl: string;
    savedSearches?: string[];
    indexPatterns?: string[];
    pollInterval?: number; // minutes
    webhookSecret?: string;
  };
}

export interface SplunkEvent {
  _time: string;
  host: string;
  source: string;
  sourcetype: string;
  _raw: string;
  index: string;
  [key: string]: any;
}

export interface SplunkNotable extends SplunkEvent {
  urgency: string;
  severity: string;
  rule_name: string;
  security_domain: string;
  asset?: string;
  asset_id?: string;
}

export class SplunkConnector extends BaseConnector {
  private config: SplunkConfig;
  private pollInterval?: NodeJS.Timeout;

  constructor(config: SplunkConfig, logger?: ConnectorLogger) {
    const authProvider = new TokenAuthProvider(config.credentials.token, logger);
    
    const rateLimiter = new RateLimiter(
      config.rateLimits?.requestsPerMinute || 60,
      1 // 1 request per second average
    );

    const fetcher = new HttpFetcher(
      config.settings.baseUrl,
      authProvider,
      { rateLimiter, logger }
    );

    const normalizer = new SplunkNormalizer(logger);
    const backfill = new SplunkBackfill(fetcher, normalizer, logger);
    const webhookHandler = new SplunkWebhookHandler(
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
  }

  async test(): Promise<boolean> {
    try {
      this.logger.info('Testing Splunk connection');
      
      // Test basic connectivity
      const response = await this.fetcher.fetch('/services/server/info');
      
      if (!response || !response.entry) {
        throw new Error('Invalid response from Splunk server');
      }

      // Test search capability
      await this.fetcher.fetch('/services/search/jobs', {
        method: 'POST',
        body: new URLSearchParams({
          search: 'search index=* | head 1',
          exec_mode: 'oneshot',
        }),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });

      this.logger.info('Splunk connection test successful');
      return true;
    } catch (error: any) {
      this.logger.error('Splunk connection test failed', { error: error.message });
      return false;
    }
  }

  async sync(): Promise<NormalizedRecord[]> {
    const startTime = Date.now();
    this.logger.info('Starting Splunk sync');

    try {
      const allRecords: NormalizedRecord[] = [];

      // Sync saved searches
      if (this.config.settings.savedSearches) {
        for (const savedSearch of this.config.settings.savedSearches) {
          const records = await this.syncSavedSearch(savedSearch);
          allRecords.push(...records);
        }
      }

      // Sync notables
      const notables = await this.syncNotables();
      allRecords.push(...notables);

      const duration = Date.now() - startTime;
      this.updateMetrics(true, duration);

      this.logger.auditDataFetch(
        this.config.type,
        this.config.credentials.token, // Using token as tenant_id for demo
        allRecords.length
      );

      this.logger.info('Splunk sync completed', {
        records_count: allRecords.length,
        duration_ms: duration,
      });

      return allRecords;
    } catch (error: any) {
      const duration = Date.now() - startTime;
      this.updateMetrics(false, duration);
      
      this.logger.error('Splunk sync failed', { error: error.message });
      throw error;
    }
  }

  private async syncSavedSearch(savedSearchName: string): Promise<NormalizedRecord[]> {
    this.logger.debug('Syncing saved search', { saved_search: savedSearchName });

    try {
      // Dispatch saved search
      const jobResponse = await this.fetcher.fetch('/services/saved/searches/' + encodeURIComponent(savedSearchName) + '/dispatch', {
        method: 'POST',
      });

      const jobId = this.extractJobId(jobResponse);
      
      // Wait for job completion
      await this.waitForJobCompletion(jobId);

      // Get results
      const results = await this.fetcher.fetch(`/services/search/jobs/${jobId}/results`, {
        headers: {
          'Accept': 'application/json',
        },
      });

      const events = this.extractEvents(results);
      
      return this.processRecords(events, {
        tenant_id: this.config.credentials.token,
        source_id: `splunk_saved_search_${savedSearchName}`,
        source_type: 'splunk',
        connector_config: this.config,
      });
    } catch (error: any) {
      this.logger.error('Failed to sync saved search', {
        saved_search: savedSearchName,
        error: error.message,
      });
      return [];
    }
  }

  private async syncNotables(): Promise<NormalizedRecord[]> {
    this.logger.debug('Syncing Splunk notables');

    try {
      // Search for recent notables
      const searchQuery = 'search `notable` | head 1000';
      
      const jobResponse = await this.fetcher.fetch('/services/search/jobs', {
        method: 'POST',
        body: new URLSearchParams({
          search: searchQuery,
          exec_mode: 'blocking',
        }),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });

      const jobId = this.extractJobId(jobResponse);
      
      const results = await this.fetcher.fetch(`/services/search/jobs/${jobId}/results`, {
        headers: {
          'Accept': 'application/json',
        },
      });

      const notables = this.extractEvents(results);
      
      return this.processRecords(notables, {
        tenant_id: this.config.credentials.token,
        source_id: 'splunk_notables',
        source_type: 'splunk',
        connector_config: this.config,
      });
    } catch (error: any) {
      this.logger.error('Failed to sync notables', { error: error.message });
      return [];
    }
  }

  private extractJobId(response: any): string {
    if (response.sid) return response.sid;
    if (response.response && response.response.sid) return response.response.sid;
    throw new Error('Job ID not found in response');
  }

  private async waitForJobCompletion(jobId: string, maxWaitTime: number = 300000): Promise<void> {
    const startTime = Date.now();
    
    while (Date.now() - startTime < maxWaitTime) {
      const status = await this.fetcher.fetch(`/services/search/jobs/${jobId}`);
      
      if (status.entry && status.entry[0] && status.entry[0].content) {
        const jobStatus = status.entry[0].content.dispatchState;
        
        if (jobStatus === 'DONE') {
          return;
        } else if (jobStatus === 'FAILED') {
          throw new Error('Splunk search job failed');
        }
      }
      
      // Wait 2 seconds before checking again
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    
    throw new Error('Splunk search job timed out');
  }

  private extractEvents(results: any): SplunkEvent[] {
    if (!results.results) return [];
    
    return results.results.map((result: any) => ({
      _time: result._time,
      host: result.host,
      source: result.source,
      sourcetype: result.sourcetype,
      _raw: result._raw,
      index: result.index,
      ...result,
    }));
  }

  startPolling(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
    }

    const intervalMs = (this.config.settings.pollInterval || 15) * 60 * 1000;
    
    this.pollInterval = setInterval(async () => {
      try {
        await this.sync();
      } catch (error: any) {
        this.logger.error('Polling sync failed', { error: error.message });
      }
    }, intervalMs);

    this.logger.info('Started Splunk polling', { 
      interval_minutes: this.config.settings.pollInterval || 15 
    });
  }

  stopPolling(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = undefined;
      this.logger.info('Stopped Splunk polling');
    }
  }

  protected async cleanup(): Promise<void> {
    this.stopPolling();
    await super.cleanup();
  }
}

export default SplunkConnector;