import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { KMSService } from './index';
import { RotationScheduler } from './scheduler';
import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';
import Joi from 'joi';

const app = express();
const logger = pino({ level: 'info' });
const kmsService = new KMSService();
const rotationScheduler = new RotationScheduler(kmsService);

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
const encryptSchema = Joi.object({
  tenant_id: Joi.string().uuid().required(),
  plaintext: Joi.string().required(),
});

const decryptSchema = Joi.object({
  tenant_id: Joi.string().uuid().required(),
  encrypted_data: Joi.string().required(),
  key_version: Joi.number().integer().min(1).required(),
});

const rotateKeySchema = Joi.object({
  tenant_id: Joi.string().uuid().required(),
  rotation_type: Joi.string().valid('manual', 'emergency').default('manual'),
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    service: 'kms-service',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// Get security status
app.get('/api/security/status', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    logger.info({ request_id: requestId }, 'Getting security status');

    // Get key rotation statistics
    const keysNeedingRotation = await kmsService.getKeysForRotation(7);
    
    // Get recent rotation activity
    const recentRotations = await kmsService.db.query(`
      SELECT 
        tenant_id,
        rotation_type,
        status,
        records_re_encrypted,
        started_at,
        completed_at
      FROM key_rotation_log 
      WHERE started_at >= NOW() - INTERVAL '30 days'
      ORDER BY started_at DESC
      LIMIT 20
    `);

    // Get encryption statistics
    const encryptionStats = await kmsService.db.query(`
      SELECT 
        COUNT(*) as total_encrypted_secrets,
        COUNT(DISTINCT tenant_id) as tenants_with_secrets
      FROM encrypted_secrets
    `);

    const status = {
      keys_needing_rotation: keysNeedingRotation.length,
      recent_rotations: recentRotations.rows,
      encryption_stats: encryptionStats.rows[0],
      scheduler_status: rotationScheduler.isRunning() ? 'active' : 'stopped',
      last_check: new Date().toISOString(),
    };

    logger.info({ 
      request_id: requestId,
      keys_needing_rotation: keysNeedingRotation.length 
    }, 'Security status retrieved');

    res.json(status);
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Failed to get security status');
    
    res.status(500).json({ 
      error: 'Failed to get security status',
      request_id: requestId 
    });
  }
});

