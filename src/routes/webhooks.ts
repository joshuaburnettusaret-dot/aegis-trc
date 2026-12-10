import { Router, Request, Response } from 'express';
import { getQuarantinedPayloads, getQuarantinedPayloadById } from '../middleware/validation';
import { z } from 'zod';

const router = Router();

// Define webhook schemas directly here
const ServiceNowWebhookSchema = z.object({
  incident: z.object({
    number: z.string(),
    state: z.string(),
    priority: z.string(),
    category: z.string(),
    subcategory: z.string().optional(),
    short_description: z.string(),
    description: z.string().optional(),
    assigned_to: z.string().optional(),
    created_at: z.string(),
    updated_at: z.string()
  }).optional(),
  change_request: z.object({
    number: z.string(),
    state: z.string(),
    type: z.string(),
    risk: z.string(),
    impact: z.string(),
    short_description: z.string(),
    description: z.string().optional(),
    requested_by: z.string(),
    created_at: z.string(),
    updated_at: z.string()
  }).optional(),
  security_incident: z.object({
    number: z.string(),
    severity: z.string(),
    category: z.string(),
    state: z.string(),
    short_description: z.string(),
    description: z.string().optional(),
    created_at: z.string(),
    updated_at: z.string()
  }).optional()
});

const SplunkWebhookSchema = z.object({
  alert: z.object({
    name: z.string(),
    severity: z.string(),
    description: z.string().optional(),
    search_name: z.string(),
    trigger_time: z.string(),
    result_count: z.number()
  }).optional(),
  search_results: z.array(z.object({
    _time: z.string(),
    _raw: z.string(),
    source: z.string().optional(),
    sourcetype: z.string().optional(),
    host: z.string().optional()
  })).optional(),
  events: z.array(z.object({
    timestamp: z.string(),
    event_type: z.string(),
    severity: z.string(),
    message: z.string(),
    source_ip: z.string().optional(),
    destination_ip: z.string().optional(),
    user: z.string().optional()
  })).optional()
});

const GenericWebhookSchema = z.object({
  event_type: z.string(),
  timestamp: z.string().optional(),
  data: z.record(z.string(), z.any()).optional(),
  metadata: z.object({
    source: z.string().optional(),
    version: z.string().optional(),
    correlation_id: z.string().optional()
  }).optional()
});

// Simple validation middleware without type conflicts
function validateWebhookBody(schema: z.ZodSchema<any>) {
  return (req: Request, res: Response, next: Function) => {
    try {
      const result = schema.safeParse(req.body);
      if (!result.success) {
        return res.status(400).json({
          error: 'Validation failed',
          details: result.error.issues
        });
      }
      req.body = result.data;
      next();
    } catch (error) {
      return res.status(400).json({
        error: 'Invalid request body',
        message: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  };
}

// ServiceNow webhook endpoint
router.post('/servicenow', validateWebhookBody(ServiceNowWebhookSchema), (req: Request, res: Response) => {
  try {
    const { incident, change_request, security_incident } = req.body;
    
    console.log('ServiceNow webhook received:', {
      incident: incident?.number,
      change_request: change_request?.number,
      security_incident: security_incident?.number,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      status: 'success',
      message: 'ServiceNow webhook processed successfully',
      processed_at: new Date().toISOString()
    });
  } catch (error) {
    console.error('ServiceNow webhook processing error:', error);
    res.status(500).json({
      status: 'error',
      message: 'Failed to process ServiceNow webhook'
    });
  }
});

// Splunk webhook endpoint
router.post('/splunk', validateWebhookBody(SplunkWebhookSchema), (req: Request, res: Response) => {
  try {
    const { alert, events } = req.body;
    
    console.log('Splunk webhook received:', {
      alert_name: alert?.name,
      events_count: events?.length || 0,
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      status: 'success',
      message: 'Splunk webhook processed successfully',
      processed_at: new Date().toISOString()
    });
  } catch (error) {
    console.error('Splunk webhook processing error:', error);
    res.status(500).json({
      status: 'error',
      message: 'Failed to process Splunk webhook'
    });
  }
});

// Generic webhook endpoint
router.post('/generic', validateWebhookBody(GenericWebhookSchema), (req: Request, res: Response) => {
  try {
    const { event_type, data } = req.body;
    
    console.log('Generic webhook received:', {
      event_type,
      data_keys: Object.keys(data || {}),
      timestamp: new Date().toISOString()
    });

    res.status(200).json({
      status: 'success',
      message: 'Generic webhook processed successfully',
      processed_at: new Date().toISOString()
    });
  } catch (error) {
    console.error('Generic webhook processing error:', error);
    res.status(500).json({
      status: 'error',
      message: 'Failed to process generic webhook'
    });
  }
});

// Quarantine management endpoints
router.get('/quarantine', getQuarantinedPayloads);
router.get('/quarantine/:id', getQuarantinedPayloadById);

// Webhook health check
router.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    endpoints: [
      '/webhooks/servicenow',
      '/webhooks/splunk',
      '/webhooks/generic'
    ]
  });
});

export default router;