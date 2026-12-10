import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { RetentionService } from './index';
import { RetentionScheduler } from './scheduler';
import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';
import Joi from 'joi';

const app = express();
const logger = pino({ level: 'info' });
const retentionService = new RetentionService();
const retentionScheduler = new RetentionScheduler(retentionService);

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Request logging middleware
app.use((req, res, next) => {
  const requestId = uuidv4();
  req.requestId = requestId;
  
  logger.info({
    request_id: requestId,
    method: req.method,
    url: req.url,
    ip: req.ip,
    user_agent: req.get('User-Agent'),
  }, 'Incoming request');
  
  next();
});

// Validation schemas
const createPolicySchema = Joi.object({
  tenant_id: Joi.string().uuid().required(),
  dataset: Joi.string().valid('raw_events', 'normalized_events', 'audit_events', 'evidence').required(),
  retention_days: Joi.number().integer().min(1).max(3650).required(),
  action: Joi.string().valid('delete', 'anonymize').required(),
  anonymization_fields: Joi.array().items(Joi.string()).when('action', {
    is: 'anonymize',
    then: Joi.required(),
    otherwise: Joi.optional()
  }),
  enabled: Joi.boolean().optional(),
});

const updatePolicySchema = Joi.object({
  retention_days: Joi.number().integer().min(1).max(3650).optional(),
  action: Joi.string().valid('delete', 'anonymize').optional(),
  anonymization_fields: Joi.array().items(Joi.string()).optional(),
  enabled: Joi.boolean().optional(),
}).min(1);

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    service: 'retention-service',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// Create retention policy
app.post('/api/retention/policies', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    const { error, value } = createPolicySchema.validate(req.body);
    if (error) {
      return res.status(400).json({ 
        error: error.details[0].message,
        request_id: requestId 
      });
    }

    const createdBy = req.headers['x-user-id'] as string || 'system';

    logger.info({ 
      request_id: requestId,
      tenant_id: value.tenant_id,
      dataset: value.dataset,
      action: value.action,
      created_by: createdBy 
    }, 'Creating retention policy');

    const policy = await retentionService.createRetentionPolicy(value, createdBy);

    res.status(201).json({
      success: true,
      policy: {
        id: policy.id,
        tenant_id: policy.tenant_id,
        dataset: policy.dataset,
        retention_days: policy.retention_days,
        action: policy.action,
        anonymization_fields: policy.anonymization_fields,
        enabled: policy.enabled,
        created_at: policy.created_at,
        created_by: policy.created_by,
      },
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Failed to create retention policy');
    
    res.status(500).json({ 
      error: 'Failed to create retention policy',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Get retention policies for tenant
app.get('/api/retention/policies/:tenantId', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId 
    }, 'Getting retention policies');

    const policies = await retentionService.getRetentionPolicies(tenantId);

    res.json({
      success: true,
      policies,
      count: policies.length,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      error: error.message 
    }, 'Failed to get retention policies');
    
    res.status(500).json({ 
      error: 'Failed to get retention policies',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Update retention policy
app.put('/api/retention/policies/:policyId', async (req, res) => {
  const requestId = req.requestId;
  const { policyId } = req.params;
  
  try {
    const { error, value } = updatePolicySchema.validate(req.body);
    if (error) {
      return res.status(400).json({ 
        error: error.details[0].message,
        request_id: requestId 
      });
    }

    const updatedBy = req.headers['x-user-id'] as string || 'system';

    logger.info({ 
      request_id: requestId,
      policy_id: policyId,
      updates: value,
      updated_by: updatedBy 
    }, 'Updating retention policy');

    const policy = await retentionService.updateRetentionPolicy(policyId, value, updatedBy);

    res.json({
      success: true,
      policy: {
        id: policy.id,
        tenant_id: policy.tenant_id,
        dataset: policy.dataset,
        retention_days: policy.retention_days,
        action: policy.action,
        anonymization_fields: policy.anonymization_fields,
        enabled: policy.enabled,
        updated_at: policy.updated_at,
      },
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      policy_id: policyId,
      error: error.message 
    }, 'Failed to update retention policy');
    
    const statusCode = error.message.includes('not found') ? 404 : 500;
    res.status(statusCode).json({ 
      error: 'Failed to update retention policy',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Delete retention policy
app.delete('/api/retention/policies/:policyId', async (req, res) => {
  const requestId = req.requestId;
  const { policyId } = req.params;
  
  try {
    const deletedBy = req.headers['x-user-id'] as string || 'system';

    logger.info({ 
      request_id: requestId,
      policy_id: policyId,
      deleted_by: deletedBy 
    }, 'Deleting retention policy');

    await retentionService.deleteRetentionPolicy(policyId, deletedBy);

    res.json({
      success: true,
      message: 'Retention policy deleted successfully',
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      policy_id: policyId,
      error: error.message 
    }, 'Failed to delete retention policy');
    
    const statusCode = error.message.includes('not found') ? 404 : 500;
    res.status(statusCode).json({ 
      error: 'Failed to delete retention policy',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Execute retention policies manually (admin endpoint)
app.post('/api/retention/execute', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    logger.info({ request_id: requestId }, 'Manual retention execution triggered');

    const results = await retentionService.executeRetentionPolicies();

    const summary = {
      total_policies: results.length,
      successful: results.filter(r => r.execution_status === 'completed').length,
      failed: results.filter(r => r.execution_status === 'failed').length,
      total_records_deleted: results.reduce((sum, r) => sum + r.records_deleted, 0),
      total_records_anonymized: results.reduce((sum, r) => sum + r.records_anonymized, 0),
    };

    logger.info({ 
      request_id: requestId,
      summary 
    }, 'Manual retention execution completed');

    res.json({
      success: true,
      summary,
      results,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Failed to execute retention policies');
    
    res.status(500).json({ 
      error: 'Failed to execute retention policies',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Get retention execution history
app.get('/api/retention/history/:tenantId?', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  const limit = parseInt(req.query.limit as string) || 50;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      limit 
    }, 'Getting retention history');

    const history = await retentionService.getRetentionHistory(tenantId, limit);

    res.json({
      success: true,
      history,
      count: history.length,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      error: error.message 
    }, 'Failed to get retention history');
    
    res.status(500).json({ 
      error: 'Failed to get retention history',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Get scheduler status
app.get('/api/retention/scheduler/status', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    const status = await retentionScheduler.getSchedulerStatus();

    res.json({
      success: true,
      scheduler_status: status,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Failed to get scheduler status');
    
    res.status(500).json({ 
      error: 'Failed to get scheduler status',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Error handling middleware
app.use((error: any, req: any, res: any, next: any) => {
  logger.error({ 
    request_id: req.requestId,
    error: error.message,
    stack: error.stack 
  }, 'Unhandled error');
  
  res.status(500).json({ 
    error: 'Internal server error',
    request_id: req.requestId 
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ 
    error: 'Endpoint not found',
    request_id: req.requestId 
  });
});

const PORT = process.env.RETENTION_PORT || 3005;

const server = app.listen(PORT, () => {
  logger.info({ port: PORT }, 'Retention Service started');
  
  // Start retention scheduler
  retentionScheduler.start();
  logger.info('Retention scheduler started');
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('Received SIGTERM, shutting down gracefully');
  
  retentionScheduler.stop();
  server.close(() => {
    logger.info('HTTP server closed');
  });
  
  await retentionService.close();
  logger.info('Retention Service shut down');
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('Received SIGINT, shutting down gracefully');
  
  retentionScheduler.stop();
  server.close(() => {
    logger.info('HTTP server closed');
  });
  
  await retentionService.close();
  logger.info('Retention Service shut down');
  process.exit(0);
});

// Extend Express Request interface
declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export default app;