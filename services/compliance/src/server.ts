import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import multer from 'multer';
import { ComplianceService } from './index';
import pino from 'pino';
import { randomUUID as uuidv4 } from 'crypto';
import Joi from 'joi';
import * as fs from 'fs';

const app = express();
const logger = pino({ level: 'info' });
const complianceService = new ComplianceService();

// Configure multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB limit
  },
  fileFilter: (req, file, cb) => {
    // Allow common document types
    const allowedTypes = [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/plain',
      'text/csv',
      'image/png',
      'image/jpeg',
      'image/gif'
    ];

    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('File type not allowed'), false);
    }
  }
});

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
const updateStatusSchema = Joi.object({
  control_id: Joi.string().uuid().required(),
  status: Joi.string().valid('compliant', 'partial', 'non_compliant', 'not_applicable', 'pending').required(),
  owner_id: Joi.string().uuid().optional(),
  owner_name: Joi.string().max(255).optional(),
  due_date: Joi.date().optional(),
  evaluation_notes: Joi.string().max(2000).optional(),
});

const evidenceUploadSchema = Joi.object({
  control_id: Joi.string().uuid().required(),
  evidence_type: Joi.string().valid('document', 'screenshot', 'log_export', 'policy', 'procedure').required(),
  notes: Joi.string().max(1000).optional(),
  tags: Joi.array().items(Joi.string().max(50)).optional(),
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    service: 'compliance-service',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// Get compliance frameworks
app.get('/api/compliance/frameworks', async (req, res) => {
  const requestId = req.requestId;
  
  try {
    logger.info({ request_id: requestId }, 'Getting compliance frameworks');

    const frameworks = await complianceService.getFrameworks();

    res.json({
      success: true,
      frameworks,
      count: frameworks.length,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId, 
      error: error.message 
    }, 'Failed to get compliance frameworks');
    
    res.status(500).json({ 
      error: 'Failed to get compliance frameworks',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Get controls for framework
app.get('/api/compliance/controls', async (req, res) => {
  const requestId = req.requestId;
  const { framework } = req.query;
  
  try {
    logger.info({ 
      request_id: requestId,
      framework 
    }, 'Getting compliance controls');

    const controls = await complianceService.getControls(framework as string);

    res.json({
      success: true,
      controls,
      count: controls.length,
      framework: framework || 'all',
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      framework,
      error: error.message 
    }, 'Failed to get compliance controls');
    
    res.status(500).json({ 
      error: 'Failed to get compliance controls',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Get control status for tenant
app.get('/api/compliance/status/:tenantId', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  const { framework } = req.query;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      framework 
    }, 'Getting control status');

    const controlStatus = await complianceService.getControlStatus(tenantId, framework as string);

    res.json({
      success: true,
      control_status: controlStatus,
      count: controlStatus.length,
      tenant_id: tenantId,
      framework: framework || 'all',
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      framework,
      error: error.message 
    }, 'Failed to get control status');
    
    res.status(500).json({ 
      error: 'Failed to get control status',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Update control status
app.post('/api/compliance/status/:tenantId', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  
  try {
    const { error, value } = updateStatusSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ 
        error: error.details[0].message,
        request_id: requestId 
      });
    }

    const updatedBy = req.headers['x-user-id'] as string || 'system';

    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      control_id: value.control_id,
      status: value.status,
      updated_by: updatedBy 
    }, 'Updating control status');

    const controlStatus = await complianceService.updateControlStatus(tenantId, value, updatedBy);

    res.json({
      success: true,
      control_status: controlStatus,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      error: error.message 
    }, 'Failed to update control status');
    
    const statusCode = error.message.includes('not found') ? 404 : 500;
    res.status(statusCode).json({ 
      error: 'Failed to update control status',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Upload evidence
app.post('/api/compliance/evidence/:tenantId', upload.single('file'), async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  
  try {
    if (!req.file) {
      return res.status(400).json({ 
        error: 'No file uploaded',
        request_id: requestId 
      });
    }

    const { error, value } = evidenceUploadSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ 
        error: error.details[0].message,
        request_id: requestId 
      });
    }

    const uploadedBy = req.headers['x-user-id'] as string || 'system';

    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      control_id: value.control_id,
      file_name: req.file.originalname,
      file_size: req.file.size,
      uploaded_by: uploadedBy 
    }, 'Uploading evidence');

    const evidenceRequest = {
      ...value,
      file: req.file,
      tags: value.tags || []
    };

    const evidence = await complianceService.uploadEvidence(tenantId, evidenceRequest, uploadedBy);

    res.status(201).json({
      success: true,
      evidence: {
        id: evidence.id,
        control_id: evidence.control_id,
        evidence_type: evidence.evidence_type,
        file_name: evidence.file_name,
        file_size_bytes: evidence.file_size_bytes,
        version: evidence.version,
        uploaded_at: evidence.uploaded_at,
        uploaded_by_name: evidence.uploaded_by_name,
        notes: evidence.notes,
        tags: evidence.tags,
      },
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      error: error.message 
    }, 'Failed to upload evidence');
    
    const statusCode = error.message.includes('not found') ? 404 : 500;
    res.status(statusCode).json({ 
      error: 'Failed to upload evidence',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Get evidence for tenant
app.get('/api/compliance/evidence/:tenantId', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  const { control_id } = req.query;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      control_id 
    }, 'Getting evidence');

    const evidence = await complianceService.getEvidence(tenantId, control_id as string);

    res.json({
      success: true,
      evidence,
      count: evidence.length,
      tenant_id: tenantId,
      control_id: control_id || 'all',
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      control_id,
      error: error.message 
    }, 'Failed to get evidence');
    
    res.status(500).json({ 
      error: 'Failed to get evidence',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Download evidence file
app.get('/api/compliance/evidence/:tenantId/:evidenceId/download', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId, evidenceId } = req.params;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      evidence_id: evidenceId 
    }, 'Downloading evidence');

    const { content, fileName, mimeType } = await complianceService.downloadEvidence(tenantId, evidenceId);

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', content.length);

    res.send(content);
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      evidence_id: evidenceId,
      error: error.message 
    }, 'Failed to download evidence');
    
    const statusCode = error.message.includes('not found') ? 404 : 500;
    res.status(statusCode).json({ 
      error: 'Failed to download evidence',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Generate compliance export
app.get('/api/compliance/export/:tenantId', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  const { framework } = req.query;
  
  try {
    if (!framework) {
      return res.status(400).json({ 
        error: 'Framework parameter is required',
        request_id: requestId 
      });
    }

    const exportedBy = req.headers['x-user-id'] as string || 'system';

    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId,
      framework,
      exported_by: exportedBy 
    }, 'Generating compliance export');

    const { filePath, fileName } = await complianceService.generateComplianceExport(
      tenantId, 
      framework as string, 
      exportedBy
    );

    // Stream the file
    const fileStream = fs.createReadStream(filePath);
    
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    
    fileStream.pipe(res);

    fileStream.on('end', () => {
      logger.info({ 
        request_id: requestId,
        tenant_id: tenantId,
        framework,
        file_name: fileName 
      }, 'Compliance export downloaded');
    });

    fileStream.on('error', (error) => {
      logger.error({ 
        request_id: requestId,
        tenant_id: tenantId,
        error: error.message 
      }, 'Error streaming compliance export');
      
      if (!res.headersSent) {
        res.status(500).json({ 
          error: 'Failed to download export',
          request_id: requestId 
        });
      }
    });

  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      framework,
      error: error.message 
    }, 'Failed to generate compliance export');
    
    const statusCode = error.message.includes('not found') ? 404 : 500;
    res.status(statusCode).json({ 
      error: 'Failed to generate compliance export',
      message: error.message,
      request_id: requestId 
    });
  }
});

// Get compliance dashboard
app.get('/api/compliance/dashboard/:tenantId', async (req, res) => {
  const requestId = req.requestId;
  const { tenantId } = req.params;
  
  try {
    logger.info({ 
      request_id: requestId,
      tenant_id: tenantId 
    }, 'Getting compliance dashboard');

    const dashboard = await complianceService.getComplianceDashboard(tenantId);

    res.json({
      success: true,
      dashboard,
      tenant_id: tenantId,
      request_id: requestId,
    });
  } catch (error: any) {
    logger.error({ 
      request_id: requestId,
      tenant_id: tenantId,
      error: error.message 
    }, 'Failed to get compliance dashboard');
    
    res.status(500).json({ 
      error: 'Failed to get compliance dashboard',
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

const PORT = process.env.COMPLIANCE_PORT || 3006;

const server = app.listen(PORT, () => {
  logger.info({ port: PORT }, 'Compliance Service started');
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('Received SIGTERM, shutting down gracefully');
  
  server.close(() => {
    logger.info('HTTP server closed');
  });
  
  await complianceService.close();
  logger.info('Compliance Service shut down');
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('Received SIGINT, shutting down gracefully');
  
  server.close(() => {
    logger.info('HTTP server closed');
  });
  
  await complianceService.close();
  logger.info('Compliance Service shut down');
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