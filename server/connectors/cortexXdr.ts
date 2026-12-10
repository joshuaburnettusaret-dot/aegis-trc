/**
 * Palo Alto Networks Cortex XDR - read-only adapter.
 *
 * Reads, with an API key whose role is read-only (e.g. Viewer / Investigator without response actions):
 *  - Endpoints: POST /public_api/v1/endpoints/get_endpoint                          (search; 100 per page)
 *  - Alerts:    POST /public_api/v2/alerts/get_alerts_multi_events                  (search; 100 per page; creation_time gte)
 *  - Vulnerability findings, where the tenant has the Cloud Posture Management add-on:
 *               POST /vulnerability-management/v1/vulnerability-finding/search      (page_size <= 10000, next_page_token;
 *               1,000 requests per 24 h). Unavailable -> alerts still sync.
 * Cortex public API calls are POST searches; none of the calls above changes data.
 * Auth: standard key (Authorization: key, x-xdr-auth-id: key id) or advanced key (sha256(key+nonce+timestamp)).
 * Docs: cortex-docs.paloaltonetworks.com (Cortex XDR REST API: incident management, endpoint management, vulnerability findings).
 */
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { aegisTagClass, alertsFrom, classFromOs, cveOrNull, cvssOrNull, edrControl, hostKey, HttpError, requestJson, str, vendorUrl, type AssetHintOut } from './http';

const LABEL = 'cortex-xdr';
const PAGE = 100;

const configSchema = z.object({
  api_url: z.string().trim().refine((u) => vendorUrl(u, ['paloaltonetworks.com']) && new URL(u).hostname.startsWith('api-'), 'the https://api-….paloaltonetworks.com API URL'),
  key_id: z.string().trim().regex(/^\d{1,10}$/, 'numeric key ID'),
  key_type: z.enum(['standard', 'advanced']),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ api_key: z.string().trim().min(20) });

export function cortexHeaders(config: Record<string, string>, apiKey: string, now = Date.now(), nonce = randomBytes(32).toString('hex')): Record<string, string> {
  if (config.key_type === 'advanced') {
    const ts = String(now);
    return { 'x-xdr-auth-id': config.key_id, 'x-xdr-timestamp': ts, 'x-xdr-nonce': nonce,
      authorization: createHash('sha256').update(apiKey + nonce + ts).digest('hex') };
  }
  return { 'x-xdr-auth-id': config.key_id, authorization: apiKey };
}

const call = <T>(ctx: PullContext, path: string, body: unknown) => requestJson<T>(ctx, LABEL, `${ctx.config.api_url.replace(/\/+$/, '')}${path}`, {
  method: 'POST', headers: { ...cortexHeaders(ctx.config, ctx.secret.api_key), 'content-type': 'application/json' }, body: JSON.stringify(body),
});

interface Endpoint { endpoint_id?: string; endpoint_name?: string; endpoint_type?: string; os_type?: string; os_version?: string; endpoint_status?: string; last_seen?: number; tags?: unknown }

export function endpointHint(e: Endpoint, now = Date.now()): AssetHintOut | null {
  if (!e.endpoint_name) return null;
  const tags = Array.isArray(e.tags) ? e.tags : [ ...(((e.tags as { server_tags?: unknown[] })?.server_tags) ?? []), ...(((e.tags as { endpoint_tags?: unknown[] })?.endpoint_tags) ?? []) ];
  return {
    asset_ref: hostKey(e.endpoint_name),
    asset_name: e.endpoint_name,
    asset_class: aegisTagClass(tags) ?? classFromOs(e.endpoint_type, e.os_type, e.os_version),
    control_tags: edrControl(e.last_seen, now, e.endpoint_status !== 'UNINSTALLED'),
  };
}

interface CortexAlert { alert_id?: string | number; severity?: string; name?: string; category?: string; source?: string; host_name?: string | string[]; detection_timestamp?: number; local_insert_ts?: number }

export function mapCortexAlert(a: CortexAlert, hints: Map<string, AssetHintOut>) {
  const host = Array.isArray(a.host_name) ? a.host_name[0] : a.host_name;
  const ts = a.detection_timestamp ?? a.local_insert_ts;
  if (!host || a.alert_id === undefined || !ts) return null;
  const ref = hostKey(host);
  const hint = hints.get(ref);
  return {
    asset_ref: ref, asset_name: hint?.asset_name ?? host,
    ...(hint ? { asset_class: hint.asset_class, control_tags: hint.control_tags } : {}),
    alert_id: String(a.alert_id),
    threat_signature: (a.name || a.category || 'unknown').slice(0, 300),
    native_severity: a.severity ?? null,
    detected_at: new Date(ts).toISOString(),
  };
}

