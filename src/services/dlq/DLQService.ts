import { DatabaseService } from '../database/DatabaseService';

export interface DLQItem {
  id: string;
  tenantId: string;
  connectorType: string;
  connectorId?: string;
  originalEventId?: string;
  eventData: any;
  errorMessage: string;
  errorCode?: string;
  stackTrace?: string;
  retryCount: number;
  maxRetries: number;
  lastAttemptAt: Date;
  nextRetryAt?: Date;
  status: 'pending' | 'retrying' | 'failed' | 'purged' | 'replayed';
  createdAt: Date;
  updatedAt: Date;
  metadata?: any;
}

export interface DLQStats {
  totalItems: number;
  pendingItems: number;
  failedItems: number;
  replayedItems: number;
  purgedItems: number;
  byConnectorType: Record<string, number>;
}

export class DLQService {
  private db: DatabaseService;

  constructor(db: DatabaseService) {
    this.db = db;
  }

  /**
   * Add an item to the DLQ
   */
  async addToDLQ(
    tenantId: string,
    connectorType: string,
    eventData: any,
    errorMessage: string,
    options: {
      connectorId?: string;
      originalEventId?: string;
      errorCode?: string;
      stackTrace?: string;
      maxRetries?: number;
    } = {}
  ): Promise<string> {
    const query = `
      SELECT add_to_dlq($1, $2, $3, $4, $5, $6, $7, $8, $9) as dlq_id
    `;
    
    const result = await this.db.query(query, [
      tenantId,
      connectorType,
      options.connectorId || null,
      options.originalEventId || null,
      JSON.stringify(eventData),
      errorMessage,
      options.errorCode || null,
      options.stackTrace || null,
      options.maxRetries || 3
    ]);

    return result.rows[0].dlq_id;
  }

