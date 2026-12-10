import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabase';
import { apiPost } from '@/lib/api';
import { useAuth } from '@/components/AuthProvider';
import type { ModelParams } from '@/engine/modelA';

export interface ParamSetRow {
  id: string; tenant_id: string | null; version: string; params: ModelParams;
  status: 'working_default' | 'proposed' | 'approved' | 'rejected' | 'cancelled' | 'superseded';
  notes: string | null; based_on: string | null; created_by: string | null; created_at: string;
  decided_by: string | null; decided_at: string | null; decision_note: string | null;
}
export interface PendingProposal {
  id: string; tenant_id: string; tenant_name: string; version: string; based_on: string | null; notes: string | null;
  proposed_by_email: string | null; created_at: string; base_currency: 'USD' | 'EUR';
}
export interface RiskSummary { params_version: string; currency: 'USD' | 'EUR'; p10: number; p50: number; p90: number; mean: number; confidence: string }

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}
const useTenantId = () => useAuth().currentTenant?.tenant_id ?? null;

/** The tenant's parameter sets (newest first) plus the platform working default. */
export function useParamSets() {
  const t = useTenantId();
  return useQuery(['model-params', t], async () => {
    const rows = unwrap<ParamSetRow[]>(await getSupabase().from('model_parameters').select('*')
      .or(`tenant_id.eq.${t},tenant_id.is.null`).order('created_at', { ascending: false }).limit(100));
    const tenantRows = rows.filter((r) => r.tenant_id === t);
    const platform = rows.find((r) => r.tenant_id === null && r.status === 'working_default') ?? null;
    const active = tenantRows.find((r) => r.status === 'approved') ?? platform;
    const proposed = tenantRows.find((r) => r.status === 'proposed') ?? null;
    return { active, proposed, platform, history: tenantRows };
  }, { enabled: !!t });
}

function useInvalidate() {
  const qc = useQueryClient();
  const t = useTenantId();
  return () => {
    for (const k of ['model-params', 'risk-run', 'audit']) qc.invalidateQueries([k, t]);
    qc.invalidateQueries(['pending-param-proposals']);
  };
}

export function useProposeParams() {
  const t = useTenantId();
  const done = useInvalidate();
  return useMutation((a: { params: Omit<ModelParams, 'version'>; reason: string }) =>
    apiPost<ParamSetRow>('/v1/model-parameters', { tenant_id: t, params: a.params, reason: a.reason }), { onSuccess: done });
}

export function useDecideParams() {
  const done = useInvalidate();
  return useMutation((a: { id: string; approve: boolean; note?: string }) =>
    apiPost<{ ok: true; risk: { mean: number; p90: number; currency: 'USD' | 'EUR' } | null }>(
      `/v1/model-parameters/${a.id}/decide`, { approve: a.approve, note: a.note || undefined }), { onSuccess: done });
}

export function useCancelParams() {
  const done = useInvalidate();
  return useMutation(async (id: string) => unwrap(await getSupabase().rpc('cancel_model_parameters', { p_id: id })), { onSuccess: done });
}

export function usePreviewParams() {
  return useMutation((id: string) => apiPost<{ current: RiskSummary; proposed: RiskSummary }>(`/v1/model-parameters/${id}/preview`, {}));
}

/** Proposals waiting across all customer organisations (Aegis platform admins only). */
export function usePendingParamProposals(enabled: boolean) {
  return useQuery(['pending-param-proposals'], async () =>
    unwrap<PendingProposal[]>(await getSupabase().rpc('pending_parameter_proposals')), { enabled });
}

/** One parameter set by id (platform admins reviewing a proposal from another organisation). */
export function useParamSet(id: string | null) {
  return useQuery(['model-param-set', id], async () =>
    unwrap<ParamSetRow>(await getSupabase().from('model_parameters').select('*').eq('id', id!).single()), { enabled: !!id });
}

/** The set a proposal would replace: the organisation's approved set, else the platform working default. */
export function useBaseParamSet(p: ParamSetRow | null) {
  return useQuery(['model-param-base', p?.id], async () => {
    const rows = unwrap<ParamSetRow[]>(await getSupabase().from('model_parameters').select('*')
      .or(`and(tenant_id.eq.${p!.tenant_id},status.eq.approved),and(tenant_id.is.null,status.eq.working_default)`)
      .order('created_at', { ascending: false }));
    return rows.find((r) => r.tenant_id !== null) ?? rows[0] ?? null;
  }, { enabled: !!p?.tenant_id });
}
