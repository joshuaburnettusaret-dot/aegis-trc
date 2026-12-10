import { Request, Response, NextFunction } from 'express';

interface RateLimitEntry {
  count: number;
  windowStart: number;
  lastRequest: number;
}

interface ConnectorMetrics {
  lastIngest: Date | null;
  lastError: Date | null;
  throughput24h: number;
  errorCount24h: number;
}

export class ConnectorRateLimitMiddleware {
  private rateLimits = new Map<string, RateLimitEntry>();
  private metrics = new Map<string, ConnectorMetrics>();

  // Rate limit configurations per connector type
  private readonly RATE_LIMITS = {
    servicenow: { requests: 100, windowMs: 60 * 1000 }, // 100 requests per minute
    splunk: { requests: 200, windowMs: 60 * 1000 },     // 200 requests per minute
    tenable: { requests: 50, windowMs: 60 * 1000 },     // 50 requests per minute
    wiz: { requests: 150, windowMs: 60 * 1000 },        // 150 requests per minute
    mandiant: { requests: 75, windowMs: 60 * 1000 },    // 75 requests per minute
    default: { requests: 60, windowMs: 60 * 1000 }      // Default: 60 requests per minute
  };

  constructor() {
    // Clean up expired entries every 5 minutes
    setInterval(() => this.cleanupExpiredEntries(), 5 * 60 * 1000);
  }

  middleware() {
    return (req: Request, res: Response, next: NextFunction) => {
      const tenantId = this.extractTenantId(req);
      const connectorType = this.extractConnectorType(req);
      
      if (!tenantId || !connectorType) {
        return next();
      }

      const key = `${tenantId}:${connectorType}`;
      const now = Date.now();
      
      const limit = this.RATE_LIMITS[connectorType as keyof typeof this.RATE_LIMITS] || this.RATE_LIMITS.default;
      const entry = this.rateLimits.get(key) || {
        count: 0,
        windowStart: now,
        lastRequest: now
      };

      // Reset window if expired
      if (now - entry.windowStart >= limit.windowMs) {
        entry.count = 0;
        entry.windowStart = now;
      }

      // Check rate limit
      if (entry.count >= limit.requests) {
        this.logRateLimitEvent(tenantId, connectorType, 'RATE_LIMIT_EXCEEDED', {
          currentCount: entry.count,
          limit: limit.requests,
          windowMs: limit.windowMs
        });

        res.status(429).json({
          error: 'Rate limit exceeded',
          message: `Too many requests for ${connectorType}. Limit: ${limit.requests} requests per ${limit.windowMs / 1000} seconds`,
          retryAfter: Math.ceil((limit.windowMs - (now - entry.windowStart)) / 1000),
          tenantId,
          connectorType,
          currentCount: entry.count,
          limit: limit.requests
        });
        return;
      }

      // Update rate limit entry
      entry.count++;
      entry.lastRequest = now;
      this.rateLimits.set(key, entry);

      // Update metrics
      this.updateMetrics(key, 'REQUEST');

      // Add rate limit headers
      res.setHeader('X-RateLimit-Limit', limit.requests);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, limit.requests - entry.count));
      res.setHeader('X-RateLimit-Reset', Math.ceil((entry.windowStart + limit.windowMs) / 1000));
      res.setHeader('X-RateLimit-Window', limit.windowMs / 1000);

      // Log successful request
      this.logRateLimitEvent(tenantId, connectorType, 'REQUEST_ALLOWED', {
        currentCount: entry.count,
        limit: limit.requests,
        remaining: limit.requests - entry.count
      });

      // Hook into response to track errors
      const originalSend = res.send;
      const self = this;
      res.send = function(body: any) {
        if (res.statusCode >= 400) {
          self.updateMetrics(key, 'ERROR');
        } else {
          self.updateMetrics(key, 'SUCCESS');
        }
        return originalSend.call(this, body);
      };

