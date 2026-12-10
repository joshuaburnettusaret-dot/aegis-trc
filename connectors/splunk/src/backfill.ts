import {
  Backfill,
  BackfillOptions,
  BackfillResult,
  BackfillStatus,
  Fetcher,
  Normalizer,
  NormalizedRecord,
  ConnectorLogger,
} from '@aegis/connectors-sdk';

export class SplunkBackfill implements Backfill {
  private fetcher: Fetcher;
  private normalizer: Normalizer;
  private logger: ConnectorLogger;
  private isRunning = false;
  private currentStatus: BackfillStatus;

  constructor(fetcher: Fetcher, normalizer: Normalizer, logger?: ConnectorLogger) {
    this.fetcher = fetcher;
    this.normalizer = normalizer;
    this.logger = logger || new ConnectorLogger();
    
    this.currentStatus = {
      running: false,
      progress: 0,
      startTime: new Date(),
      lastActivity: new Date(),
      processed: 0,
      errors: 0,
    };
  }

  async start(options: BackfillOptions = {}): Promise<BackfillResult> {
    if (this.isRunning) {
      throw new Error('Backfill is already running');
    }

    this.isRunning = true;
    this.currentStatus = {
      running: true,
      progress: 0,
      startTime: new Date(),
      lastActivity: new Date(),
      processed: 0,
      errors: 0,
    };

    this.logger.info('Starting Splunk backfill', { options });

    try {
      const result = await this.performBackfill(options);
      
      this.currentStatus.running = false;
      this.currentStatus.progress = 100;
      this.isRunning = false;

      this.logger.info('Splunk backfill completed', { result });
      return result;
    } catch (error: any) {
      this.currentStatus.running = false;
      this.isRunning = false;
      
      this.logger.error('Splunk backfill failed', { error: error.message });
      throw error;
    }
  }

  async resume(resumeToken: string): Promise<BackfillResult> {
    this.logger.info('Resuming Splunk backfill', { resumeToken });
    
    try {
      // Parse resume token to get the last processed timestamp
      const resumeData = JSON.parse(Buffer.from(resumeToken, 'base64').toString());
      
      const options: BackfillOptions = {
        startTime: new Date(resumeData.lastTimestamp),
        endTime: resumeData.endTime ? new Date(resumeData.endTime) : undefined,
        batchSize: resumeData.batchSize,
      };

      return this.start(options);
    } catch (error: any) {
      this.logger.error('Failed to resume backfill', { error: error.message });
      throw error;
    }
  }

  async status(): Promise<BackfillStatus> {
    return { ...this.currentStatus };
  }

  private async performBackfill(options: BackfillOptions): Promise<BackfillResult> {
    const batchSize = options.batchSize || 1000;
    const startTime = options.startTime || new Date(Date.now() - 24 * 60 * 60 * 1000); // Default: 24 hours ago
    const endTime = options.endTime || new Date();
    
    let processed = 0;
    let errors = 0;
    let currentTime = startTime;
    const timeIncrement = 60 * 60 * 1000; // 1 hour increments

    while (currentTime < endTime && this.isRunning) {
      try {
        const batchEndTime = new Date(Math.min(currentTime.getTime() + timeIncrement, endTime.getTime()));
        
        this.logger.debug('Processing backfill batch', {
          start: currentTime.toISOString(),
          end: batchEndTime.toISOString(),
        });

        const events = await this.fetchEventsBatch(currentTime, batchEndTime, batchSize);
        
        for (const event of events) {
          try {
            const normalized = await this.normalizer.normalize(event, {
              tenant_id: 'backfill_tenant',
              source_id: 'splunk_backfill',
              source_type: 'splunk',
              connector_config: {},
            });

            processed += normalized.length;
            this.currentStatus.processed = processed;
          } catch (error: any) {
            errors++;
            this.currentStatus.errors = errors;
            this.logger.error('Failed to normalize event during backfill', {
              error: error.message,
              event_time: event._time,
            });
          }
        }

        // Update progress
        const totalDuration = endTime.getTime() - startTime.getTime();
        const completedDuration = batchEndTime.getTime() - startTime.getTime();
        this.currentStatus.progress = Math.round((completedDuration / totalDuration) * 100);
        this.currentStatus.lastActivity = new Date();

        currentTime = batchEndTime;

        // Small delay to prevent overwhelming the API
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (error: any) {
        errors++;
        this.currentStatus.errors = errors;
        this.logger.error('Batch processing failed during backfill', {
          error: error.message,
          currentTime: currentTime.toISOString(),
        });
        
        // Move to next batch even if this one failed
        currentTime = new Date(currentTime.getTime() + timeIncrement);
      }
    }

    const nextResumeToken = currentTime < endTime ? this.createResumeToken(currentTime, endTime, batchSize) : undefined;

    return {
      processed,
      errors,
      nextResumeToken,
      completed: currentTime >= endTime,
    };
  }

  private async fetchEventsBatch(startTime: Date, endTime: Date, limit: number): Promise<any[]> {
    const searchQuery = `search * earliest="${this.formatSplunkTime(startTime)}" latest="${this.formatSplunkTime(endTime)}" | head ${limit}`;
    
    try {
      // Create search job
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
      
      // Get results
      const results = await this.fetcher.fetch(`/services/search/jobs/${jobId}/results`, {
        headers: {
          'Accept': 'application/json',
        },
      });

      return results.results || [];
    } catch (error: any) {
      this.logger.error('Failed to fetch events batch', {
        error: error.message,
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
      });
      return [];
    }
  }

  private extractJobId(response: any): string {
    if (response.sid) return response.sid;
    if (response.response && response.response.sid) return response.response.sid;
    throw new Error('Job ID not found in response');
  }

  private formatSplunkTime(date: Date): string {
    return Math.floor(date.getTime() / 1000).toString();
  }

  private createResumeToken(lastTimestamp: Date, endTime: Date, batchSize: number): string {
    const resumeData = {
      lastTimestamp: lastTimestamp.toISOString(),
      endTime: endTime.toISOString(),
      batchSize,
    };
    
    return Buffer.from(JSON.stringify(resumeData)).toString('base64');
  }
}