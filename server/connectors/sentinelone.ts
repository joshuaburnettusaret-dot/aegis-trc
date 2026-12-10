/**
 * SentinelOne Singularity - read-only adapter.
 *
 * Reads, with a service-user API token whose role is Viewer (plus Security Posture Management: View for vulnerabilities):
 *  - Agents:          GET  /web/api/v2.1/agents                                     (cursor paging, limit <= 1000)
 *  - Threats:         GET  /web/api/v2.1/threats?createdAt__gte=...                 (cursor paging)
 *  - Vulnerabilities: POST /web/api/v2.1/xspm/findings/vulnerabilities/graphql      (a GraphQL query; read only)
 *    If the tenant has no vulnerability-management licence or the token lacks the permission, threats still sync.
 * Assets are keyed by host name (agents, threats and vulnerability findings share it).
 * Threats carry no severity; the adapter maps confidence "malicious" to High and "suspicious" to Medium (crosswalk input).
 * Docs: SentinelOne API docs (console /api-doc), purple-mcp xSPM vulnerability queries.
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { aegisTagClass, alertsFrom, classFromOs, cveOrNull, cvssOrNull, edrControl, hostKey, HttpError, requestJson, str, vendorUrl, type AssetHintOut } from './http';

const LABEL = 'sentinelone';
const API = '/web/api/v2.1';

const configSchema = z.object({
  console_url: z.string().trim().refine((u) => vendorUrl(u, ['sentinelone.net']), 'a https://….sentinelone.net console URL'),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ api_token: z.string().trim().min(20) });

const base = (ctx: PullContext) => ctx.config.console_url.replace(/\/+$/, '');
const auth = (ctx: PullContext) => ({ authorization: `ApiToken ${ctx.secret.api_token}` });

interface Agent { id: string; uuid?: string; computerName?: string; osType?: string; osName?: string; machineType?: string; lastActiveDate?: string; isActive?: boolean; isDecommissioned?: boolean; tags?: unknown }

export function agentHint(a: Agent, now = Date.now()): AssetHintOut | null {
  if (!a.computerName || a.isDecommissioned) return null;
  const tags = Array.isArray(a.tags) ? a.tags : Array.isArray((a.tags as { sentinelone?: unknown[] })?.sentinelone) ? (a.tags as { sentinelone: unknown[] }).sentinelone : [];
  return {
    asset_ref: hostKey(a.computerName),
    asset_name: a.computerName,
    asset_class: aegisTagClass(tags) ?? classFromOs(a.machineType, a.osName, a.osType),
    control_tags: edrControl(a.lastActiveDate, now),
  };
}

interface Threat { id: string; threatInfo?: { threatName?: string; confidenceLevel?: string; classification?: string; createdAt?: string }; agentRealtimeInfo?: { agentComputerName?: string } }

export function mapThreat(t: Threat, hints: Map<string, AssetHintOut>) {
  const host = t.agentRealtimeInfo?.agentComputerName;
  const at = t.threatInfo?.createdAt;
  if (!host || !at || !t.id) return null;
  const ref = hostKey(host);
  const hint = hints.get(ref);
  const conf = (t.threatInfo?.confidenceLevel ?? '').toLowerCase();
  return {
    asset_ref: ref, asset_name: hint?.asset_name ?? host,
    ...(hint ? { asset_class: hint.asset_class, control_tags: hint.control_tags } : {}),
    alert_id: t.id,
    threat_signature: (t.threatInfo?.threatName || t.threatInfo?.classification || 'unknown').slice(0, 300),
    native_severity: conf === 'malicious' ? 'High' : conf === 'suspicious' ? 'Medium' : 'Low',
    detected_at: at,
  };
}

export const VULN_QUERY = `query AegisVulnerabilities($first: Int!, $after: String) {
  vulnerabilities(first: $first, after: $after) {
    edges { node { id status severity detectedAt lastSeenAt
      cve { id nvdBaseScore exploitedInTheWild exploitMaturity }
      asset { id name }
      software { name version vendor } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

interface VulnNode {
  id: string; status?: string; severity?: string; detectedAt?: string; lastSeenAt?: string;
  cve?: { id?: string; nvdBaseScore?: number; exploitedInTheWild?: boolean; exploitMaturity?: string };
  asset?: { id?: string; name?: string }; software?: { name?: string; version?: string; vendor?: string };
}

export function mapS1Vuln(v: VulnNode, hints: Map<string, AssetHintOut>) {
  const host = v.asset?.name;
  if (!host || !v.id) return null;
  const ref = hostKey(host);
  const hint = hints.get(ref);
  const maturity = (v.cve?.exploitMaturity ?? '').toLowerCase();
  return {
    asset_ref: ref, asset_name: hint?.asset_name ?? host,
    ...(hint ? { asset_class: hint.asset_class, control_tags: hint.control_tags } : {}),
    finding_id: v.id.slice(0, 300),
    cve: cveOrNull(v.cve?.id),
    title: [v.software?.vendor, v.software?.name, v.software?.version].filter(Boolean).join(' ').slice(0, 300) || null,
    cvss: cvssOrNull(v.cve?.nvdBaseScore),
    native_severity: str(v.severity) ?? null,
    exploit_available: v.cve?.exploitedInTheWild === true || /(poc|proof|functional|high|weaponi[sz]ed|attacked)/.test(maturity),
    status: /resolved|closed|fixed|remediated/i.test(v.status ?? '') ? 'resolved' : 'open',
    observed_at: v.lastSeenAt ?? v.detectedAt ?? new Date().toISOString(),
  };
}

async function* cursorPages<T>(ctx: PullContext, path: string): AsyncGenerator<T[]> {
  let cursor: string | undefined;
  do {
    const sep = path.includes('?') ? '&' : '?';
    const body: { data?: T[]; pagination?: { nextCursor?: string | null } } =
      await requestJson(ctx, LABEL, `${base(ctx)}${API}${path}${sep}limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: auth(ctx) });
    yield body.data ?? [];
    cursor = body.pagination?.nextCursor ?? undefined;
  } while (cursor);
}

export const sentinelOne: Adapter = {
  kind: 'sentinelone',
  vendor: 'SentinelOne',
  product: 'Singularity (EDR/XDR)',
  reads: ['agents and last check-in', 'threats per endpoint', 'application vulnerabilities per endpoint (CVE, CVSS, exploited in the wild), where licensed'],
  permissions: ['Service user with the Viewer role, scoped to the account or site', 'Security Posture Management: View (only for vulnerability data)'],
  fields: [
    { name: 'console_url', label: 'Console URL', placeholder: 'https://your-tenant.sentinelone.net' },
    { name: 'api_token', label: 'Service user API token', secret: true, help: 'Settings > Users > Service Users; role Viewer.' },
    { name: 'alert_days', label: 'Days of threat history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    await requestJson(ctx, LABEL, `${base(ctx)}${API}/agents?limit=1`, { headers: auth(ctx) });
    await requestJson(ctx, LABEL, `${base(ctx)}${API}/threats?limit=1`, { headers: auth(ctx) });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const now = Date.now();
    const hints = new Map<string, AssetHintOut>();
    for await (const page of cursorPages<Agent>(ctx, '/agents?isDecommissioned=false')) {
      for (const a of page) { const h = agentHint(a, now); if (h) hints.set(h.asset_ref, h); }
    }
    const managed = [...hints.keys()];

    let after: string | null = null;
    let first = true;
    try {
      do {
        const body: { data?: { vulnerabilities?: { edges?: Array<{ node: VulnNode }>; pageInfo?: { hasNextPage?: boolean; endCursor?: string } } }; errors?: Array<{ message?: string }> } =
          await requestJson(ctx, LABEL, `${base(ctx)}${API}/xspm/findings/vulnerabilities/graphql`, {
            method: 'POST', headers: { ...auth(ctx), 'content-type': 'application/json' },
            body: JSON.stringify({ query: VULN_QUERY, variables: { first: 100, ...(after ? { after } : {}) } }),
          });
        if (body.errors?.length) throw new Error(`vulnerability query failed: ${body.errors[0].message ?? 'unknown'}`.slice(0, 300));
        const conn = body.data?.vulnerabilities;
        const records = (conn?.edges ?? []).map((e) => mapS1Vuln(e.node, hints)).filter((x): x is NonNullable<typeof x> => !!x);
        yield { kind: 'vulnerability', records, ...(first ? { scanned_asset_refs: managed } : {}), snapshot: true };
        first = false;
        after = conn?.pageInfo?.hasNextPage ? conn.pageInfo.endCursor ?? null : null;
      } while (after);
    } catch (e) {
      // Not licensed / not permitted: keep threats flowing; a partial vulnerability pull is not treated as a snapshot.
      if (!(e instanceof HttpError && [403, 404].includes(e.status)) || !first) throw e;
      ctx.log(`sentinelone: vulnerability data unavailable (${e.status}); syncing threats only`);
    }

    const from = alertsFrom(ctx, now).toISOString();
    for await (const page of cursorPages<Threat>(ctx, `/threats?createdAt__gte=${encodeURIComponent(from)}&sortBy=createdAt&sortOrder=asc`)) {
      const records = page.map((t) => mapThreat(t, hints)).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
    }
  },
};