      next();
    };
  }

  private extractTenantId(req: Request): string | null {
    // Try multiple sources for tenant ID
    return (
      req.headers['x-tenant-id'] as string ||
      req.user?.tenant_id ||
      req.query.tenantId as string ||
      req.body?.tenantId ||
      null
    );
  }

  private extractConnectorType(req: Request): string | null {
    const path = req.path;
    
    // Extract connector type from URL path
    const connectorMatch = path.match(/\/api\/connectors\/([^\/]+)/);
    if (connectorMatch) {
      return connectorMatch[1];
    }

    // Fallback to header or body
    return (
      req.headers['x-connector-type'] as string ||
      req.body?.connectorType ||
      null
    );
  }

  private updateMetrics(key: string, eventType: 'REQUEST' | 'SUCCESS' | 'ERROR'): void {
    const metrics = this.metrics.get(key) || {
      lastIngest: null,
      lastError: null,
      throughput24h: 0,
      errorCount24h: 0
    };

    const now = new Date();

    switch (eventType) {
      case 'SUCCESS':
        metrics.lastIngest = now;
        metrics.throughput24h++;
        break;
      case 'ERROR':
        metrics.lastError = now;
        metrics.errorCount24h++;
        break;
    }

    this.metrics.set(key, metrics);
  }

  private logRateLimitEvent(tenantId: string, connectorType: string, event: string, details: any): void {
    console.log('Rate Limit Event:', {
      eventType: 'CONNECTOR_RATE_LIMIT',
      tenantId,
      connectorType,
      event,
      details,
      timestamp: new Date().toISOString()
    });
  }

  private cleanupExpiredEntries(): void {
    const now = Date.now();
    const expiredKeys: string[] = [];

    // Clean up rate limit entries
    for (const [entryKey, entry] of this.rateLimits.entries()) {
      const connectorType = entryKey.split(':')[1];
      const limit = this.RATE_LIMITS[connectorType as keyof typeof this.RATE_LIMITS] || this.RATE_LIMITS.default;
      
      if (now - entry.windowStart > limit.windowMs * 2) {
        expiredKeys.push(entryKey);
      }
    }

    expiredKeys.forEach(key => this.rateLimits.delete(key));

    // Clean up metrics older than 24 hours
    const oneDayAgo = now - (24 * 60 * 60 * 1000);
    for (const [, metrics] of this.metrics.entries()) {
      if (metrics.lastIngest && metrics.lastIngest.getTime() < oneDayAgo) {
        metrics.throughput24h = 0;
      }
      if (metrics.lastError && metrics.lastError.getTime() < oneDayAgo) {
        metrics.errorCount24h = 0;
      }
    }
  }

  // Public methods for getting metrics
  public getConnectorMetrics(tenantId: string, connectorType: string): ConnectorMetrics | null {
    const key = `${tenantId}:${connectorType}`;
    return this.metrics.get(key) || null;
  }

  public getRateLimitStatus(tenantId: string, connectorType: string): {
    currentCount: number;
    limit: number;
    remaining: number;
    resetTime: number;
  } | null {
    const key = `${tenantId}:${connectorType}`;
    const entry = this.rateLimits.get(key);
    const limit = this.RATE_LIMITS[connectorType as keyof typeof this.RATE_LIMITS] || this.RATE_LIMITS.default;

    if (!entry) {
      return {
        currentCount: 0,
        limit: limit.requests,
        remaining: limit.requests,
        resetTime: Date.now() + limit.windowMs
      };
    }

    return {
      currentCount: entry.count,
      limit: limit.requests,
      remaining: Math.max(0, limit.requests - entry.count),
      resetTime: entry.windowStart + limit.windowMs
    };
  }

  public getAllTenantMetrics(tenantId: string): Record<string, ConnectorMetrics> {
    const result: Record<string, ConnectorMetrics> = {};
    
    for (const [key, metrics] of this.metrics.entries()) {
      if (key.startsWith(`${tenantId}:`)) {
        const connectorType = key.split(':')[1];
        result[connectorType] = metrics;
      }
    }
    
    return result;
  }
}