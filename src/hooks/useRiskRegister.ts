import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabase';
import { apiPost } from '@/lib/api';
import { useAuth } from '@/components/AuthProvider';
import type { AssetRisk, BucketPosterior } from '@/engine/modelA';
import type { IngestRequest } from '@/engine/ingestSchema';

export interface RiskRun {
  id: string; tenant_id: string; trigger: 'ingest' | 'manual' | 'schedule'; engine_version: string; model_version: string;
  params_version: string; crosswalk_version: string; iterations: number; seed: number; currency: 'USD' | 'EUR';
  p10: number; p50: number; p90: number; mean: number; confidence: 'high' | 'medium' | 'low'; open_findings: number;
  is_demo: boolean; created_at: string;
  results: {
    p95?: number; p99?: number; probNoLoss?: number; durationMs?: number;
    exceedance?: Array<{ loss: number; probability: number }>;
    buckets?: BucketPosterior[];
    entities?: Array<{ entity_id: string; p10: number; p50: number; p90: number; mean: number; buckets: number }>;
    assets?: Array<AssetRisk & { name: string }>;
    findings?: Array<{ id: string; asset_id: string; asset_name: string; cve: string | null; title: string | null; first_seen_at?: string;
      canonical_tier: string; control_outcome: 'failed' | 'held'; cvss: number | null; riskShare: number;
      exploit_basis?: 'scanner' | 'kev' | 'epss' | null; kev?: boolean; kev_ransomware?: boolean; epss?: number | null }>;
    customerLoss?: { incidents: number; bucketsUsing: number };
    externalLoss?: { source: string; license: string; attribution: string; sourceDate: string | null; priceYear: number; used: boolean;
      usdRate: number | null; profile: { industry: string | null; size: string | null } | null; bucketsUsing: number };
    exploitIntel?: { kevCatalog: string | null; epssDate: string | null; epssThreshold: number; kevFindings: number; epssFindings: number };
    failedFindings?: number; assetsTotal?: number; assetsScanned?: number; tefEvents?: number;
  };
}

export interface IngestSummary {
  kind: string; records: number; events: number; duplicates: number; assets_created: number; monitoring_only: number;
  unrecognised_severity: number; resolved: number; risk: { p50: number; p90: number; mean: number; currency: string } | null;
}

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}
const useTenantId = () => useAuth().currentTenant?.tenant_id ?? null;

export function useLatestRiskRun() {
  const t = useTenantId();
  return useQuery(['risk-run', t], async () =>
    (unwrap<RiskRun[]>(await getSupabase().from('risk_runs').select('*').eq('tenant_id', t)
      .order('created_at', { ascending: false }).limit(1)))[0] ?? null, { enabled: !!t });
}

export interface RiskRunSummary { id: string; created_at: string; mean: number; p50: number; p90: number; currency: 'USD' | 'EUR'; open_findings: number; trigger: string; params_version: string }

/** Headline results of past risk runs (no per-asset detail), oldest first. */
export function useRiskHistory(days = 180) {
  const t = useTenantId();
  return useQuery(['risk-history', t, days], async () => {
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const rows = unwrap<RiskRunSummary[]>(await getSupabase().from('risk_runs')
      .select('id,created_at,mean,p50,p90,currency,open_findings,trigger,params_version')
      .eq('tenant_id', t).gte('created_at', since).order('created_at', { ascending: false }).limit(500));
    return rows.map((r) => ({ ...r, mean: Number(r.mean), p50: Number(r.p50), p90: Number(r.p90) })).reverse();
  }, { enabled: !!t });
}

export function useRecomputeRisk() {
  const t = useTenantId();
  const qc = useQueryClient();
  return useMutation(() => apiPost<RiskRun>('/v1/risk-runs', { tenant_id: t }), {
    onSuccess: () => qc.invalidateQueries(['risk-run', t]),
  });
}

export function useIngest() {
  const t = useTenantId();
  const qc = useQueryClient();
  return useMutation((body: IngestRequest) => apiPost<IngestSummary>('/v1/ingest', body), {
    onSuccess: () => {
      for (const k of ['risk-run', 'events', 'assets', 'audit', 'loss-events']) qc.invalidateQueries([k, t]);
    },
  });
}