// Encrypt data endpoint
app.post('/api/kms/encrypt', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    const { error, value } = encryptSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ 
        error: error.details[0].message,
        request_id: requestId 
      });
    }

    const { tenant_id, plaintext } = value;

    logger.info({ 
      request_id: requestId,
      tenant_id,
      data_size: plaintext.length 
    }, 'Encrypting data');

    const result = await kmsService.encryptData(tenant_id, plaintext);

    logger.info({ 
      request_id: requestId,
      tenant_id,
      key_version: result.key_version 
    }, 'Data encrypted successfully');

    res.json({
      success: true,
      encrypted_data: result.encrypted_data,
      key_version: result.key_version,
      algorithm: result.algorithm,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Encryption failed');
    
    res.status(500).json({ 
      error: 'Encryption failed',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Decrypt data endpoint
app.post('/api/kms/decrypt', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    const { error, value } = decryptSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ 
        error: error.details[0].message,
        request_id: requestId 
      });
    }

    const { tenant_id, encrypted_data, key_version } = value;

    logger.info({ 
      request_id: requestId,
      tenant_id,
      key_version 
    }, 'Decrypting data');

    const result = await kmsService.decryptData(tenant_id, encrypted_data, key_version);

    logger.info({ 
      request_id: requestId,
      tenant_id,
      key_version,
      data_size: result.decrypted_data.length 
    }, 'Data decrypted successfully');

    res.json({
      success: true,
      decrypted_data: result.decrypted_data,
      key_version: result.key_version,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Decryption failed');
    
    res.status(500).json({ 
      error: 'Decryption failed',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Manual key rotation endpoint (admin-only)
app.post('/api/kms/rotate', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    const { error, value } = rotateKeySchema.validate(req.body);
    if (error) {
      return res.status(400).json({ 
        error: error.details[0].message,
        request_id: requestId 
      });
    }

    const { tenant_id, rotation_type } = value;
    const initiatedBy = req.headers['x-user-id'] as string; // Assume user ID from auth middleware

    logger.info({ 
      request_id: requestId,
      tenant_id,
      rotation_type,
      initiated_by: initiatedBy 
    }, 'Manual key rotation requested');

    const result = await kmsService.rotateTenantKey(tenant_id, rotation_type, initiatedBy);

    if (result.success) {
      logger.info({ 
        request_id: requestId,
        tenant_id,
        records_re_encrypted: result.records_re_encrypted 
      }, 'Key rotation completed successfully');

      res.json({
        success: true,
        message: 'Key rotation completed successfully',
        old_key_id: result.old_key_id,
        new_key_id: result.new_key_id,
        records_re_encrypted: result.records_re_encrypted,
        request_id: requestId,
      });
    } else {
      logger.error({ 
        request_id: requestId,
        tenant_id,
        error: result.error 
      }, 'Key rotation failed');

      res.status(500).json({
        success: false,
        error: 'Key rotation failed',
        message: result.error,
        request_id: requestId,
      });
    }
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Key rotation request failed');
    
    res.status(500).json({ 
      error: 'Key rotation request failed',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Generate new tenant DEK endpoint
app.post('/api/kms/generate-key', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    const { tenant_id } = req.body;
    
    if (!tenant_id) {
      return res.status(400).json({ 
        error: 'tenant_id is required',
        request_id: requestId 
      });
    }

    logger.info({ 
      request_id: requestId,
      tenant_id 
    }, 'Generating new tenant DEK');

    const tenantKey = await kmsService.generateTenantDEK(tenant_id);

    logger.info({ 
      request_id: requestId,
      tenant_id,
      key_id: tenantKey.id,
      key_version: tenantKey.key_version 
    }, 'Tenant DEK generated successfully');

    res.json({
      success: true,
      key_id: tenantKey.id,
      key_version: tenantKey.key_version,
      expires_at: tenantKey.expires_at,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Failed to generate tenant DEK');
    
    res.status(500).json({ 
      error: 'Failed to generate tenant DEK',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Get tenant key info
app.get('/api/kms/tenant/:tenantId/key-info', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId 
    }, 'Getting tenant key info');

    const result = await kmsService.db.query(`
      SELECT 
        id,
        key_version,
        status,
        created_at,
        expires_at,
        retired_at
      FROM tenant_encryption_keys 
      WHERE tenant_id = $1 
      ORDER BY created_at DESC
    `, [tenantId]);

    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      key_count: result.rows.length 
    }, 'Tenant key info retrieved');

    res.json({
      success: true,
      tenant_id: tenantId,
      keys: result.rows,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      tenant_id: tenantId,
      error: error.message 
    }, 'Failed to get tenant key info');
    
    res.status(500).json({ 
      error: 'Failed to get tenant key info',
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

const PORT = process.env.KMS_PORT || 3003;

const server = app.listen(PORT, () => {
  logger.info({ port: PORT }, 'KMS Service started');
  
  // Start rotation scheduler
  rotationScheduler.start();
  logger.info('Key rotation scheduler started');
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('Received SIGTERM, shutting down gracefully');
  
  rotationScheduler.stop();
  server.close(() => {
    logger.info('HTTP server closed');
  });
  
  await kmsService.close();
  logger.info('KMS Service shut down');
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('Received SIGINT, shutting down gracefully');
  
  rotationScheduler.stop();
  server.close(() => {
    logger.info('HTTP server closed');
  });
  
  await kmsService.close();
  logger.info('KMS Service shut down');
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