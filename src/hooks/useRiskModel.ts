import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabase';
import { apiPost } from '@/lib/api';
import { useAuth } from '@/components/AuthProvider';
import type { FairInputs, Currency } from '@/engine/scenario';
import type { BucketResult } from '@/engine/fair';

export interface Scenario {
  id: string; tenant_id: string; entity_id: string; name: string; description: string | null;
  buckets: string[]; fair_inputs: Partial<FairInputs>; created_at: string; updated_at: string;
}

export interface RunDetail {
  id: string; scenario_id: string; engine_version: string; iterations: number; seed: number | null;
  currency: Currency; reporting_currency_at_run: Currency | null; fx_rate: number | null; fx_source: string | null;
  p10: number; p50: number; p90: number; mean: number | null; tier_source: string | null; is_demo: boolean;
  created_at: string; created_by: string | null;
  inputs_snapshot: { stored?: FairInputs; fx?: { from: Currency; to: Currency; rate: number; date: string; source: string } };
  results: {
    p95?: number; p99?: number; probNoLoss?: number; years?: number; durationMs?: number;
    exceedance?: Array<{ loss: number; probability: number }>;
    histogram?: Array<{ from: number; to: number; count: number }>;
    buckets?: BucketResult[];
  };
}

export interface CurrencyRequest {
  id: string; tenant_id: string; from_currency: Currency; to_currency: Currency; reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'; requested_by: string; requested_at: string;
  decided_by: string | null; decided_at: string | null; decision_note: string | null;
}

export interface PendingCurrencyRequest {
  id: string; tenant_id: string; tenant_name: string; from_currency: Currency; to_currency: Currency;
  reason: string; requested_by_email: string; requested_at: string;
}

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

const useTenantId = () => useAuth().currentTenant?.tenant_id ?? null;

export function useScenarios() {
  const tenantId = useTenantId();
  return useQuery(['scenarios', tenantId], async () =>
    unwrap<Scenario[]>(await getSupabase().from('scenarios').select('*').eq('tenant_id', tenantId).order('name')),
    { enabled: !!tenantId });
}

export function useCreateScenario() {
  const tenantId = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: { entity_id: string; name: string; buckets: string[]; fair_inputs: FairInputs }) =>
    unwrap<Scenario>(await getSupabase().from('scenarios').insert({ ...input, tenant_id: tenantId }).select().single()),
    { onSuccess: () => qc.invalidateQueries(['scenarios', tenantId]) });
}

export function useSaveScenarioInputs() {
  const tenantId = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: { id: string; fair_inputs: FairInputs }) =>
    unwrap(await getSupabase().from('scenarios')
      .update({ fair_inputs: input.fair_inputs, buckets: input.fair_inputs.buckets.map((b) => b.bucket) })
      .eq('id', input.id).select()),
    { onSuccess: () => qc.invalidateQueries(['scenarios', tenantId]) });
}

const RUN_COLUMNS = 'id,scenario_id,engine_version,iterations,seed,currency,reporting_currency_at_run,fx_rate,fx_source,'
  + 'p10,p50,p90,mean,tier_source,is_demo,created_at,created_by,inputs_snapshot,results';

export function useScenarioRuns(scenarioId: string | null) {
  const tenantId = useTenantId();
  return useQuery(['scenario-runs', tenantId, scenarioId], async () =>
    unwrap<RunDetail[]>(await getSupabase().from('simulation_runs').select(RUN_COLUMNS as '*')
      .eq('tenant_id', tenantId).eq('scenario_id', scenarioId).order('created_at', { ascending: false }).limit(20)),
    { enabled: !!tenantId && !!scenarioId });
}

export function useRunSimulation() {
  const tenantId = useTenantId();
  const qc = useQueryClient();
  return useMutation((input: { scenario_id: string; iterations: number; seed?: number }) =>
    apiPost<RunDetail>('/v1/simulations', input), {
    onSuccess: (run) => {
      qc.invalidateQueries(['scenario-runs', tenantId, run.scenario_id]);
      qc.invalidateQueries(['runs', tenantId]);
    },
  });
}

// ---- Reporting currency ----------------------------------------------------

export function useCurrencyRequests() {
  const tenantId = useTenantId();
  return useQuery(['currency-requests', tenantId], async () =>
    unwrap<CurrencyRequest[]>(await getSupabase().from('currency_change_requests').select('*')
      .eq('tenant_id', tenantId).order('requested_at', { ascending: false }).limit(20)),
    { enabled: !!tenantId });
}

function useCurrencyMutation<A>(fn: (tenantId: string, args: A) => Promise<unknown>) {
  const { currentTenant, refreshTenants } = useAuth();
  const qc = useQueryClient();
  return useMutation(async (args: A) => fn(currentTenant!.tenant_id, args), {
    onSuccess: async () => {
      await refreshTenants();
      qc.invalidateQueries(['currency-requests']);
      qc.invalidateQueries(['pending-currency-requests']);
      qc.invalidateQueries(['audit']);
    },
  });
}

const call = async (fn: string, args: Record<string, unknown>) => unwrap(await getSupabase().rpc(fn, args));

export const useSetReportingCurrency = () =>
  useCurrencyMutation((t, currency: Currency) => call('set_reporting_currency', { p_tenant: t, p_currency: currency }));
export const useCompleteRollout = () =>
  useCurrencyMutation((t, _: void) => call('complete_rollout', { p_tenant: t }));
export const useRequestCurrencyChange = () =>
  useCurrencyMutation((t, a: { currency: Currency; reason: string }) =>
    call('request_currency_change', { p_tenant: t, p_currency: a.currency, p_reason: a.reason }));
export const useDecideCurrencyChange = () =>
  useCurrencyMutation((_t, a: { id: string; approve: boolean; note?: string }) =>
    call('decide_currency_change', { p_request: a.id, p_approve: a.approve, p_note: a.note ?? null }));
export const useCancelCurrencyChange = () =>
  useCurrencyMutation((_t, id: string) => call('cancel_currency_change', { p_request: id }));

/** Pending requests across all customer organisations (Aegis platform admins only). */
export function usePendingCurrencyRequests(enabled: boolean) {
  return useQuery(['pending-currency-requests'], async () =>
    unwrap<PendingCurrencyRequest[]>(await getSupabase().rpc('pending_currency_requests')), { enabled });
}

export function useDecidePendingRequest() {
  const qc = useQueryClient();
  const { refreshTenants } = useAuth();
  return useMutation(async (a: { id: string; approve: boolean; note?: string }) =>
    call('decide_currency_change', { p_request: a.id, p_approve: a.approve, p_note: a.note ?? null }), {
    onSuccess: async () => {
      await refreshTenants();
      qc.invalidateQueries(['pending-currency-requests']);
      qc.invalidateQueries(['currency-requests']);
    },
  });
}
