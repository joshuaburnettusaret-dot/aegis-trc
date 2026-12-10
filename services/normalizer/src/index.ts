import { z } from 'zod';
import { ConnectorLogger, NormalizedRecord, NormalizationContext } from '@aegis/connectors-sdk';
import { SplunkNormalizer } from '@aegis/splunk-connector/dist/normalizer';
import { ServiceNowNormalizer } from '@aegis/servicenow-connector/dist/normalizer';
import { TenableNormalizer } from '@aegis/tenable-connector/dist/normalizer';

const NormalizationRequestSchema = z.object({
  tenant_id: z.string(),
  source_id: z.string(),
  source_type: z.enum(['splunk', 'servicenow', 'tenable']),
  raw_data: z.any(),
  connector_config: z.record(z.any()).optional(),
});

export interface NormalizationResult {
  success: boolean;
  records: NormalizedRecord[];
  errors: string[];
  warnings: string[];
  processing_time_ms: number;
}

export class NormalizationService {
  private normalizers: Map<string, any>;
  private logger: ConnectorLogger;

  constructor(logger?: ConnectorLogger) {
    this.logger = logger || new ConnectorLogger({ service: 'normalizer' });
    this.normalizers = new Map();
    
    // Initialize normalizers for each connector type
    this.normalizers.set('splunk', new SplunkNormalizer(this.logger));
    this.normalizers.set('servicenow', new ServiceNowNormalizer(this.logger));
    this.normalizers.set('tenable', new TenableNormalizer(this.logger));
  }

  async normalize(request: z.infer<typeof NormalizationRequestSchema>): Promise<NormalizationResult> {
    const startTime = Date.now();
    
    try {
      // Validate request
      const validation = NormalizationRequestSchema.safeParse(request);
      if (!validation.success) {
        return {
          success: false,
          records: [],
          errors: [`Invalid request: ${validation.error.message}`],
          warnings: [],
          processing_time_ms: Date.now() - startTime,
        };
      }

      const { tenant_id, source_id, source_type, raw_data, connector_config } = validation.data;

      // Get appropriate normalizer
      const normalizer = this.normalizers.get(source_type);
      if (!normalizer) {
        return {
          success: false,
          records: [],
          errors: [`No normalizer found for source type: ${source_type}`],
          warnings: [],
          processing_time_ms: Date.now() - startTime,
        };
      }

      // Create normalization context
      const context: NormalizationContext = {
        tenant_id,
        source_id,
        source_type,
        connector_config: connector_config || {},
      };

      // Normalize the data
      const normalizedRecords = await normalizer.normalize(raw_data, context);
      
      // Validate normalized records
      const validRecords: NormalizedRecord[] = [];
      const errors: string[] = [];
      const warnings: string[] = [];

      for (const record of normalizedRecords) {
        try {
          const validationResult = await normalizer.validate(record);
          
          if (validationResult.valid) {
            validRecords.push(record);
          } else {
            errors.push(`Record validation failed: ${validationResult.errors.join(', ')}`);
          }

          if (validationResult.warnings.length > 0) {
            warnings.push(...validationResult.warnings);
          }
        } catch (error: any) {
          errors.push(`Validation error: ${error.message}`);
        }
      }

      this.logger.info('Normalization completed', {
        tenant_id,
        source_type,
        input_records: Array.isArray(raw_data) ? raw_data.length : 1,
        normalized_records: normalizedRecords.length,
        valid_records: validRecords.length,
        errors: errors.length,
        warnings: warnings.length,
        processing_time_ms: Date.now() - startTime,
      });

      return {
        success: errors.length === 0 || validRecords.length > 0,
        records: validRecords,
        errors,
        warnings,
        processing_time_ms: Date.now() - startTime,
      };

    } catch (error: any) {
      this.logger.error('Normalization failed', {
        error: error.message,
        tenant_id: request.tenant_id,
        source_type: request.source_type,
      });

      return {
        success: false,
        records: [],
        errors: [`Normalization failed: ${error.message}`],
        warnings: [],
        processing_time_ms: Date.now() - startTime,
      };
    }
  }

  async batchNormalize(requests: z.infer<typeof NormalizationRequestSchema>[]): Promise<NormalizationResult[]> {
    const results: NormalizationResult[] = [];
    
    for (const request of requests) {
      const result = await this.normalize(request);
      results.push(result);
    }

    return results;
  }

  getSupportedSourceTypes(): string[] {
    return Array.from(this.normalizers.keys());
  }

  async validateRecord(record: NormalizedRecord, sourceType: string): Promise<{
    valid: boolean;
    errors: string[];
    warnings: string[];
  }> {
    const normalizer = this.normalizers.get(sourceType);
    if (!normalizer) {
      return {
        valid: false,
        errors: [`No normalizer found for source type: ${sourceType}`],
        warnings: [],
      };
    }

    try {
      return await normalizer.validate(record);
    } catch (error: any) {
      return {
        valid: false,
        errors: [`Validation error: ${error.message}`],
        warnings: [],
      };
    }
  }

  getMetrics(): {
    supported_source_types: string[];
    normalizers_loaded: number;
  } {
    return {
      supported_source_types: this.getSupportedSourceTypes(),
      normalizers_loaded: this.normalizers.size,
    };
  }
}

export default NormalizationService;