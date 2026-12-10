import { DLQService, DLQItem } from './DLQService';
import { DatabaseService } from '../database/DatabaseService';

export class DLQRetryProcessor {
  private dlqService: DLQService;
  private isRunning: boolean = false;
  private intervalId: NodeJS.Timeout | null = null;
  private processingInterval: number;

  constructor(
    dlqService: DLQService,
    processingIntervalMs: number = 60000 // Default: 1 minute
  ) {
    this.dlqService = dlqService;
    this.processingInterval = processingIntervalMs;
  }

  /**
   * Start the automatic retry processor
   */
  start(): void {
    if (this.isRunning) {
      console.warn('DLQ Retry Processor is already running');
      return;
    }

    console.log('Starting DLQ Retry Processor...');
    this.isRunning = true;
    
    // Process immediately on start
    this.processRetries();
    
    // Set up recurring processing
    this.intervalId = setInterval(() => {
      this.processRetries();
    }, this.processingInterval);
  }

  /**
   * Stop the automatic retry processor
   */
  stop(): void {
    if (!this.isRunning) {
      console.warn('DLQ Retry Processor is not running');
      return;
    }

    console.log('Stopping DLQ Retry Processor...');
    this.isRunning = false;
    
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  /**
   * Process items ready for retry across all tenants
   */
  private async processRetries(): Promise<void> {
    try {
      console.log('Processing DLQ retries...');
      
      // Get all tenants with pending DLQ items
      const tenants = await this.getTenantsWithPendingItems();
      
      for (const tenantId of tenants) {
        await this.processTenantRetries(tenantId);
      }
      
      console.log(`Processed DLQ retries for ${tenants.length} tenants`);
    } catch (error) {
      console.error('Error processing DLQ retries:', error);
    }
  }

  /**
   * Process retries for a specific tenant
   */
  private async processTenantRetries(tenantId: string): Promise<void> {
    try {
      // Get items ready for retry (with exponential backoff)
      const itemsToRetry = await this.dlqService.getItemsReadyForRetry(tenantId, 100);
      
      if (itemsToRetry.length === 0) {
        return;
      }

      console.log(`Processing ${itemsToRetry.length} DLQ items for tenant ${tenantId}`);
      
      // Process items in batches to avoid overwhelming the system
      const batchSize = 10;
      for (let i = 0; i < itemsToRetry.length; i += batchSize) {
        const batch = itemsToRetry.slice(i, i + batchSize);
        await this.processBatch(tenantId, batch);
        
        // Small delay between batches to prevent overwhelming downstream systems
        if (i + batchSize < itemsToRetry.length) {
          await this.delay(1000); // 1 second delay
        }
      }
    } catch (error) {
      console.error(`Error processing retries for tenant ${tenantId}:`, error);
    }
  }

  /**
   * Process a batch of DLQ items
   */
  private async processBatch(tenantId: string, items: DLQItem[]): Promise<void> {
    const itemIds = items.map(item => item.id);
    
    try {
      const result = await this.dlqService.replayItems(tenantId, itemIds);
      
      console.log(`Batch processed for tenant ${tenantId}: ${result.success.length} succeeded, ${result.failed.length} failed`);
    } catch (error) {
      console.error(`Error processing batch for tenant ${tenantId}:`, error);
    }
  }

  /**
   * Get all tenants that have pending DLQ items
   */
  private async getTenantsWithPendingItems(): Promise<string[]> {
    const db = DatabaseService.getInstance();
    
    const query = `
      SELECT DISTINCT tenant_id
      FROM connector_dlq
      WHERE status = 'pending'
        AND retry_count < max_retries
        AND (next_retry_at IS NULL OR next_retry_at <= NOW())
    `;
    
    const result = await db.query(query);
    return result.rows.map((row: any) => row.tenant_id);
  }

  /**
   * Utility method to add delay
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get processor status
   */
  getStatus(): { isRunning: boolean; processingInterval: number } {
    return {
      isRunning: this.isRunning,
      processingInterval: this.processingInterval
    };
  }
}

// Singleton instance for the application
let retryProcessor: DLQRetryProcessor | null = null;

export function initializeDLQRetryProcessor(
  processingIntervalMs: number = 60000
): DLQRetryProcessor {
  if (retryProcessor) {
    return retryProcessor;
  }

  const dlqService = new DLQService(DatabaseService.getInstance());
  retryProcessor = new DLQRetryProcessor(dlqService, processingIntervalMs);
  
  return retryProcessor;
}

export function getDLQRetryProcessor(): DLQRetryProcessor | null {
  return retryProcessor;
}