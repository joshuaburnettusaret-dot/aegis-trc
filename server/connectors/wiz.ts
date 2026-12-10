/**
 * Wiz (CNAPP) - read-only adapter.
 *
 * Reads vulnerability findings with a GraphQL query (read only) on the tenant's API endpoint:
 *   POST https://api.{region}.app.wiz.io/graphql   query vulnerabilityFindings(first, after, filterBy)
 * Token: POST https://auth.app.wiz.io/oauth/token (client_credentials, audience wiz-api).
 * Service account scope: read:vulnerabilities only. Docs: Wiz API (tenant docs), vulnerabilityFindings.
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { cveOrNull, cvssOrNull, DAY_MS, requestJson, str, vendorUrl } from './http';

const LABEL = 'wiz';
const configSchema = z.object({
  api_endpoint: z.string().trim().refine((u) => vendorUrl(u, ['app.wiz.io', 'app.wiz.us']) && new URL(u).pathname === '/graphql', 'your Wiz API endpoint, e.g. https://api.eu1.app.wiz.io/graphql'),
});
const secretSchema = z.object({ client_id: z.string().trim().min(10), client_secret: z.string().min(10) });

export const WIZ_QUERY = `query AegisVulnerabilityFindings($first: Int, $after: String, $filterBy: VulnerabilityFindingFilters) {
  vulnerabilityFindings(first: $first, after: $after, filterBy: $filterBy) {
    nodes { id name status vendorSeverity score hasExploit hasCisaKevExploit firstDetectedAt lastDetectedAt resolvedAt detailedName version
      vulnerableAsset { ... on VulnerableAssetBase { id type name providerUniqueId } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

interface WizNode { id: string; name?: string; status?: string; vendorSeverity?: string; score?: number; hasExploit?: boolean; hasCisaKevExploit?: boolean;
  lastDetectedAt?: string; resolvedAt?: string; detailedName?: string; version?: string; vulnerableAsset?: { id?: string; type?: string; name?: string } }

const wizClass = (t?: string) => /VIRTUAL_MACHINE|CONTAINER|SERVERLESS|POD|KUBERNETES/i.test(t ?? '') ? 'CLOUD_WORKLOAD'
  : /DATABASE|BUCKET|STORAGE/i.test(t ?? '') ? 'DATA_STORE' : 'CLOUD_WORKLOAD';

export function mapWiz(n: WizNode) {
  const a = n.vulnerableAsset;
  if (!n.id || !a?.id) return null;
  const resolved = /RESOLVED|REJECTED/i.test(n.status ?? '');
  return {
    asset_ref: a.id, asset_name: str(a.name) ?? a.id, asset_class: wizClass(a.type),
    finding_id: n.id, cve: cveOrNull(n.name),
    title: [n.detailedName, n.version].filter(Boolean).join(' ').slice(0, 300) || null,
    cvss: cvssOrNull(n.score), native_severity: str(n.vendorSeverity) ?? null,
    exploit_available: n.hasExploit === true || n.hasCisaKevExploit === true,
    status: resolved ? 'resolved' : 'open',
    observed_at: (resolved ? n.resolvedAt : n.lastDetectedAt) ?? new Date().toISOString(),
  };
}

async function token(ctx: PullContext) {
  const res = await ctx.fetch('https://auth.app.wiz.io/oauth/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', audience: 'wiz-api', client_id: ctx.secret.client_id, client_secret: ctx.secret.client_secret }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`Wiz sign-in failed (${res.status})`);
  return body.access_token as string;
}

async function query(ctx: PullContext, t: string, variables: Record<string, unknown>) {
  const body: { data?: { vulnerabilityFindings?: { nodes?: WizNode[]; pageInfo?: { hasNextPage?: boolean; endCursor?: string } } }; errors?: Array<{ message?: string }> } =
    await requestJson(ctx, LABEL, ctx.config.api_endpoint, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: WIZ_QUERY, variables }) });
  if (body.errors?.length) throw new Error(`wiz query failed: ${body.errors[0].message ?? 'unknown'}`.slice(0, 300));
  return body.data?.vulnerabilityFindings;
}

export const wiz: Adapter = {
  kind: 'wiz',
  vendor: 'Wiz',
  product: 'Cloud Security Platform',
  reads: ['vulnerability findings per cloud workload (CVE, score, exploit and CISA KEV flags, open/resolved)'],
  permissions: ['Service account (Custom Integration, GraphQL API) with only the read:vulnerabilities scope'],
  fields: [
    { name: 'api_endpoint', label: 'API endpoint URL', placeholder: 'https://api.eu1.app.wiz.io/graphql', help: 'User settings > Tenant shows your API endpoint.' },
    { name: 'client_id', label: 'Client ID', secret: true },
    { name: 'client_secret', label: 'Client secret', secret: true },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    await query(ctx, await token(ctx), { first: 1 });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const t = await token(ctx);
    const delta = ctx.since && Date.now() - ctx.since.getTime() < 7 * DAY_MS;
    const filterBy = delta
      ? { updatedAt: { after: new Date(ctx.since!.getTime() - 3600_000).toISOString() } }
      : { status: ['OPEN', 'IN_PROGRESS'] };
    let after: string | undefined;
    let first = true;
    for (let guard = 0; guard < 20_000; guard++) {
      const conn = await query(ctx, t, { first: 500, after: after ?? null, filterBy });
      const records = (conn?.nodes ?? []).map(mapWiz).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length || first) yield { kind: 'vulnerability', records, ...(delta ? {} : { snapshot: true }) };
      first = false;
      after = conn?.pageInfo?.hasNextPage ? conn.pageInfo.endCursor : undefined;
      if (!after) break;
    }
  },
};
