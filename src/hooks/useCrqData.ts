import { apiPost } from '@/lib/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabase';
import { useAuth, TenantRole } from '@/components/AuthProvider';

export interface Entity { id: string; tenant_id: string; name: string; country: string | null; sector: string | null; created_at: string }
export interface Asset {
  id: string; tenant_id: string; entity_id: string; name: string; external_ref: string | null;
  asset_class: string; secondary_class: string | null; control_tags: string[]; primary_control: string;
  criticality: 'critical' | 'high' | 'medium' | 'low'; value_estimate: number | null;
  confidence_flag: 'high' | 'medium' | 'low'; assignment_source: string; last_seen_at: string | null; created_at: string;
}
export interface CanonicalEvent {
  id: string; entity_id: string; asset_id: string | null; event_type: 'TEF' | 'Vulnerability' | 'LossMagnitude' | 'CostActual';
  bucket_key: string; canonical_tier: 'Critical' | 'High' | 'Medium' | 'Low' | null; payload: Record<string, unknown>;
  confidence_flag: string; source_system: string; source_ref: string | null; occurred_at: string; is_demo: boolean;
}
export interface SimulationRun {
  id: string; scenario_id: string; engine_version: string; iterations: number; currency: 'USD' | 'EUR';
  p10: number; p50: number; p90: number; mean: number | null; tier_source: string | null; is_demo: boolean; created_at: string;
}
export interface AuditEvent { id: number; actor_id: string | null; action: string; target_type: string | null; target_id: string | null; details: Record<string, unknown>; created_at: string }
export interface RosterEntry {
  user_id: string; email: string; role: TenantRole; created_at: string; last_sign_in_at: string | null;
  mfa_enabled?: boolean; is_sso?: boolean; invite_pending?: boolean;
}
export interface InviteResult { outcome: 'added' | 'emailed' | 'link'; link?: string }
export interface TaxonomyItem { id: string; definition: string }

/** Reads every row in pages of 1,000 (the database API returns at most that many per request). */
async function fetchAllPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, max = 100_000) {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const rows = unwrap<T[]>(await page(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

function useTenantId() {
  return useAuth().currentTenant?.tenant_id ?? null;
}

export function useEntities() {
  const tenantId = useTenantId();
  return useQuery(['entities', tenantId], async () =>
    unwrap<Entity[]>(await getSupabase().from('entities').select('*').eq('tenant_id', tenantId).order('name')),
    { enabled: !!tenantId });
}

export function useAssets() {
  const tenantId = useTenantId();
  return useQuery(['assets', tenantId], async () =>
    fetchAllPages<Asset>((from, to) => getSupabase().from('assets').select('*').eq('tenant_id', tenantId!).order('name').order('id').range(from, to)),
    { enabled: !!tenantId });
}

export function useEvents(limit = 200) {
  const tenantId = useTenantId();
  return useQuery(['events', tenantId, limit], async () =>
    unwrap<CanonicalEvent[]>(await getSupabase().from('canonical_events').select('*')
      .eq('tenant_id', tenantId).order('occurred_at', { ascending: false }).limit(limit)),
    { enabled: !!tenantId });
}

export function useSimulationRuns(limit = 20) {
  const tenantId = useTenantId();
  return useQuery(['runs', tenantId, limit], async () =>
    unwrap<SimulationRun[]>(await getSupabase().from('simulation_runs')
      .select('id,scenario_id,engine_version,iterations,currency,p10,p50,p90,mean,tier_source,is_demo,created_at')
      .eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(limit)),
    { enabled: !!tenantId });
}

export function useAuditEvents(limit = 200) {
  const tenantId = useTenantId();
  return useQuery(['audit', tenantId, limit], async () =>
    unwrap<AuditEvent[]>(await getSupabase().from('audit_events').select('*')
      .eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(limit)),
    { enabled: !!tenantId });
}

export function useRoster() {
  const tenantId = useTenantId();
  return useQuery(['roster', tenantId], async () =>
    unwrap<RosterEntry[]>(await getSupabase().rpc('tenant_roster', { p_tenant: tenantId })),
    { enabled: !!tenantId });
}

export function useTaxonomies() {
  return useQuery(['taxonomies'], async () => {
    const sb = getSupabase();
    const [a, c] = await Promise.all([
      sb.from('asset_classes').select('id,definition').order('precedence'),
      sb.from('control_classes').select('id,definition').order('weakness'),
    ]);
    return { assetClasses: unwrap<TaxonomyItem[]>(a), controlClasses: unwrap<TaxonomyItem[]>(c) };
  }, { staleTime: Infinity });
}

export function useCreateAsset() {
  const tenantId = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: Pick<Asset, 'entity_id' | 'name' | 'asset_class' | 'control_tags' | 'criticality'> & { value_estimate?: number | null }) =>
    unwrap(await getSupabase().from('assets').insert({ ...input, tenant_id: tenantId, assignment_source: 'manual', confidence_flag: 'high' }).select().single()),
    { onSuccess: () => qc.invalidateQueries(['assets', tenantId]) });
}

export function useCreateEntity() {
  const tenantId = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: { name: string; country?: string | null; sector?: string | null }) =>
    unwrap(await getSupabase().from('entities').insert({ ...input, tenant_id: tenantId }).select().single()),
    { onSuccess: () => qc.invalidateQueries(['entities', tenantId]) });
}

export function useAddMember() {
  const tenantId = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: { email: string; role: TenantRole }) =>
    unwrap(await getSupabase().rpc('add_member_by_email', { p_tenant: tenantId, p_email: input.email, p_role: input.role })),
    { onSuccess: () => qc.invalidateQueries(['roster', tenantId]) });
}

/** Invites by email: emailed when a mail server is set up, otherwise a link for the admin to pass on. */
export function useInviteMember() {
  const tenantId = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: { email: string; role: TenantRole }) =>
    apiPost<InviteResult>('/v1/invitations', { tenant_id: tenantId, email: input.email, role: input.role }),
    { onSuccess: () => qc.invalidateQueries(['roster', tenantId]) });
}

export function useUpdateMemberRole() {
  const tenantId = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (input: { userId: string; role: TenantRole }) =>
    unwrap(await getSupabase().from('tenant_members').update({ role: input.role })
      .eq('tenant_id', tenantId).eq('user_id', input.userId).select()),
    { onSuccess: () => qc.invalidateQueries(['roster', tenantId]) });
}

export function useRemoveMember() {
  const tenantId = useTenantId();
  const qc = useQueryClient();
  return useMutation(async (userId: string) =>
    unwrap(await getSupabase().from('tenant_members').delete().eq('tenant_id', tenantId).eq('user_id', userId).select()),
    { onSuccess: () => qc.invalidateQueries(['roster', tenantId]) });
}

export function formatMoney(value: number | null | undefined, currency: 'USD' | 'EUR' = 'USD') {
  if (value == null) return '—';
  return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
}
