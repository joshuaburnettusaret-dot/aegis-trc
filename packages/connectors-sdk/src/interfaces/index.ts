export interface AuthProvider {
  authenticate(): Promise<AuthCredentials>;
  refreshAuth?(): Promise<AuthCredentials>;
  isValid(): Promise<boolean>;
}

export interface AuthCredentials {
  type: 'token' | 'oauth' | 'api_key' | 'basic';
  token?: string;
  accessToken?: string;
  refreshToken?: string;
  apiKey?: string;
  apiSecret?: string;
  username?: string;
  password?: string;
  expiresAt?: Date;
}

export interface FetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: any;
  timeout?: number;
  retries?: number;
}

export interface Fetcher {
  fetch<T = any>(url: string, options?: FetchOptions): Promise<T>;
  healthCheck(): Promise<boolean>;
}

export interface NormalizedRecord {
  id: string;
  tenant_id: string;
  source_id: string;
  source_type: string;
  entity_type: 'asset' | 'vulnerability' | 'control' | 'incident' | 'threat_indicator';
  raw_data: any;
  normalized_data: any;
  ingest_timestamp: Date;
  source_timestamp?: Date;
  unique_asset_id?: string;
  severity?: 'critical' | 'high' | 'medium' | 'low' | 'info';
  status?: string;
}

export interface Normalizer {
  normalize(rawData: any, context: NormalizationContext): Promise<NormalizedRecord[]>;
  validate(record: NormalizedRecord): Promise<ValidationResult>;
}

export interface NormalizationContext {
  tenant_id: string;
  source_id: string;
  source_type: string;
  connector_config: any;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface BackfillOptions {
  startTime?: Date;
  endTime?: Date;
  batchSize?: number;
  resumeToken?: string;
}

export interface BackfillResult {
  processed: number;
  errors: number;
  nextResumeToken?: string;
  completed: boolean;
}

export interface Backfill {
  start(options: BackfillOptions): Promise<BackfillResult>;
  resume(resumeToken: string): Promise<BackfillResult>;
  status(): Promise<BackfillStatus>;
}

export interface BackfillStatus {
  running: boolean;
  progress: number;
  startTime: Date;
  lastActivity: Date;
  processed: number;
  errors: number;
}

export interface WebhookPayload {
  headers: Record<string, string>;
  body: any;
  signature?: string;
  timestamp: Date;
}

export interface WebhookHandler {
  verify(payload: WebhookPayload): Promise<boolean>;
  process(payload: WebhookPayload): Promise<NormalizedRecord[]>;
}

export interface ConnectorConfig {
  type: string;
  name: string;
  version: string;
  credentials: AuthCredentials;
  settings: Record<string, any>;
  webhookSecret?: string;
  rateLimits?: {
    requestsPerSecond?: number;
    requestsPerMinute?: number;
    requestsPerHour?: number;
  };
}

export interface ConnectorInstance {
  id: string;
  tenant_id: string;
  connector_type: string;
  config: ConnectorConfig;
  status: 'active' | 'inactive' | 'error' | 'configuring';
  last_sync: Date;
  created_at: Date;
  updated_at: Date;
}

export interface ConnectorMetrics {
  requests_total: number;
  requests_success: number;
  requests_error: number;
  response_time_ms: number;
  records_processed: number;
  records_normalized: number;
  records_quarantined: number;
}

export interface ObservabilityHooks {
  onRequest?(url: string, options: FetchOptions): void;
  onResponse?(url: string, duration: number, status: number): void;
  onError?(url: string, error: Error): void;
  onNormalized?(records: NormalizedRecord[]): void;
  onQuarantined?(record: any, reason: string): void;
}