/**
 * Adapter output contract (design package section 3.6, Stage 1 templates): every connector and every manual import
 * produces one of these record shapes. Shared by the API service and the web app.
 */
import { z } from 'zod';

const ASSET_CLASSES = ['EXT_WEB', 'EXT_NET', 'IDENTITY_INFRA', 'DATA_STORE', 'OT_ICS', 'CLOUD_WORKLOAD', 'INT_SERVER', 'INT_ENDPOINT'] as const;
const CONTROLS = ['EDR_COVERED', 'SEGMENTED', 'PATCH_MANAGED', 'COMPENSATING_CONTROL', 'UNMANAGED', 'LEGACY_UNSUPPORTED'] as const;
const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'must be an ISO date-time');
const ref = z.string().trim().min(1).max(300);

export const AssetHint = {
  asset_ref: ref,
  asset_name: z.string().max(200).optional(),
  asset_class: z.enum(ASSET_CLASSES).optional(),
  control_tags: z.array(z.enum(CONTROLS)).max(6).optional(),
};

export const VulnerabilityRecord = z.object({
  ...AssetHint,
  finding_id: ref,
  cve: z.string().max(40).regex(/^CVE-\d{4}-\d{4,}$/i).optional().nullable(),
  title: z.string().max(300).optional().nullable(),
  cvss: z.number().min(0).max(10).optional().nullable(),
  native_severity: z.string().max(40).optional().nullable(),
  exploit_available: z.boolean().optional().nullable(),
  status: z.enum(['open', 'resolved', 'fixed', 'closed']).default('open'),
  observed_at: iso,
});
export const DetectionRecord = z.object({
  ...AssetHint,
  alert_id: ref,
  threat_signature: z.string().trim().min(1).max(300),
  native_severity: z.string().max(40).optional().nullable(),
  cvss: z.number().min(0).max(10).optional().nullable(),
  detected_at: iso,
});
/** CMDB / asset inventory: classification and business criticality from the system of record (GRL 5: CMDB outranks vendor tags). */
export const InventoryRecord = z.object({
  ...AssetHint,
  criticality: z.enum(['critical', 'high', 'medium', 'low']).optional().nullable(),
});
/**
 * The organisation's own incident losses (ITSM security incidents, finance). Amounts follow the FAIR split: primary
 * (response, replacement, productivity, fraud) and secondary (fines, legal, reputation). The asset is matched to an
 * existing asset by reference; otherwise asset_class says which kind of asset was affected.
 */
export const LossRecord = z.object({
  loss_id: ref,
  title: z.string().max(300).optional().nullable(),
  occurred_at: iso,
  asset_ref: ref.optional().nullable(),
  asset_class: z.enum(ASSET_CLASSES).optional().nullable(),
  primary_amount: z.number().min(0).max(1e12),
  secondary_amount: z.number().min(0).max(1e12).optional().nullable(),
  currency: z.enum(['USD', 'EUR']),
}).refine((r) => r.primary_amount + (r.secondary_amount ?? 0) > 0, 'a loss needs a positive amount')
  .refine((r) => !!r.asset_ref || !!r.asset_class, 'give the affected asset (asset_ref) or its class (asset_class)');
export type LossRecord = z.infer<typeof LossRecord>;

export const IngestRequest = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('vulnerability'), entity_id: z.string().uuid(), source_system: z.string().trim().min(2).max(100),
    records: z.array(VulnerabilityRecord).max(5000), scanned_asset_refs: z.array(ref).max(20000).optional() }),
  z.object({ kind: z.literal('detection'), entity_id: z.string().uuid(), source_system: z.string().trim().min(2).max(100),
    records: z.array(DetectionRecord).max(5000) }),
  z.object({ kind: z.literal('inventory'), entity_id: z.string().uuid(), source_system: z.string().trim().min(2).max(100),
    records: z.array(InventoryRecord).max(5000) }),
  z.object({ kind: z.literal('loss'), entity_id: z.string().uuid(), source_system: z.string().trim().min(2).max(100),
    records: z.array(LossRecord).max(5000) }),
]);
export type IngestRequest = z.infer<typeof IngestRequest>;
