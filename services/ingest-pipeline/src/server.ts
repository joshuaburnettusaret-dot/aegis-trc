import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import pino from 'pino';
import { IngestPipeline } from './index';

const logger = pino({ level: 'info' });
const app = express();
const port = process.env.PORT || 3002;

// Initialize ingest pipeline
const pipeline = new IngestPipeline({
  kafka: {
    clientId: 'aegis-ingest-pipeline',
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
    groupId: 'ingest-pipeline-group',
  },
  topics: {
    rawEvents: 'ingest.raw.events',
    normalizedEvents: 'ingest.normalized',
    deadLetter: 'ingest.dead-letter',
  },
  batchSize: 100,
  processingTimeout: 30000,
});

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Request logging
app.use((req, res, next) => {
  logger.info({ method: req.method, url: req.url }, 'Request received');
  next();
});

// Health check
app.get('/health', async (req, res) => {
  try {
    const metrics = await pipeline.getMetrics();
    res.json({ 
      status: 'healthy', 
      timestamp: new Date().toISOString(),
      pipeline: metrics,
    });
  } catch (error: any) {
    res.status(500).json({ 
      status: 'unhealthy', 
      error: error.message,
      timestamp: new Date().toISOString(),
    });
  }
});

// Publish raw event
app.post('/api/events/raw', async (req, res) => {
  try {
    const event = {
      tenant_id: req.body.tenant_id,
      source_id: req.body.source_id,
      source_type: req.body.source_type,
      connector_type: req.body.connector_type,
      raw_data: req.body.raw_data,
      ingest_timestamp: req.body.ingest_timestamp || new Date().toISOString(),
      metadata: req.body.metadata,
    };

    await pipeline.publishRawEvent(event);
    res.json({ success: true, message: 'Event published successfully' });
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to publish raw event');
    res.status(500).json({ error: 'Failed to publish event' });
  }
});

// Get pipeline metrics
app.get('/api/metrics', async (req, res) => {
  try {
    const metrics = await pipeline.getMetrics();
    res.json(metrics);
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to get metrics');
    res.status(500).json({ error: 'Failed to get metrics' });
  }
});

// Start pipeline
app.post('/api/pipeline/start', async (req, res) => {
  try {
    await pipeline.start();
    res.json({ success: true, message: 'Pipeline started successfully' });
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to start pipeline');
    res.status(500).json({ error: 'Failed to start pipeline' });
  }
});

// Stop pipeline
app.post('/api/pipeline/stop', async (req, res) => {
  try {
    await pipeline.stop();
    res.json({ success: true, message: 'Pipeline stopped successfully' });
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to stop pipeline');
    res.status(500).json({ error: 'Failed to stop pipeline' });
  }
});

// Start the server
app.listen(port, async () => {
  logger.info({ port }, 'Ingest pipeline service started');
  
  // Auto-start the pipeline
  try {
    await pipeline.start();
    logger.info('Ingest pipeline auto-started');
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to auto-start pipeline');
  }
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('Received SIGTERM, shutting down gracefully');
  try {
    await pipeline.stop();
    process.exit(0);
  } catch (error: any) {
    logger.error({ error: error.message }, 'Error during shutdown');
    process.exit(1);
  }
});