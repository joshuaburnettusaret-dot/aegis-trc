/**
 * Elastic Security (Elasticsearch / Elastic Cloud) - read-only adapter.
 *
 * Reads detection alerts with a search (no writes):
 *   POST {es}/.alerts-security.alerts-*\/_search   (range on @timestamp, sort + search_after paging, `fields` API)
 * Auth: API key (Authorization: ApiKey <base64 id:key>) created with a role descriptor that grants only `read` on
 * .alerts-security.alerts-*. Fields: kibana.alert.uuid, kibana.alert.rule.name, kibana.alert.severity, host.name, @timestamp.
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { alertsFrom, customerUrl, hostKey, requestJson, str } from './http';

const LABEL = 'elastic';
const PAGE = 1000;
const INDEX = '.alerts-security.alerts-*';
const FIELDS = ['kibana.alert.uuid', 'kibana.alert.rule.name', 'kibana.alert.rule.rule_id', 'kibana.alert.severity', 'host.name', '@timestamp'];

const configSchema = z.object({
  es_url: z.string().trim().refine(customerUrl, 'https URL of Elasticsearch'),
  index: z.string().trim().regex(/^[.\w*,-]{1,200}$/).optional().or(z.literal('')),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ api_key: z.string().trim().min(20) });

type Fields = Record<string, unknown[] | undefined>;
const first = (f: Fields, k: string) => str(f[k]?.[0]);

export function mapElasticHit(f: Fields) {
  const host = first(f, 'host.name');
  const id = first(f, 'kibana.alert.uuid');
  const at = first(f, '@timestamp');
  if (!host || !id || !at) return null;
  return {
    asset_ref: hostKey(host), asset_name: host,
    alert_id: id,
    threat_signature: (first(f, 'kibana.alert.rule.rule_id') ?? first(f, 'kibana.alert.rule.name') ?? 'unknown').slice(0, 300),
    native_severity: first(f, 'kibana.alert.severity') ?? null,
    detected_at: at,
  };
}

const base = (ctx: PullContext) => ctx.config.es_url.replace(/\/+$/, '');
const auth = (ctx: PullContext) => ({ authorization: `ApiKey ${ctx.secret.api_key}`, 'content-type': 'application/json' });
const searchUrl = (ctx: PullContext) => `${base(ctx)}/${encodeURIComponent(ctx.config.index || INDEX).replace(/%2C/g, ',').replace(/%2A/g, '*')}/_search`;

export const elastic: Adapter = {
  kind: 'elastic-security',
  vendor: 'Elastic',
  product: 'Elastic Security (SIEM)',
  reads: ['detection alerts with the host each concerns'],
  permissions: ['API key with a role descriptor granting only read on .alerts-security.alerts-*'],
  fields: [
    { name: 'es_url', label: 'Elasticsearch URL', placeholder: 'https://my-deployment.es.europe-west1.gcp.cloud.es.io' },
    { name: 'api_key', label: 'API key (encoded)', secret: true, help: 'Stack Management > API keys; restrict privileges to read on the alerts index.' },
    { name: 'index', label: 'Alerts index pattern', optional: true, placeholder: INDEX },
    { name: 'alert_days', label: 'Days of alert history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    await ctx.checkHost?.(base(ctx));
    await requestJson(ctx, LABEL, searchUrl(ctx), { method: 'POST', headers: auth(ctx), body: JSON.stringify({ size: 0 }) });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    await ctx.checkHost?.(base(ctx));
    const from = alertsFrom(ctx).toISOString();
    let after: unknown[] | undefined;
    for (let guard = 0; guard < 1000; guard++) {
      const body: { hits?: { hits?: Array<{ fields?: Fields; sort?: unknown[] }> } } = await requestJson(ctx, LABEL, searchUrl(ctx), {
        method: 'POST', headers: auth(ctx),
        body: JSON.stringify({
          size: PAGE, _source: false, fields: FIELDS, track_total_hits: false,
          query: { bool: { filter: [{ range: { '@timestamp': { gte: from } } }, { exists: { field: 'host.name' } }] } },
          sort: [{ '@timestamp': 'asc' }, { 'kibana.alert.uuid': 'asc' }],
          ...(after ? { search_after: after } : {}),
        }),
      });
      const hits = body.hits?.hits ?? [];
      const records = hits.map((h) => mapElasticHit(h.fields ?? {})).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
      if (hits.length < PAGE) break;
      after = hits[hits.length - 1].sort;
    }
  },
};
