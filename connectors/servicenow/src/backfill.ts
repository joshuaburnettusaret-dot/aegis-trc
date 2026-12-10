import {
  Backfill,
  BackfillOptions,
  BackfillResult,
  BackfillStatus,
  Fetcher,
  Normalizer,
  ConnectorLogger,
} from '@aegis/connectors-sdk';

export class ServiceNowBackfill implements Backfill {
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

    this.logger.info('Starting ServiceNow backfill', { options });

    try {
      const result = await this.performBackfill(options);
      
      this.currentStatus.running = false;
      this.currentStatus.progress = 100;
      this.isRunning = false;

      this.logger.info('ServiceNow backfill completed', { result });
      return result;
    } catch (error: any) {
      this.currentStatus.running = false;
      this.isRunning = false;
      
      this.logger.error('ServiceNow backfill failed', { error: error.message });
      throw error;
    }
  }

  async resume(resumeToken: string): Promise<BackfillResult> {
    this.logger.info('Resuming ServiceNow backfill', { resumeToken });
    
    try {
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
    const startTime = options.startTime || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000); // Default: 30 days ago
    const endTime = options.endTime || new Date();
    
    let processed = 0;
    let errors = 0;
    let offset = 0;

    // Define tables to backfill
    const tables = ['incident', 'cmdb_ci', 'change_request'];
    let currentTableIndex = 0;

    while (currentTableIndex < tables.length && this.isRunning) {
      const table = tables[currentTableIndex];
      
      try {
        this.logger.debug('Processing backfill for table', {
          table,
          start: startTime.toISOString(),
          end: endTime.toISOString(),
          offset,
        });

        const records = await this.fetchRecordsBatch(table, startTime, endTime, offset, batchSize);
        
        if (records.length === 0) {
          // Move to next table
          currentTableIndex++;
          offset = 0;
          continue;
        }

        for (const record of records) {
          try {
            const normalized = await this.normalizer.normalize(record, {
              tenant_id: 'backfill_tenant',
              source_id: `servicenow_${table}`,
              source_type: 'servicenow',
              connector_config: {},
            });

            processed += normalized.length;
            this.currentStatus.processed = processed;
          } catch (error: any) {
            errors++;
            this.currentStatus.errors = errors;
            this.logger.error('Failed to normalize record during backfill', {
              error: error.message,
              table,
              sys_id: record.sys_id,
            });
          }
        }

        // Update progress
        const tableProgress = (currentTableIndex / tables.length) * 100;
        this.currentStatus.progress = Math.round(tableProgress);
        this.currentStatus.lastActivity = new Date();

        offset += batchSize;

        // Small delay to prevent overwhelming the API
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (error: any) {
        errors++;
        this.currentStatus.errors = errors;
        this.logger.error('Batch processing failed during backfill', {
          error: error.message,
          table,
          offset,
        });
        
        // Move to next table on persistent errors
        currentTableIndex++;
        offset = 0;
      }
    }

    const nextResumeToken = currentTableIndex < tables.length ? 
      this.createResumeToken(startTime, endTime, batchSize, currentTableIndex, offset) : 
      undefined;

    return {
      processed,
      errors,
      nextResumeToken,
      completed: currentTableIndex >= tables.length,
    };
  }

  private async fetchRecordsBatch(
    table: string, 
    startTime: Date, 
    endTime: Date, 
    offset: number, 
    limit: number
  ): Promise<any[]> {
    try {
      const startTimeStr = startTime.toISOString().replace('T', ' ').replace('Z', '');
      const endTimeStr = endTime.toISOString().replace('T', ' ').replace('Z', '');
      
      const query = `sys_updated_on>=${startTimeStr}^sys_updated_on<=${endTimeStr}`;
      
      const response = await this.fetcher.fetch(`/table/${table}`, {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      return response.result || [];
    } catch (error: any) {
      this.logger.error('Failed to fetch records batch', {
        error: error.message,
        table,
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        offset,
      });
      return [];
    }
  }

  private createResumeToken(
    startTime: Date, 
    endTime: Date, 
    batchSize: number, 
    tableIndex: number, 
    offset: number
  ): string {
    const resumeData = {
      lastTimestamp: startTime.toISOString(),
      endTime: endTime.toISOString(),
      batchSize,
      tableIndex,
      offset,
    };
    
    return Buffer.from(JSON.stringify(resumeData)).toString('base64');
  }
}