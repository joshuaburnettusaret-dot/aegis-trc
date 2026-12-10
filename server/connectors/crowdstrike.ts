/**
 * CrowdStrike Falcon (Insight EDR + Spotlight) - read-only adapter.
 *
 * Reads, with an API client that has only these scopes: Hosts: Read, Vulnerabilities: Read, Alerts: Read.
 *  - Hosts:            GET  /devices/combined/devices/v1               (limit <= 10000, offset paging)
 *  - Vulnerabilities:  GET  /spotlight/combined/vulnerabilities/v1     (FQL filter required, limit <= 5000, `after` paging)
 *  - Alerts:           POST /alerts/combined/alerts/v1                 (a search; body carries filter/limit <= 1000/after)
 * Token: POST /oauth2/token (client credentials). Docs: developer.crowdstrike.com/api-reference/collections/{hosts,spotlight,alerts}
 * Spotlight cve.exploit_status: 0 unproven, 30 available, 60 easily accessible, 90 actively used.
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { aegisTagClass, alertsFrom, classFromOs, cveOrNull, cvssOrNull, DAY_MS, edrControl, num, requestJson, str, type AssetHintOut } from './http';

export const FALCON_CLOUDS: Record<string, string> = {
  'us-1': 'https://api.crowdstrike.com',
  'us-2': 'https://api.us-2.crowdstrike.com',
  'eu-1': 'https://api.eu-1.crowdstrike.com',
  'us-gov-1': 'https://api.laggar.gcw.crowdstrike.com',
};
const LABEL = 'crowdstrike';

const configSchema = z.object({
  cloud: z.enum(['us-1', 'us-2', 'eu-1', 'us-gov-1']),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ client_id: z.string().trim().min(8), client_secret: z.string().min(8) });

async function token(ctx: PullContext, base: string) {
  const res = await ctx.fetch(`${base}/oauth2/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ client_id: ctx.secret.client_id, client_secret: ctx.secret.client_secret }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`CrowdStrike sign-in failed (${res.status})`);
  return body.access_token as string;
}

interface Host { device_id: string; hostname?: string; platform_name?: string; os_version?: string; product_type_desc?: string; last_seen?: string; tags?: string[] }

export function hostHint(h: Host, now = Date.now()): AssetHintOut {
  return {
    asset_ref: h.device_id,
    asset_name: h.hostname || h.device_id,
    asset_class: aegisTagClass(h.tags) ?? classFromOs(h.product_type_desc, h.platform_name, h.os_version),
    control_tags: edrControl(h.last_seen, now),
  };
}

interface SpotlightVuln {
  id: string; aid?: string; status?: string; created_timestamp?: string; updated_timestamp?: string;
  cve?: { id?: string; base_score?: number; severity?: string; exploit_status?: number; is_cisa_kev?: boolean };
  host_info?: { hostname?: string; platform_name?: string; product_type_desc?: string };
  apps?: Array<{ product_name_version?: string }>;
}

export function mapSpotlight(v: SpotlightVuln, hints: Map<string, AssetHintOut>) {
  if (!v.aid || !v.id) return null;
  const hint = hints.get(v.aid);
  const exploit = num(v.cve?.exploit_status) ?? 0;
  return {
    asset_ref: v.aid,
    asset_name: hint?.asset_name ?? v.host_info?.hostname ?? v.aid,
    ...(hint ? { asset_class: hint.asset_class, control_tags: hint.control_tags }
      : { asset_class: classFromOs(v.host_info?.product_type_desc, v.host_info?.platform_name) }),
    finding_id: v.id.slice(0, 300),
    cve: cveOrNull(v.cve?.id),
    title: (v.apps ?? []).map((a) => a.product_name_version).filter(Boolean).join(', ').slice(0, 300) || null,
    cvss: cvssOrNull(v.cve?.base_score),
    native_severity: str(v.cve?.severity) ?? null,
    exploit_available: exploit >= 30 || v.cve?.is_cisa_kev === true,
    status: v.status === 'closed' || v.status === 'expired' ? 'resolved' : 'open',
    observed_at: v.updated_timestamp ?? v.created_timestamp ?? new Date().toISOString(),
  };
}

interface FalconAlert {
  composite_id?: string; id?: string; severity_name?: string; severity?: number; created_timestamp?: string;
  pattern_id?: number | string; name?: string; display_name?: string; device?: { device_id?: string; hostname?: string };
}

export function mapFalconAlert(a: FalconAlert, hints: Map<string, AssetHintOut>) {
  const dev = a.device?.device_id;
  const id = a.composite_id ?? a.id;
  if (!dev || !id || !a.created_timestamp) return null;
  const hint = hints.get(dev);
  return {
    asset_ref: dev,
    asset_name: hint?.asset_name ?? a.device?.hostname ?? dev,
    ...(hint ? { asset_class: hint.asset_class, control_tags: hint.control_tags } : {}),
    alert_id: id.slice(0, 300),
    threat_signature: String(a.pattern_id ?? a.name ?? a.display_name ?? 'unknown').slice(0, 300),
    native_severity: a.severity_name ?? null,
    detected_at: a.created_timestamp,
  };
}

const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

export const crowdstrike: Adapter = {
  kind: 'crowdstrike-falcon',
  vendor: 'CrowdStrike',
  product: 'Falcon (Insight EDR + Spotlight)',
  reads: ['hosts and sensor check-in', 'Spotlight vulnerabilities per host (CVE, CVSS, exploit status, CISA KEV)', 'Falcon alerts per host'],
  permissions: ['API client scope Hosts: Read', 'API client scope Vulnerabilities: Read', 'API client scope Alerts: Read'],
  fields: [
    { name: 'cloud', label: 'Falcon cloud', options: Object.keys(FALCON_CLOUDS).map((c) => ({ value: c, label: c.toUpperCase() })) },
    { name: 'client_id', label: 'API client ID', secret: true, help: 'Support and resources > API clients and keys; tick only the Read scopes above.' },
    { name: 'client_secret', label: 'API client secret', secret: true },
    { name: 'alert_days', label: 'Days of alert history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    const base = FALCON_CLOUDS[ctx.config.cloud];
    const h = bearer(await token(ctx, base));
    await requestJson(ctx, LABEL, `${base}/devices/combined/devices/v1?limit=1`, { headers: h });
    await requestJson(ctx, LABEL, `${base}/spotlight/combined/vulnerabilities/v1?limit=1&filter=${encodeURIComponent("status:'open'")}`, { headers: h });
    await requestJson(ctx, LABEL, `${base}/alerts/combined/alerts/v1`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ limit: 1 }) });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const base = FALCON_CLOUDS[ctx.config.cloud];
    const now = Date.now();
    const h = bearer(await token(ctx, base));

    const hints = new Map<string, AssetHintOut>();
    for (let offset: string | number | undefined = 0, guard = 0; offset !== undefined && guard < 1000; guard++) {
      const body: { resources?: Host[]; meta?: { pagination?: { offset?: number | string; next?: string; total?: number; limit?: number } } } =
        await requestJson(ctx, LABEL, `${base}/devices/combined/devices/v1?limit=5000&sort=device_id.asc${offset ? `&offset=${encodeURIComponent(String(offset))}` : ''}`, { headers: h });
      for (const d of body.resources ?? []) if (d.device_id) hints.set(d.device_id, hostHint(d, now));
      const p = body.meta?.pagination;
      const got = (body.resources ?? []).length;
      if (!got) offset = undefined;
      else if (p?.next) offset = p.next;
      else if (typeof p?.offset === 'number' && typeof p?.total === 'number' && p.offset + got < p.total) offset = p.offset + got;
      else offset = undefined;
    }
    const managed = [...hints.keys()];

    // Full open snapshot unless the last sync is recent; then only changes (incl. closures) since it.
    const delta = ctx.since && now - ctx.since.getTime() < 2 * DAY_MS;
    const filter = delta ? `updated_timestamp:>'${new Date(ctx.since!.getTime() - 15 * 60_000).toISOString()}'` : "status:['open','reopen']";
    let after: string | undefined;
    let first = true;
    do {
      const body: { resources?: SpotlightVuln[]; meta?: { pagination?: { after?: string } } } = await requestJson(ctx, LABEL,
        `${base}/spotlight/combined/vulnerabilities/v1?limit=5000&facet=cve&facet=host_info&filter=${encodeURIComponent(filter)}${after ? `&after=${encodeURIComponent(after)}` : ''}`,
        { headers: h });
      const records = (body.resources ?? []).map((v) => mapSpotlight(v, hints)).filter((x): x is NonNullable<typeof x> => !!x);
      yield { kind: 'vulnerability', records, ...(first ? { scanned_asset_refs: managed } : {}), ...(delta ? {} : { snapshot: true }) };
      first = false;
      after = body.meta?.pagination?.after || undefined;
      if (!(body.resources ?? []).length) after = undefined;
    } while (after);

    const from = alertsFrom(ctx, now).toISOString();
    after = undefined;
    do {
      const body: { resources?: FalconAlert[]; meta?: { pagination?: { after?: string } } } = await requestJson(ctx, LABEL, `${base}/alerts/combined/alerts/v1`, {
        method: 'POST', headers: { ...h, 'content-type': 'application/json' },
        body: JSON.stringify({ filter: `created_timestamp:>'${from}'`, sort: 'created_timestamp.asc', limit: 1000, ...(after ? { after } : {}) }),
      });
      const records = (body.resources ?? []).map((a) => mapFalconAlert(a, hints)).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
      after = (body.resources ?? []).length ? body.meta?.pagination?.after || undefined : undefined;
    } while (after);
  },
};
