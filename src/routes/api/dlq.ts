import { Router, Request, Response } from 'express';
import { DLQService } from '../../services/dlq/DLQService';
import { DatabaseService } from '../../services/database/DatabaseService';

const router = Router();
const dlqService = new DLQService(DatabaseService.getInstance());

// Get DLQ statistics
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    
    if (!tenantId) {
      return res.status(400).json({ error: 'Tenant ID required' });
    }

    const stats = await dlqService.getDLQStats(tenantId);
    res.json(stats);
  } catch (error: any) {
    console.error('Failed to get DLQ stats:', error);
    res.status(500).json({ error: 'Failed to get DLQ stats' });
  }
});

// Get DLQ items with filtering and pagination
router.get('/items', async (req: Request, res: Response) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    
    if (!tenantId) {
      return res.status(400).json({ error: 'Tenant ID required' });
    }

    const {
      status,
      connectorType,
      limit = '50',
      offset = '0',
      sortBy = 'created_at',
      sortOrder = 'DESC'
    } = req.query;

    const options = {
      status: status as string,
      connectorType: connectorType as string,
      limit: parseInt(limit as string),
      offset: parseInt(offset as string),
      sortBy: sortBy as 'created_at' | 'last_attempt_at' | 'retry_count',
      sortOrder: sortOrder as 'ASC' | 'DESC'
    };

    const result = await dlqService.getDLQItems(tenantId, options);
    res.json(result);
  } catch (error: any) {
    console.error('Failed to get DLQ items:', error);
    res.status(500).json({ error: 'Failed to get DLQ items' });
  }
});

// Get items ready for retry
router.get('/ready-for-retry', async (req: Request, res: Response) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    
    if (!tenantId) {
      return res.status(400).json({ error: 'Tenant ID required' });
    }

    const { limit = '100' } = req.query;
    const items = await dlqService.getItemsReadyForRetry(tenantId, parseInt(limit as string));
    res.json(items);
  } catch (error: any) {
    console.error('Failed to get items ready for retry:', error);
    res.status(500).json({ error: 'Failed to get items ready for retry' });
  }
});

// Manually replay DLQ items
router.post('/replay', async (req: Request, res: Response) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    
    if (!tenantId) {
      return res.status(400).json({ error: 'Tenant ID required' });
    }

    const { itemIds } = req.body;
    
    if (!Array.isArray(itemIds) || itemIds.length === 0) {
      return res.status(400).json({ error: 'Item IDs array required' });
    }

    const result = await dlqService.replayItems(tenantId, itemIds);
    res.json(result);
  } catch (error: any) {
    console.error('Failed to replay DLQ items:', error);
    res.status(500).json({ error: 'Failed to replay DLQ items' });
  }
});

// Purge DLQ items
router.post('/purge', async (req: Request, res: Response) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    
    if (!tenantId) {
      return res.status(400).json({ error: 'Tenant ID required' });
    }

    const { itemIds } = req.body;
    
    if (!Array.isArray(itemIds) || itemIds.length === 0) {
      return res.status(400).json({ error: 'Item IDs array required' });
    }

    const count = await dlqService.purgeItems(tenantId, itemIds);
    res.json({ count });
  } catch (error: any) {
    console.error('Failed to purge DLQ items:', error);
    res.status(500).json({ error: 'Failed to purge DLQ items' });
  }
});

// Add item to DLQ (for connector error handling)
router.post('/add', async (req: Request, res: Response) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    
    if (!tenantId) {
      return res.status(400).json({ error: 'Tenant ID required' });
    }

    const {
      connectorType,
      eventData,
      errorMessage,
      connectorId,
      originalEventId,
      errorCode,
      stackTrace,
      maxRetries
    } = req.body;

    if (!connectorType || !eventData || !errorMessage) {
      return res.status(400).json({ 
        error: 'connectorType, eventData, and errorMessage are required' 
      });
    }

    const dlqId = await dlqService.addToDLQ(
      tenantId,
      connectorType,
      eventData,
      errorMessage,
      {
        connectorId,
        originalEventId,
        errorCode,
        stackTrace,
        maxRetries
      }
    );

    res.json({ dlqId });
  } catch (error: any) {
    console.error('Failed to add item to DLQ:', error);
    res.status(500).json({ error: 'Failed to add item to DLQ' });
  }
});

// Clean up old purged items
router.delete('/cleanup', async (req: Request, res: Response) => {
  try {
    const tenantId = req.headers['x-tenant-id'] as string;
    
    if (!tenantId) {
      return res.status(400).json({ error: 'Tenant ID required' });
    }

    const { olderThanDays = '30' } = req.query;
    const count = await dlqService.deletePurgedItems(tenantId, parseInt(olderThanDays as string));
    res.json({ deletedCount: count });
  } catch (error: any) {
    console.error('Failed to cleanup DLQ items:', error);
    res.status(500).json({ error: 'Failed to cleanup DLQ items' });
  }
});

export default router;