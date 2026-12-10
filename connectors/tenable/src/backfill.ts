import {
  Backfill,
  BackfillOptions,
  BackfillResult,
  BackfillStatus,
  Fetcher,
  Normalizer,
  ConnectorLogger,
} from '@aegis/connectors-sdk';

export class TenableBackfill implements Backfill {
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

    this.logger.info('Starting Tenable backfill', { options });

    try {
      const result = await this.performBackfill(options);
      
      this.currentStatus.running = false;
      this.currentStatus.progress = 100;
      this.isRunning = false;

      this.logger.info('Tenable backfill completed', { result });
      return result;
    } catch (error: any) {
      this.currentStatus.running = false;
      this.isRunning = false;
      
      this.logger.error('Tenable backfill failed', { error: error.message });
      throw error;
    }
  }

  async resume(resumeToken: string): Promise<BackfillResult> {
    this.logger.info('Resuming Tenable backfill', { resumeToken });
    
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

    // Define data types to backfill
    const dataTypes = ['assets', 'vulnerabilities'];
    let currentTypeIndex = 0;

    while (currentTypeIndex < dataTypes.length && this.isRunning) {
      const dataType = dataTypes[currentTypeIndex];
      
      try {
        this.logger.debug('Processing backfill for data type', {
          dataType,
          start: startTime.toISOString(),
          end: endTime.toISOString(),
        });

        if (dataType === 'assets') {
          const assetResult = await this.backfillAssets(startTime, endTime);
          processed += assetResult.processed;
          errors += assetResult.errors;
        } else if (dataType === 'vulnerabilities') {
          const vulnResult = await this.backfillVulnerabilities(startTime, endTime);
          processed += vulnResult.processed;
          errors += vulnResult.errors;
        }

        // Update progress
        const typeProgress = ((currentTypeIndex + 1) / dataTypes.length) * 100;
        this.currentStatus.progress = Math.round(typeProgress);
        this.currentStatus.processed = processed;
        this.currentStatus.errors = errors;
        this.currentStatus.lastActivity = new Date();

        currentTypeIndex++;

        // Small delay between data types
        await new Promise(resolve => setTimeout(resolve, 2000));
      } catch (error: any) {
        errors++;
        this.currentStatus.errors = errors;
        this.logger.error('Data type processing failed during backfill', {
          error: error.message,
          dataType,
        });
        
        // Move to next data type on persistent errors
        currentTypeIndex++;
      }
    }

    const nextResumeToken = currentTypeIndex < dataTypes.length ? 
      this.createResumeToken(startTime, endTime, batchSize, currentTypeIndex) : 
      undefined;

    return {
      processed,
      errors,
      nextResumeToken,
      completed: currentTypeIndex >= dataTypes.length,
    };
  }

  private async backfillAssets(startTime: Date, endTime: Date): Promise<{ processed: number; errors: number }> {
    let processed = 0;
    let errors = 0;

    try {
      this.logger.debug('Backfilling Tenable assets');

      const response = await this.fetcher.fetch('/assets', {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
        },
      });

      if (!response.assets) {
        return { processed: 0, errors: 0 };
      }

      // Filter assets by date range
      const filteredAssets = response.assets.filter((asset: any) => {
        const lastSeen = new Date(asset.last_seen);
        return lastSeen >= startTime && lastSeen <= endTime;
      });

      for (const asset of filteredAssets) {
        try {
          const normalized = await this.normalizer.normalize(asset, {
            tenant_id: 'backfill_tenant',
            source_id: 'tenable_assets',
            source_type: 'tenable',
            connector_config: {},
          });

          processed += normalized.length;
        } catch (error: any) {
          errors++;
          this.logger.error('Failed to normalize asset during backfill', {
            error: error.message,
            asset_id: asset.id || asset.uuid,
          });
        }
      }
    } catch (error: any) {
      errors++;
      this.logger.error('Failed to backfill assets', { error: error.message });
    }

    return { processed, errors };
  }

  private async backfillVulnerabilities(startTime: Date, endTime: Date): Promise<{ processed: number; errors: number }> {
    let processed = 0;
    let errors = 0;

    try {
      this.logger.debug('Backfilling Tenable vulnerabilities');

      // Create export job for vulnerabilities
      const exportResponse = await this.fetcher.fetch('/vulns/export', {
        method: 'POST',
        body: JSON.stringify({
          num_assets: 1000,
          filters: {
            last_found: Math.floor(startTime.getTime() / 1000),
          },
        }),
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (!exportResponse.export_uuid) {
        throw new Error('Failed to create vulnerability export job');
      }

      // Wait for export to complete
      const exportUuid = exportResponse.export_uuid;
      await this.waitForExportCompletion(exportUuid);

      // Download export chunks
      const statusResponse = await this.fetcher.fetch(`/vulns/export/${exportUuid}/status`);
      
      if (statusResponse.chunks_available) {
        for (let i = 0; i < statusResponse.chunks_available.length; i++) {
          try {
            const chunkResponse = await this.fetcher.fetch(`/vulns/export/${exportUuid}/chunks/${i}`);
            
            if (chunkResponse && Array.isArray(chunkResponse)) {
              for (const vuln of chunkResponse) {
                try {
                  const normalized = await this.normalizer.normalize(vuln, {
                    tenant_id: 'backfill_tenant',
                    source_id: 'tenable_vulnerabilities',
                    source_type: 'tenable',
                    connector_config: {},
                  });

                  processed += normalized.length;
                } catch (error: any) {
                  errors++;
                  this.logger.error('Failed to normalize vulnerability during backfill', {
                    error: error.message,
                    plugin_id: vuln.plugin_id,
                  });
                }
              }
            }
          } catch (error: any) {
            errors++;
            this.logger.error('Failed to download export chunk', {
              error: error.message,
              chunk_index: i,
            });
          }
        }
      }
    } catch (error: any) {
      errors++;
      this.logger.error('Failed to backfill vulnerabilities', { error: error.message });
    }

    return { processed, errors };
  }

  private async waitForExportCompletion(exportUuid: string, maxWaitTime: number = 600000): Promise<void> {
    const startTime = Date.now();
    
    while (Date.now() - startTime < maxWaitTime) {
      const statusResponse = await this.fetcher.fetch(`/vulns/export/${exportUuid}/status`);
      
      if (statusResponse.status === 'FINISHED') {
        return;
      } else if (statusResponse.status === 'ERROR') {
        throw new Error('Tenable export job failed');
      }
      
      // Wait 10 seconds before checking again
      await new Promise(resolve => setTimeout(resolve, 10000));
    }
    
    throw new Error('Tenable export job timed out');
  }

  private createResumeToken(
    startTime: Date, 
    endTime: Date, 
    batchSize: number, 
    typeIndex: number
  ): string {
    const resumeData = {
      lastTimestamp: startTime.toISOString(),
      endTime: endTime.toISOString(),
      batchSize,
      typeIndex,
    };
    
    return Buffer.from(JSON.stringify(resumeData)).toString('base64');
  }
}