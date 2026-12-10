import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import DOMPurify from 'isomorphic-dompurify';

export interface ValidationError {
  field: string;
  message: string;
  code: string;
  received?: any;
}

export interface QuarantinedPayload {
  id: string;
  timestamp: Date;
  source_ip: string;
  user_agent?: string;
  raw_payload: any;
  validation_errors: ValidationError[];
  endpoint: string;
  method: string;
}

class PayloadQuarantine {
  private quarantined: Map<string, QuarantinedPayload> = new Map();
  private maxQuarantineSize = 1000;
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 60 * 60 * 1000);
  }

  quarantine(payload: QuarantinedPayload): void {
    if (this.quarantined.size >= this.maxQuarantineSize) {
      const oldestKey = this.quarantined.keys().next().value;
      if (oldestKey) {
        this.quarantined.delete(oldestKey);
      }
    }

    this.quarantined.set(payload.id, payload);
    
    console.warn('Payload quarantined:', {
      id: payload.id,
      endpoint: payload.endpoint,
      source_ip: payload.source_ip,
      errors: payload.validation_errors.length,
      timestamp: payload.timestamp
    });
  }

  getQuarantined(): QuarantinedPayload[] {
    return Array.from(this.quarantined.values());
  }

  getById(id: string): QuarantinedPayload | undefined {
    return this.quarantined.get(id);
  }

  private cleanup(): void {
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    
    for (const [id, payload] of this.quarantined.entries()) {
      if (payload.timestamp < twentyFourHoursAgo) {
        this.quarantined.delete(id);
      }
    }
  }

  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
  }
}

export const payloadQuarantine = new PayloadQuarantine();

export class ValidationService {
  static sanitizeHtml(input: string): string {
    return DOMPurify.sanitize(input, {
      ALLOWED_TAGS: [],
      ALLOWED_ATTR: [],
      KEEP_CONTENT: true
    });
  }

  static sanitizeObject(obj: any): any {
    if (typeof obj === 'string') {
      return this.sanitizeHtml(obj);
    }
    
    if (Array.isArray(obj)) {
      return obj.map(item => this.sanitizeObject(item));
    }
    
    if (obj && typeof obj === 'object') {
      const sanitized: any = {};
      for (const [key, value] of Object.entries(obj)) {
        const cleanKey = this.sanitizeHtml(key);
        sanitized[cleanKey] = this.sanitizeObject(value);
      }
      return sanitized;
    }
    
    return obj;
  }

  static validateAndSanitize<T>(schema: z.ZodSchema<T>, data: any): { 
    success: boolean; 
    data?: T; 
    errors?: ValidationError[];
  } {
    try {
      const sanitizedData = this.sanitizeObject(data);
      const result = schema.safeParse(sanitizedData);
      
      if (result.success) {
        return { success: true, data: result.data };
      } else {
        const errors: ValidationError[] = result.error.issues.map((err: any) => ({
          field: err.path.join('.'),
          message: err.message,
          code: err.code,
          received: err.received
        }));
        
        return { success: false, errors };
      }
    } catch {
      return {
        success: false,
        errors: [{
          field: 'root',
          message: 'Invalid payload structure',
          code: 'invalid_type'
        }]
      };
    }
  }

  private static validationFailures = new Map<string, { count: number; lastFailure: Date }>();
  
  static checkRateLimit(sourceIp: string): boolean {
    const now = new Date();
    const key = sourceIp;
    const failure = this.validationFailures.get(key);
    
    if (!failure) {
      this.validationFailures.set(key, { count: 1, lastFailure: now });
      return true;
    }
    
    if (now.getTime() - failure.lastFailure.getTime() > 60 * 60 * 1000) {
      this.validationFailures.set(key, { count: 1, lastFailure: now });
      return true;
    }
    
    if (failure.count >= 10) {
      return false;
    }
    
    failure.count++;
    failure.lastFailure = now;
    return true;
  }
}

export function validateRequest<T>(
  schema: z.ZodSchema<T>,
  source: 'body' | 'query' | 'params' = 'body'
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const sourceIp = req.ip || req.connection.remoteAddress || 'unknown';
    
    if (!ValidationService.checkRateLimit(sourceIp)) {
      return res.status(429).json({
        error: 'Too many validation failures',
        message: 'Rate limit exceeded for validation failures'
      });
    }

    const data = source === 'body' ? req.body : 
                 source === 'query' ? req.query : 
                 req.params;

    const result = ValidationService.validateAndSanitize(schema, data);

    if (!result.success) {
      const quarantinedPayload: QuarantinedPayload = {
        id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        timestamp: new Date(),
        source_ip: sourceIp,
        user_agent: req.headers['user-agent'],
        raw_payload: data,
        validation_errors: result.errors || [],
        endpoint: req.path,
        method: req.method
      };

      payloadQuarantine.quarantine(quarantinedPayload);

      return res.status(400).json({
        error: 'Validation failed',
        errors: result.errors,
        quarantine_id: quarantinedPayload.id
      });
    }

    if (source === 'body') {
      req.body = result.data;
    } else if (source === 'query') {
      req.query = result.data as any;
    } else {
      req.params = result.data as any;
    }

    next();
  };
}

export function getQuarantinedPayloads(_req: Request, res: Response) {
  const payloads = payloadQuarantine.getQuarantined();
  res.json({
    total: payloads.length,
    payloads: payloads.map(p => ({
      id: p.id,
      timestamp: p.timestamp,
      source_ip: p.source_ip,
      endpoint: p.endpoint,
      method: p.method,
      error_count: p.validation_errors.length
    }))
  });
}

export function getQuarantinedPayloadById(req: Request, res: Response) {
  const { id } = req.params;
  const payload = payloadQuarantine.getById(id);
  
  if (!payload) {
    return res.status(404).json({ error: 'Quarantined payload not found' });
  }
  
  res.json(payload);
}