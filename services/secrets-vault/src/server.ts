import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { SecretsVaultService } from './index';
import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';
import Joi from 'joi';

const app = express();
const logger = pino({ level: 'info' });
const vaultService = new SecretsVaultService();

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
const storeSecretSchema = Joi.object({
  tenant_id: Joi.string().uuid().required(),
  secret_type: Joi.string().valid('api_token', 'integration_key', 'certificate', 'pii_data', 'custom').required(),
  secret_name: Joi.string().min(1).max(255).required(),
  secret_value: Joi.string().required(),
  metadata: Joi.object().optional(),
  expires_at: Joi.date().optional(),
});

const updateSecretSchema = Joi.object({
  secret_value: Joi.string().optional(),
  metadata: Joi.object().optional(),
  expires_at: Joi.date().optional(),
}).min(1);

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    service: 'secrets-vault',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// Store secret
app.post('/api/secrets', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    const { error, value } = storeSecretSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ 
        error: error.details[0].message,
        request_id: requestId 
      });
    }

    logger.info({ 
      request_id: requestId,
      tenant_id: value.tenant_id,
      secret_name: value.secret_name,
      secret_type: value.secret_type 
    }, 'Storing secret');

    const secret = await vaultService.storeSecret(value);

    res.status(201).json({
      success: true,
      secret: {
        id: secret.id,
        tenant_id: secret.tenant_id,
        secret_type: secret.secret_type,
        secret_name: secret.secret_name,
        encryption_key_version: secret.encryption_key_version,
        metadata: secret.metadata,
        created_at: secret.created_at,
        expires_at: secret.expires_at,
      },
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Failed to store secret');
    
    res.status(500).json({ 
      error: 'Failed to store secret',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Get secret
app.get('/api/secrets/:tenantId/:secretName', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId, secretName } = req.params;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      secret_name: secretName 
    }, 'Retrieving secret');

    const secretValue = await vaultService.getSecret(tenantId, secretName);

    res.json({
      success: true,
      secret_value: secretValue,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      secret_name: secretName,
      error: error.message 
    }, 'Failed to retrieve secret');
    
    const statusCode = error.message.includes('not found') ? 404 : 500;
    res.status(statusCode).json({ 
      error: 'Failed to retrieve secret',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Update secret
app.put('/api/secrets/:tenantId/:secretName', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId, secretName } = req.params;
  
  try {
    const { error, value } = updateSecretSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ 
        error: error.details[0].message,
        request_id: requestId 
      });
    }

    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      secret_name: secretName 
    }, 'Updating secret');

    const secret = await vaultService.updateSecret(tenantId, secretName, value);

    res.json({
      success: true,
      secret: {
        id: secret.id,
        tenant_id: secret.tenant_id,
        secret_type: secret.secret_type,
        secret_name: secret.secret_name,
        encryption_key_version: secret.encryption_key_version,
        metadata: secret.metadata,
        updated_at: secret.updated_at,
        expires_at: secret.expires_at,
      },
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      secret_name: secretName,
      error: error.message 
    }, 'Failed to update secret');
    
    const statusCode = error.message.includes('not found') ? 404 : 500;
    res.status(statusCode).json({ 
      error: 'Failed to update secret',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Delete secret
app.delete('/api/secrets/:tenantId/:secretName', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId, secretName } = req.params;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      secret_name: secretName 
    }, 'Deleting secret');

    await vaultService.deleteSecret(tenantId, secretName);

    res.json({
      success: true,
      message: 'Secret deleted successfully',
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      secret_name: secretName,
      error: error.message 
    }, 'Failed to delete secret');
    
    const statusCode = error.message.includes('not found') ? 404 : 500;
    res.status(statusCode).json({ 
      error: 'Failed to delete secret',
      message: error.message,
      request_id: requestId 
    });
  }
});

// List secrets for tenant
app.get('/api/secrets/:tenantId', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  const { secret_type } = req.query;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      secret_type 
    }, 'Listing secrets');

    const secrets = await vaultService.listSecrets(
      tenantId, 
      secret_type as any
    );

    res.json({
      success: true,
      secrets,
      count: secrets.length,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      error: error.message 
    }, 'Failed to list secrets');
    
    res.status(500).json({ 
      error: 'Failed to list secrets',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Cleanup expired secrets (admin endpoint)
app.post('/api/admin/cleanup-expired', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    logger.info({ request_id: requestId }, 'Starting expired secrets cleanup');

    const result = await vaultService.cleanupExpiredSecrets();

    logger.info({ 
      request_id: requestId,
      deleted_count: result.deleted_count,
      error_count: result.errors.length 
    }, 'Expired secrets cleanup completed');

    res.json({
      success: true,
      deleted_count: result.deleted_count,
      errors: result.errors,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Failed to cleanup expired secrets');
    
    res.status(500).json({ 
      error: 'Failed to cleanup expired secrets',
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

const PORT = process.env.SECRETS_VAULT_PORT || 3004;

const server = app.listen(PORT, () => {
  logger.info({ port: PORT }, 'Secrets Vault Service started');
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('Received SIGTERM, shutting down gracefully');
  
  server.close(() => {
    logger.info('HTTP server closed');
  });
  
  await vaultService.close();
  logger.info('Secrets Vault Service shut down');
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('Received SIGINT, shutting down gracefully');
  
  server.close(() => {
    logger.info('HTTP server closed');
  });
  
  await vaultService.close();
  logger.info('Secrets Vault Service shut down');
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