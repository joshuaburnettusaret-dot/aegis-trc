import { z } from 'zod';
import { Normalizer, NormalizedRecord, NormalizationContext, ValidationResult } from '../interfaces';
import { ConnectorLogger } from '../utils/logger';
import { randomUUID as uuidv4 } from 'crypto';

// Risk ontology schemas
const AssetSchema = z.object({
  asset_id: z.string(),
  asset_name: z.string(),
  asset_type: z.enum(['server', 'workstation', 'network_device', 'application', 'database', 'cloud_resource']),
  ip_addresses: z.array(z.string()).optional(),
  hostnames: z.array(z.string()).optional(),
  operating_system: z.string().optional(),
  criticality: z.enum(['critical', 'high', 'medium', 'low']).optional(),
  owner: z.string().optional(),
  location: z.string().optional(),
  tags: z.record(z.string()).optional(),
});

const VulnerabilitySchema = z.object({
  vulnerability_id: z.string(),
  asset_id: z.string(),
  cve_id: z.string().optional(),
  title: z.string(),
  description: z.string().optional(),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
  cvss_score: z.number().min(0).max(10).optional(),
  first_seen: z.date(),
  last_seen: z.date(),
  status: z.enum(['open', 'fixed', 'accepted', 'false_positive']),
  remediation: z.string().optional(),
});

const IncidentSchema = z.object({
  incident_id: z.string(),
  title: z.string(),
  description: z.string().optional(),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'info']),
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']),
  category: z.string().optional(),
  affected_assets: z.array(z.string()).optional(),
  assigned_to: z.string().optional(),
  created_at: z.date(),
  updated_at: z.date(),
  resolved_at: z.date().optional(),
});

const ThreatIndicatorSchema = z.object({
  indicator_id: z.string(),
  indicator_type: z.enum(['ip', 'domain', 'url', 'hash', 'email']),
  value: z.string(),
  threat_type: z.string().optional(),
  confidence: z.number().min(0).max(100).optional(),
  first_seen: z.date(),
  last_seen: z.date(),
  source: z.string(),
  tags: z.array(z.string()).optional(),
});

const ControlSchema = z.object({
  control_id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  category: z.string(),
  framework: z.string().optional(),
  implementation_status: z.enum(['implemented', 'partial', 'not_implemented', 'not_applicable']),
  effectiveness: z.enum(['high', 'medium', 'low']).optional(),
  owner: z.string().optional(),
  last_assessed: z.date().optional(),
});

export abstract class BaseNormalizer implements Normalizer {
  protected logger: ConnectorLogger;
  protected schemas: Record<string, z.ZodSchema>;

  constructor(logger?: ConnectorLogger) {
    this.logger = logger || new ConnectorLogger();
    this.schemas = {
      asset: AssetSchema,
      vulnerability: VulnerabilitySchema,
      incident: IncidentSchema,
      threat_indicator: ThreatIndicatorSchema,
      control: ControlSchema,
    };
  }

  abstract normalize(rawData: any, context: NormalizationContext): Promise<NormalizedRecord[]>;

  async validate(record: NormalizedRecord): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Validate required fields
    if (!record.id) errors.push('Missing required field: id');
    if (!record.tenant_id) errors.push('Missing required field: tenant_id');
    if (!record.source_id) errors.push('Missing required field: source_id');
    if (!record.source_type) errors.push('Missing required field: source_type');
    if (!record.entity_type) errors.push('Missing required field: entity_type');
    if (!record.ingest_timestamp) errors.push('Missing required field: ingest_timestamp');

    // Validate entity_type
    const validEntityTypes = ['asset', 'vulnerability', 'control', 'incident', 'threat_indicator'];
    if (record.entity_type && !validEntityTypes.includes(record.entity_type)) {
      errors.push(`Invalid entity_type: ${record.entity_type}`);
    }

    // Validate normalized_data against schema
    if (record.entity_type && this.schemas[record.entity_type] && record.normalized_data) {
      try {
        this.schemas[record.entity_type].parse(record.normalized_data);
      } catch (error: any) {
        if (error.errors) {
          errors.push(...error.errors.map((e: any) => `Schema validation: ${e.path.join('.')}: ${e.message}`));
        } else {
          errors.push(`Schema validation failed: ${error.message}`);
        }
      }
    }

    // Validate severity if present
    if (record.severity) {
      const validSeverities = ['critical', 'high', 'medium', 'low', 'info'];
      if (!validSeverities.includes(record.severity)) {
        errors.push(`Invalid severity: ${record.severity}`);
      }
    }

    // Check for potential data quality issues
    if (record.normalized_data && typeof record.normalized_data === 'object') {
      const dataKeys = Object.keys(record.normalized_data);
      if (dataKeys.length === 0) {
        warnings.push('Normalized data is empty');
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  protected createBaseRecord(
    rawData: any,
    context: NormalizationContext,
    entityType: NormalizedRecord['entity_type']
  ): Partial<NormalizedRecord> {
    return {
      id: uuidv4(),
      tenant_id: context.tenant_id,
      source_id: context.source_id,
      source_type: context.source_type,
      entity_type: entityType,
      raw_data: rawData,
      ingest_timestamp: new Date(),
    };
  }

  protected extractSeverity(rawSeverity: any): NormalizedRecord['severity'] | undefined {
    if (!rawSeverity) return undefined;

    const severity = String(rawSeverity).toLowerCase();
    
    // Map common severity values
    const severityMap: Record<string, NormalizedRecord['severity']> = {
      'critical': 'critical',
      'high': 'high',
      'medium': 'medium',
      'low': 'low',
      'info': 'info',
      'informational': 'info',
      '1': 'critical',
      '2': 'high',
      '3': 'medium',
      '4': 'low',
      '5': 'info',
    };

    return severityMap[severity];
  }

  protected parseDate(dateValue: any): Date | undefined {
    if (!dateValue) return undefined;
    
    if (dateValue instanceof Date) return dateValue;
    
    if (typeof dateValue === 'string' || typeof dateValue === 'number') {
      const parsed = new Date(dateValue);
      return isNaN(parsed.getTime()) ? undefined : parsed;
    }
    
    return undefined;
  }

  protected generateUniqueAssetId(identifiers: string[]): string {
    // Create a consistent unique identifier from multiple asset identifiers
    const combined = identifiers.filter(Boolean).sort().join('|');
    return Buffer.from(combined).toString('base64');
  }
}