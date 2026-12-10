/**
 * Trend Vision One (XDR) - read-only adapter.
 *
 * Reads, with an API key whose role has only Workbench "View, filter, and search":
 *  - Workbench alerts: GET /v3.0/workbench/alerts?startDateTime&endDateTime&dateTimeTarget=createdDateTime  (nextLink paging)
 * Alerts map to every host in the alert's impact scope (entityType "host"; entityValue.guid / name).
 * Vision One's public API exposes per-device CVE counts, not per-device CVE records, so CVEs for Trend-protected hosts come
 * from the customer's scanner or Defender/CrowdStrike connector.
 * Docs: automation.trendmicro.com/xdr (Authentication, Regional domains, Workbench alerts).
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { alertsFrom, hostKey, requestJson } from './http';

export const TREND_REGIONS: Record<string, { host: string; label: string }> = {
  us: { host: 'api.xdr.trendmicro.com', label: 'United States' },
  eu: { host: 'api.eu.xdr.trendmicro.com', label: 'Germany (EU)' },
  uk: { host: 'api.uk.xdr.trendmicro.com', label: 'United Kingdom' },
  jp: { host: 'api.xdr.trendmicro.co.jp', label: 'Japan' },
  sg: { host: 'api.sg.xdr.trendmicro.com', label: 'Singapore' },
  au: { host: 'api.au.xdr.trendmicro.com', label: 'Australia' },
  in: { host: 'api.in.xdr.trendmicro.com', label: 'India' },
  mea: { host: 'api.mea.xdr.trendmicro.com', label: 'United Arab Emirates' },
  usgov: { host: 'api.usgov.xdr.trendmicro.com', label: 'United States (Government)' },
};
const LABEL = 'trend-vision-one';

const configSchema = z.object({
  region: z.enum(Object.keys(TREND_REGIONS) as [string, ...string[]]),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ api_key: z.string().trim().min(20) });

interface Entity { entityType?: string; entityValue?: { guid?: string; name?: string } | string }
interface TrendAlert { id?: string; model?: string; severity?: string; createdDateTime?: string; impactScope?: { entities?: Entity[] } }

export function mapTrendAlert(a: TrendAlert) {
  if (!a.id || !a.createdDateTime) return [];
  const hosts = (a.impactScope?.entities ?? []).filter((e) => e.entityType === 'host');
  const seen = new Set<string>();
  return hosts.flatMap((e) => {
    const v = typeof e.entityValue === 'string' ? { name: e.entityValue } : e.entityValue ?? {};
    if (!v.name && !v.guid) return [];
    const ref = v.name ? hostKey(v.name) : `trend:${v.guid}`;
    if (seen.has(ref)) return [];
    seen.add(ref);
    return [{
      asset_ref: ref, asset_name: v.name ?? v.guid!,
      alert_id: `${a.id}:${v.guid ?? v.name}`.slice(0, 300),
      threat_signature: (a.model || 'unknown').slice(0, 300),
      native_severity: a.severity ?? null,
      detected_at: a.createdDateTime!,
    }];
  });
}

const base = (ctx: PullContext) => `https://${TREND_REGIONS[ctx.config.region].host}`;
const auth = (ctx: PullContext) => ({ authorization: `Bearer ${ctx.secret.api_key}` });

export const trendVisionOne: Adapter = {
  kind: 'trend-vision-one',
  vendor: 'Trend Micro',
  product: 'Vision One (XDR)',
  reads: ['Workbench alerts with the hosts in their impact scope'],
  permissions: ['API key role with Workbench: View, filter, and search (nothing else)'],
  fields: [
    { name: 'region', label: 'Data centre region', options: Object.entries(TREND_REGIONS).map(([value, r]) => ({ value, label: r.label })) },
    { name: 'api_key', label: 'API key', secret: true, help: 'Administration > API Keys; assign a custom read-only role.' },
    { name: 'alert_days', label: 'Days of alert history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    const end = new Date();
    const start = new Date(end.getTime() - 86_400_000);
    await requestJson(ctx, LABEL, `${base(ctx)}/v3.0/workbench/alerts?startDateTime=${start.toISOString().slice(0, 19)}Z&endDateTime=${end.toISOString().slice(0, 19)}Z`, { headers: auth(ctx) });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const iso = (d: Date) => `${d.toISOString().slice(0, 19)}Z`;
    const params = new URLSearchParams({ startDateTime: iso(alertsFrom(ctx)), endDateTime: iso(new Date()), dateTimeTarget: 'createdDateTime', orderBy: 'createdDateTime asc' });
    let url: string | undefined = `${base(ctx)}/v3.0/workbench/alerts?${params}`;
    const origin = base(ctx);
    for (let guard = 0; url && guard < 5000; guard++) {
      const body: { items?: TrendAlert[]; nextLink?: string } = await requestJson(ctx, LABEL, url, { headers: auth(ctx) });
      const records = (body.items ?? []).flatMap(mapTrendAlert);
      if (records.length) yield { kind: 'detection', records };
      // Only follow paging links on the same regional host, so the key is never sent elsewhere.
      url = body.nextLink && body.nextLink.startsWith(`${origin}/`) ? body.nextLink : undefined;
    }
  },
};