  /**
   * Get DLQ items with filtering and pagination
   */
  async getDLQItems(
    tenantId: string,
    options: {
      status?: string;
      connectorType?: string;
      limit?: number;
      offset?: number;
      sortBy?: 'created_at' | 'last_attempt_at' | 'retry_count';
      sortOrder?: 'ASC' | 'DESC';
    } = {}
  ): Promise<{ items: DLQItem[]; total: number }> {
    let whereClause = 'WHERE tenant_id = $1';
    const params: any[] = [tenantId];
    let paramIndex = 2;

    if (options.status) {
      whereClause += ` AND status = $${paramIndex}`;
      params.push(options.status);
      paramIndex++;
    }

    if (options.connectorType) {
      whereClause += ` AND connector_type = $${paramIndex}`;
      params.push(options.connectorType);
      paramIndex++;
    }

    const sortBy = options.sortBy || 'created_at';
    const sortOrder = options.sortOrder || 'DESC';
    const limit = options.limit || 50;
    const offset = options.offset || 0;

    // Get total count
    const countQuery = `
      SELECT COUNT(*) as total
      FROM connector_dlq
      ${whereClause}
    `;
    const countResult = await this.db.query(countQuery, params);
    const total = parseInt(countResult.rows[0].total);

    // Get items
    const itemsQuery = `
      SELECT 
        id,
        tenant_id as "tenantId",
        connector_type as "connectorType",
        connector_id as "connectorId",
        original_event_id as "originalEventId",
        event_data as "eventData",
        error_message as "errorMessage",
        error_code as "errorCode",
        stack_trace as "stackTrace",
        retry_count as "retryCount",
        max_retries as "maxRetries",
        last_attempt_at as "lastAttemptAt",
        next_retry_at as "nextRetryAt",
        status,
        created_at as "createdAt",
        updated_at as "updatedAt",
        metadata
      FROM connector_dlq
      ${whereClause}
      ORDER BY ${sortBy} ${sortOrder}
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;

    params.push(limit, offset);
    const itemsResult = await this.db.query(itemsQuery, params);

    const items = itemsResult.rows.map((row: any) => ({
      ...row,
      eventData: typeof row.eventData === 'string' ? JSON.parse(row.eventData) : row.eventData,
      metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata
    }));

    return { items, total };
  }

  /**
   * Get DLQ statistics
   */
  async getDLQStats(tenantId: string): Promise<DLQStats> {
    const query = `
      SELECT 
        COUNT(*) as total_items,
        COUNT(*) FILTER (WHERE status = 'pending') as pending_items,
        COUNT(*) FILTER (WHERE status = 'failed') as failed_items,
        COUNT(*) FILTER (WHERE status = 'replayed') as replayed_items,
        COUNT(*) FILTER (WHERE status = 'purged') as purged_items,
        connector_type,
        COUNT(*) as connector_count
      FROM connector_dlq
      WHERE tenant_id = $1
      GROUP BY ROLLUP(connector_type)
    `;

    const result = await this.db.query(query, [tenantId]);
    
    const stats: DLQStats = {
      totalItems: 0,
      pendingItems: 0,
      failedItems: 0,
      replayedItems: 0,
      purgedItems: 0,
      byConnectorType: {}
    };

    result.rows.forEach((row: any) => {
      if (row.connector_type === null) {
        // This is the rollup row with totals
        stats.totalItems = parseInt(row.total_items);
        stats.pendingItems = parseInt(row.pending_items);
        stats.failedItems = parseInt(row.failed_items);
        stats.replayedItems = parseInt(row.replayed_items);
        stats.purgedItems = parseInt(row.purged_items);
      } else {
        // This is a connector-specific row
        stats.byConnectorType[row.connector_type] = parseInt(row.connector_count);
      }
    });

    return stats;
  }

  /**
   * Get items ready for retry (exponential backoff logic)
   */
  async getItemsReadyForRetry(tenantId: string, limit: number = 100): Promise<DLQItem[]> {
    const query = `
      SELECT 
        id,
        tenant_id as "tenantId",
        connector_type as "connectorType",
        connector_id as "connectorId",
        original_event_id as "originalEventId",
        event_data as "eventData",
        error_message as "errorMessage",
        error_code as "errorCode",
        stack_trace as "stackTrace",
        retry_count as "retryCount",
        max_retries as "maxRetries",
        last_attempt_at as "lastAttemptAt",
        next_retry_at as "nextRetryAt",
        status,
        created_at as "createdAt",
        updated_at as "updatedAt",
        metadata
      FROM connector_dlq
      WHERE tenant_id = $1
        AND status = 'pending'
        AND retry_count < max_retries
        AND (next_retry_at IS NULL OR next_retry_at <= NOW())
      ORDER BY created_at ASC
      LIMIT $2
    `;

    const result = await this.db.query(query, [tenantId, limit]);
    
    return result.rows.map((row: any) => ({
      ...row,
      eventData: typeof row.eventData === 'string' ? JSON.parse(row.eventData) : row.eventData,
      metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata
    }));
  }

  /**
   * Manually replay specific DLQ items
   */
  async replayItems(tenantId: string, itemIds: string[]): Promise<{ success: string[]; failed: string[] }> {
    const success: string[] = [];
    const failed: string[] = [];

    for (const itemId of itemIds) {
      try {
        // Get the item
        const item = await this.getDLQItem(tenantId, itemId);
        if (!item) {
          failed.push(itemId);
          continue;
        }

        // Mark as retrying
        await this.updateItemStatus(itemId, 'retrying');

        // Attempt to replay the event
        const replayResult = await this.replayEvent(item);
        
        if (replayResult.success) {
          await this.updateItemStatus(itemId, 'replayed');
          success.push(itemId);
        } else {
          // Increment retry count
          const canRetry = await this.incrementRetryCount(itemId);
          if (!canRetry) {
            await this.updateItemStatus(itemId, 'failed');
          }
          failed.push(itemId);
        }
      } catch (error) {
        console.error(`Failed to replay DLQ item ${itemId}:`, error);
        failed.push(itemId);
      }
    }

    return { success, failed };
  }

  /**
   * Purge DLQ items (soft delete)
   */
  async purgeItems(tenantId: string, itemIds: string[]): Promise<number> {
    const query = `
      UPDATE connector_dlq
      SET status = 'purged', updated_at = NOW()
      WHERE tenant_id = $1 AND id = ANY($2::uuid[])
    `;

    const result = await this.db.query(query, [tenantId, itemIds]);
    return result.rowCount || 0;
  }

  /**
   * Permanently delete purged items older than specified days
   */
  async deletePurgedItems(tenantId: string, olderThanDays: number = 30): Promise<number> {
    const query = `
      DELETE FROM connector_dlq
      WHERE tenant_id = $1 
        AND status = 'purged'
        AND updated_at < NOW() - INTERVAL '${olderThanDays} days'
    `;

    const result = await this.db.query(query, [tenantId]);
    return result.rowCount || 0;
  }

  /**
   * Get a specific DLQ item
   */
  private async getDLQItem(tenantId: string, itemId: string): Promise<DLQItem | null> {
    const query = `
      SELECT 
        id,
        tenant_id as "tenantId",
        connector_type as "connectorType",
        connector_id as "connectorId",
        original_event_id as "originalEventId",
        event_data as "eventData",
        error_message as "errorMessage",
        error_code as "errorCode",
        stack_trace as "stackTrace",
        retry_count as "retryCount",
        max_retries as "maxRetries",
        last_attempt_at as "lastAttemptAt",
        next_retry_at as "nextRetryAt",
        status,
        created_at as "createdAt",
        updated_at as "updatedAt",
        metadata
      FROM connector_dlq
      WHERE tenant_id = $1 AND id = $2
    `;

    const result = await this.db.query(query, [tenantId, itemId]);
    
    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];
    return {
      ...row,
      eventData: typeof row.eventData === 'string' ? JSON.parse(row.eventData) : row.eventData,
      metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata
    };
  }

  /**
   * Update item status
   */
  private async updateItemStatus(itemId: string, status: string): Promise<void> {
    const query = `
      UPDATE connector_dlq
      SET status = $1, updated_at = NOW()
      WHERE id = $2
    `;

    await this.db.query(query, [status, itemId]);
  }

  /**
   * Increment retry count using database function
   */
  private async incrementRetryCount(itemId: string): Promise<boolean> {
    const query = `SELECT increment_retry_count($1) as can_retry`;
    const result = await this.db.query(query, [itemId]);
    return result.rows[0].can_retry;
  }

  /**
   * Replay an event (this would integrate with your connector processing logic)
   */
  private async replayEvent(item: DLQItem): Promise<{ success: boolean; error?: string }> {
    try {
      // This is where you'd integrate with your actual connector processing logic
      // For now, we'll simulate the replay process
      
      // TODO: Implement actual connector event processing
      // Example:
      // const connector = ConnectorFactory.create(item.connectorType);
      // await connector.processEvent(item.eventData);
      
      console.log(`Replaying event for connector ${item.connectorType}:`, item.eventData);
      
      // Simulate success for now
      return { success: true };
    } catch (error: any) {
      return { 
        success: false, 
        error: error.message || 'Unknown error during replay' 
      };
    }
  }
}