interface CortexFinding { asset_id?: string; asset_name?: string; asset_category?: string; os_family?: string; cve_id?: string; cvss_score?: number; cvss_severity?: string;
  exploitable?: boolean; has_kev?: boolean; exploit_level?: string; last_observed?: number; package_name?: string; package_version?: string }

export function mapCortexFinding(f: CortexFinding, hints: Map<string, AssetHintOut>) {
  if (!f.asset_name || !f.cve_id) return null;
  const ref = hostKey(f.asset_name);
  const hint = hints.get(ref);
  return {
    asset_ref: ref, asset_name: hint?.asset_name ?? f.asset_name,
    ...(hint ? { asset_class: hint.asset_class, control_tags: hint.control_tags } : { asset_class: classFromOs(f.asset_category, f.os_family) }),
    finding_id: `${f.asset_id ?? ref}|${f.cve_id}|${f.package_name ?? ''}`.slice(0, 300),
    cve: cveOrNull(f.cve_id),
    title: [f.package_name, f.package_version].filter(Boolean).join(' ') || null,
    cvss: cvssOrNull(f.cvss_score),
    native_severity: str(f.cvss_severity) ?? null,
    exploit_available: f.exploitable === true || f.has_kev === true,
    status: 'open' as const,
    observed_at: f.last_observed ? new Date(f.last_observed).toISOString() : new Date().toISOString(),
  };
}

export const cortexXdr: Adapter = {
  kind: 'cortex-xdr',
  vendor: 'Palo Alto Networks',
  product: 'Cortex XDR',
  reads: ['endpoints and last check-in', 'alerts per host (all Cortex XDR sources)', 'vulnerability findings per asset, where the Cloud Posture Management add-on is licensed'],
  permissions: ['API key with a read-only role (no response or remediation actions)', 'Optional: vulnerability findings view permission'],
  fields: [
    { name: 'api_url', label: 'API URL', placeholder: 'https://api-yourtenant.xdr.eu.paloaltonetworks.com', help: 'Settings > Configurations > API Keys > Copy API URL.' },
    { name: 'key_type', label: 'Key type', options: [{ value: 'standard', label: 'Standard' }, { value: 'advanced', label: 'Advanced' }] },
    { name: 'key_id', label: 'API key ID', placeholder: '12' },
    { name: 'api_key', label: 'API key', secret: true },
    { name: 'alert_days', label: 'Days of alert history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    await call(ctx, '/public_api/v1/endpoints/get_endpoint', { request_data: { search_from: 0, search_to: 1 } });
    await call(ctx, '/public_api/v2/alerts/get_alerts_multi_events', { request_data: { search_from: 0, search_to: 1 } });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const now = Date.now();
    const hints = new Map<string, AssetHintOut>();
    for (let from = 0; from < 1_000_000; from += PAGE) {
      const body: { reply?: { endpoints?: Endpoint[]; total_count?: number } } =
        await call(ctx, '/public_api/v1/endpoints/get_endpoint', { request_data: { search_from: from, search_to: from + PAGE } });
      const list = body.reply?.endpoints ?? [];
      for (const e of list) { const h = endpointHint(e, now); if (h) hints.set(h.asset_ref, h); }
      if (list.length < PAGE || (body.reply?.total_count !== undefined && from + PAGE >= body.reply.total_count)) break;
    }
    const managed = [...hints.keys()];

    let token: string | undefined;
    let first = true;
    try {
      do {
        const body: { reply?: { data?: CortexFinding[]; next_page_token?: string } } = await call(ctx, '/vulnerability-management/v1/vulnerability-finding/search',
          { request_data: { page_size: 5000, ...(token ? { next_page_token: token } : {}) } });
        const records = (body.reply?.data ?? []).map((f) => mapCortexFinding(f, hints)).filter((x): x is NonNullable<typeof x> => !!x);
        yield { kind: 'vulnerability', records, ...(first ? { scanned_asset_refs: managed } : {}), snapshot: true };
        first = false;
        token = body.reply?.next_page_token || undefined;
      } while (token);
    } catch (e) {
      if (!(e instanceof HttpError && [402, 403, 404].includes(e.status)) || !first) throw e;
      ctx.log(`cortex-xdr: vulnerability findings unavailable (${e.status}); syncing alerts only`);
    }

    const since = alertsFrom(ctx, now).getTime();
    for (let from = 0; from < 100_000; from += PAGE) {
      const body: { reply?: { alerts?: CortexAlert[]; total_count?: number } } = await call(ctx, '/public_api/v2/alerts/get_alerts_multi_events', {
        request_data: { filters: [{ field: 'creation_time', operator: 'gte', value: since }], search_from: from, search_to: from + PAGE, sort: { field: 'creation_time', keyword: 'asc' } },
      });
      const list = body.reply?.alerts ?? [];
      const records = list.map((a) => mapCortexAlert(a, hints)).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
      if (list.length < PAGE) break;
    }
  },
};
