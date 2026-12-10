import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabase';
import { apiPost } from '@/lib/api';
import { useAuth } from '@/components/AuthProvider';
import type { CostComponent, CostItemResult, EstimateItem } from '@/engine/costing';

export interface CostLine {
  id: string; tenant_id: string; entity_id: string | null; component: CostComponent; name: string; unit: string;
  currency: 'USD' | 'EUR'; quote_low: number; quote_high: number; quote_source: string; notes: string | null;
  is_demo: boolean; created_at: string;
}
export interface CostActual {
  id: string; cost_line_id: string; unit_cost: number; quantity: number; currency: 'USD' | 'EUR';
  incurred_on: string; document_type: 'invoice' | 'sow' | 'contract' | 'other'; source_ref: string; created_at: string;
}
export interface CostEstimate {
  id: string; tenant_id: string; entity_id: string; name: string; description: string | null;
  items: EstimateItem[]; created_at: string; updated_at: string;
}
export interface CostRun {
  id: string; estimate_id: string; engine_version: string; iterations: number; seed: number | null; currency: 'USD' | 'EUR';
  fx: Array<{ from: string; to: string; rate: number; date: string; source: string }>;
  p10: number; p50: number; p90: number; mean: number | null; basis: string; is_demo: boolean; created_at: string;
  results: {
    p95?: number; durationMs?: number; byComponent?: Record<CostComponent, number>; items?: CostItemResult[];
    evidence?: Array<{ cost_line_id: string; actuals: number; basis?: 'calibrated' | 'vendor_quote';
      quote?: { low: number; high: number }; posterior?: { low: number; high: number } | null }>;
    modelB?: { version: string; minActuals: number; quotePriorStrength: number };
  };
}

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}
const useTenantId = () => useAuth().currentTenant?.tenant_id ?? null;

export function useCostLines() {
  const t = useTenantId();
  return useQuery(['cost-lines', t], async () =>
    unwrap<CostLine[]>(await getSupabase().from('cost_lines').select('*').eq('tenant_id', t).order('name')), { enabled: !!t });
}

export function useCostActuals() {
  const t = useTenantId();
  return useQuery(['cost-actuals', t], async () =>
    unwrap<CostActual[]>(await getSupabase().from('cost_actuals').select('*').eq('tenant_id', t)
      .order('incurred_on', { ascending: false }).limit(1000)), { enabled: !!t });
}

export function useCreateCostLine() {
  const t = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: Omit<CostLine, 'id' | 'tenant_id' | 'is_demo' | 'created_at' | 'notes' | 'entity_id'> & { entity_id?: string | null }) =>
    unwrap(await getSupabase().from('cost_lines').insert({ ...input, tenant_id: t }).select().single()),
    { onSuccess: () => qc.invalidateQueries(['cost-lines', t]) });
}

export function useRecordActual() {
  const t = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: Omit<CostActual, 'id' | 'created_at'>) =>
    unwrap(await getSupabase().from('cost_actuals').insert({ ...input, tenant_id: t }).select().single()),
    { onSuccess: () => qc.invalidateQueries(['cost-actuals', t]) });
}

export function useCostEstimates() {
  const t = useTenantId();
  return useQuery(['cost-estimates', t], async () =>
    unwrap<CostEstimate[]>(await getSupabase().from('cost_estimates').select('*').eq('tenant_id', t).order('name')), { enabled: !!t });
}

export function useCreateEstimate() {
  const t = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: { entity_id: string; name: string; items: EstimateItem[] }) =>
    unwrap<CostEstimate>(await getSupabase().from('cost_estimates').insert({ ...input, tenant_id: t }).select().single()),
    { onSuccess: () => qc.invalidateQueries(['cost-estimates', t]) });
}

export function useSaveEstimateItems() {
  const t = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: { id: string; items: EstimateItem[] }) =>
    unwrap(await getSupabase().from('cost_estimates').update({ items: input.items }).eq('id', input.id).select()),
    { onSuccess: () => qc.invalidateQueries(['cost-estimates', t]) });
}

export function useCostRuns(estimateId: string | null) {
  const t = useTenantId();
  return useQuery(['cost-runs', t, estimateId], async () =>
    unwrap<CostRun[]>(await getSupabase().from('cost_estimate_runs')
      .select('id,estimate_id,engine_version,iterations,seed,currency,fx,p10,p50,p90,mean,basis,is_demo,created_at,results')
      .eq('tenant_id', t).eq('estimate_id', estimateId).order('created_at', { ascending: false }).limit(20)),
    { enabled: !!t && !!estimateId });
}

export function useRunCostEstimate() {
  const t = useTenantId();
  const qc = useQueryClient();
  return useMutation((input: { estimate_id: string; iterations: number }) => apiPost<CostRun>('/v1/cost-runs', input), {
    onSuccess: (run) => qc.invalidateQueries(['cost-runs', t, run.estimate_id]),
  });
}
