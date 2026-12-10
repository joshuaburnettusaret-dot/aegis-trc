/**
 * Connector adapter contract. An adapter reads from one product's API with read-only credentials and yields batches in
 * the shared adapter output shape (src/engine/ingestSchema.ts). It never writes to the customer's tool.
 */
import type { z } from 'zod';

export interface FieldSpec {
  name: string; label: string; secret?: boolean; placeholder?: string; help?: string; optional?: boolean;
  /** Renders a picker instead of a text box. */
  options?: Array<{ value: string; label: string }>;
}

export type AdapterBatch =
  /** snapshot: a full export; open findings from this source not seen in it are resolved after the sync. */
  | { kind: 'vulnerability'; records: unknown[]; scanned_asset_refs?: string[]; snapshot?: boolean }
  | { kind: 'detection'; records: unknown[] }
  /** CMDB / asset inventory: class and business criticality from the system of record. */
  | { kind: 'inventory'; records: unknown[] }
  /** The organisation's own incident losses (ITSM security incidents with cost fields). */
  | { kind: 'loss'; records: unknown[] };

export interface PullContext {
  config: Record<string, string>;
  secret: Record<string, string>;
  /** Last successful sync, for incremental pulls (null on first sync). */
  since: Date | null;
  fetch: typeof fetch;
  log: (msg: string) => void;
  /** Re-checks a customer-hosted URL's resolved address before use (set by the sync service). */
  checkHost?: (url: string) => Promise<void>;
}

export interface Adapter {
  kind: string;
  vendor: string;
  product: string;
  /** What the adapter reads, and the read-only permissions the customer grants. */
  reads: string[];
  permissions: string[];
  fields: FieldSpec[];
  configSchema: z.ZodType<Record<string, string>>;
  secretSchema: z.ZodType<Record<string, string>>;
  /** Cheap authenticated call that proves the credentials work and are read-only scoped. */
  test(ctx: PullContext): Promise<void>;
  pull(ctx: PullContext): AsyncGenerator<AdapterBatch>;
}
