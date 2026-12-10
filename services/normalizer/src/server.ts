import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import pino from 'pino';
import { NormalizationService } from './index';

const logger = pino({ level: 'info' });
const app = express();
const port = process.env.PORT || 3003;

// Initialize normalization service
const normalizationService = new NormalizationService();

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Request logging
app.use((req, res, next) => {
  logger.info({ method: req.method, url: req.url }, 'Request received');
  next();
});

// Health check
app.get('/health', (req, res) => {
  const metrics = normalizationService.getMetrics();
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    metrics,
  });
});

// Normalize single record
app.post('/api/normalize', async (req, res) => {
  try {
    const request = {
      tenant_id: req.body.tenant_id,
      source_id: req.body.source_id,
      source_type: req.body.source_type,
      raw_data: req.body.raw_data,
      connector_config: req.body.connector_config,
    };

    const result = await normalizationService.normalize(request);
    res.json(result);
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to normalize data');
    res.status(500).json({ 
      success: false,
      error: 'Internal server error',
      records: [],
      errors: [error.message],
      warnings: [],
      processing_time_ms: 0,
    });
  }
});

// Normalize batch of records
app.post('/api/normalize/batch', async (req, res) => {
  try {
    const requests = req.body.requests;
    
    if (!Array.isArray(requests)) {
      return res.status(400).json({
        error: 'Requests must be an array',
      });
    }

    const results = await normalizationService.batchNormalize(requests);
    res.json({ results });
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to batch normalize data');
    res.status(500).json({ 
      error: 'Internal server error',
      message: error.message,
    });
  }
});

// Validate normalized record
app.post('/api/validate', async (req, res) => {
  try {
    const { record, source_type } = req.body;
    
    if (!record || !source_type) {
      return res.status(400).json({
        error: 'Record and source_type are required',
      });
    }

    const result = await normalizationService.validateRecord(record, source_type);
    res.json(result);
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to validate record');
    res.status(500).json({ 
      valid: false,
      errors: [error.message],
      warnings: [],
    });
  }
});

// Get supported source types
app.get('/api/source-types', (req, res) => {
  const sourceTypes = normalizationService.getSupportedSourceTypes();
  res.json({ source_types: sourceTypes });
});

// Get service metrics
app.get('/api/metrics', (req, res) => {
  const metrics = normalizationService.getMetrics();
  res.json(metrics);
});

app.listen(port, () => {
  logger.info({ port }, 'Normalization service started');
});