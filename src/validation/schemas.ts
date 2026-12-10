import { z } from 'zod';

export const ValidationSchemas = {
  // User schemas
  User: z.object({
    id: z.string().guid().optional(),
    email: z.string().email(),
    name: z.string().min(1).max(100),
    role: z.enum(['admin', 'user', 'viewer']).optional(),
    created_at: z.string().datetime().optional(),
    updated_at: z.string().datetime().optional()
  }),

  // Threat schemas
  Threat: z.object({
    id: z.string().guid().optional(),
    title: z.string().min(1).max(200),
    description: z.string().max(1000),
    severity: z.enum(['low', 'medium', 'high', 'critical']),
    status: z.enum(['active', 'investigating', 'resolved']).optional(),
    source: z.string().optional(),
    created_at: z.string().datetime().optional(),
    updated_at: z.string().datetime().optional()
  }),

  // Compliance schemas
  Compliance: z.object({
    id: z.string().guid().optional(),
    framework: z.string().min(1),
    control: z.string().min(1),
    status: z.enum(['compliant', 'non-compliant', 'partial']),
    evidence: z.string().optional(),
    last_assessed: z.string().datetime().optional(),
    next_assessment: z.string().datetime().optional()
  }),

  // Webhook schemas
  WebhookHeader: z.object({
    'content-type': z.string().optional(),
    'user-agent': z.string().optional(),
    'x-forwarded-for': z.string().optional(),
    authorization: z.string().optional()
  }),

  ServiceNowWebhook: z.object({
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
  }),

  SplunkWebhook: z.object({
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
  }),

  GenericWebhook: z.object({
    event_type: z.string(),
    timestamp: z.string().optional(),
    data: z.record(z.string(), z.any()).optional(),
    metadata: z.object({
      source: z.string().optional(),
      version: z.string().optional(),
      correlation_id: z.string().optional()
    }).optional()
  }),

  // Asset schemas
  Asset: z.object({
    id: z.string().guid().optional(),
    name: z.string().min(1).max(200),
    type: z.string(),
    status: z.enum(['active', 'maintenance', 'retired']),
    owner: z.string(),
    location: z.string().optional(),
    criticality: z.enum(['low', 'medium', 'high', 'critical']),
    created_at: z.string().datetime().optional(),
    updated_at: z.string().datetime().optional()
  }),

  // Risk assessment schemas
  RiskAssessment: z.object({
    id: z.string().guid().optional(),
    asset_id: z.string().guid(),
    threat_id: z.string().guid(),
    likelihood: z.enum(['very_low', 'low', 'medium', 'high', 'very_high']),
    impact: z.enum(['very_low', 'low', 'medium', 'high', 'very_high']),
    risk_score: z.number().min(0).max(100),
    mitigation_status: z.enum(['none', 'planned', 'in_progress', 'completed']),
    assessed_by: z.string(),
    assessed_at: z.string().datetime(),
    next_review: z.string().datetime().optional()
  }),

  // Audit log schemas
  AuditLog: z.object({
    id: z.string().guid().optional(),
    user_id: z.string().guid(),
    action: z.string(),
    resource_type: z.string(),
    resource_id: z.string().optional(),
    details: z.record(z.string(), z.any()).optional(),
    ip_address: z.string().optional(),
    user_agent: z.string().optional(),
    timestamp: z.string().datetime()
  })
};

export type UserSchema = z.infer<typeof ValidationSchemas.User>;
export type ThreatSchema = z.infer<typeof ValidationSchemas.Threat>;
export type ComplianceSchema = z.infer<typeof ValidationSchemas.Compliance>;
export type AssetSchema = z.infer<typeof ValidationSchemas.Asset>;
export type RiskAssessmentSchema = z.infer<typeof ValidationSchemas.RiskAssessment>;
export type AuditLogSchema = z.infer<typeof ValidationSchemas.AuditLog>;