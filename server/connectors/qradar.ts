/**
 * IBM QRadar SIEM - read-only adapter.
 *
 * Reads offenses:  GET {console}/api/siem/offenses?filter=start_time > {ms}&fields=...   (Range: items=x-y paging)
 * Auth: authorized service token in the SEC header; the token's security profile/user role needs only Offenses (view).
 * Offenses map to the asset named by offense_source (an IP address or host name, depending on the offense type).
 * QRadar severity is 0-10; the adapter maps >=8 Critical, >=6 High, >=4 Medium, else Low (crosswalk input; working default).
 * Docs: ibmsecuritydocs.github.io/qradar_api_20.0/20.0--siem-offenses-GET.html
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { alertsFrom, customerUrl, hostKey, num, requestJson, str } from './http';

const LABEL = 'qradar';
const PAGE = 500;
const FIELDS = 'id,description,severity,magnitude,start_time,offense_source,offense_type,status';

const configSchema = z.object({
  base_url: z.string().trim().refine(customerUrl, 'https URL of the QRadar console'),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ token: z.string().trim().min(20) });

interface Offense { id?: number; description?: string; severity?: number; start_time?: number; offense_source?: string; offense_type?: number; status?: string }

export const qradarSeverity = (s: unknown) => { const n = num(s) ?? 0; return n >= 8 ? 'Critical' : n >= 6 ? 'High' : n >= 4 ? 'Medium' : 'Low'; };

export function mapOffense(o: Offense) {
  const src = str(o.offense_source);
  if (o.id === undefined || !src || !o.start_time) return null;
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(src);
  return {
    asset_ref: isIp ? `ip:${src}` : hostKey(src), asset_name: src,
    alert_id: String(o.id),
    threat_signature: (str(o.description)?.split('\n')[0] ?? `offense type ${o.offense_type ?? '?'}`).slice(0, 300),
    native_severity: qradarSeverity(o.severity),
    detected_at: new Date(o.start_time).toISOString(),
  };
}

const base = (ctx: PullContext) => ctx.config.base_url.replace(/\/+$/, '');
const headers = (ctx: PullContext, range?: string) => ({ SEC: ctx.secret.token, Version: '20.0', ...(range ? { Range: range } : {}) });

export const qradar: Adapter = {
  kind: 'qradar',
  vendor: 'IBM',
  product: 'QRadar SIEM',
  reads: ['offenses (correlated alerts) with their source host or IP'],
  permissions: ['Authorized service token whose user role allows viewing Offenses only', 'Security profile limited to the networks this entity covers'],
  fields: [
    { name: 'base_url', label: 'Console URL', placeholder: 'https://qradar.example.org' },
    { name: 'token', label: 'Authorized service token', secret: true, help: 'Admin > Authorized Services; read-only user role.' },
    { name: 'alert_days', label: 'Days of offense history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    await ctx.checkHost?.(base(ctx));
    await requestJson(ctx, LABEL, `${base(ctx)}/api/siem/offenses?fields=id`, { headers: headers(ctx, 'items=0-0') });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    await ctx.checkHost?.(base(ctx));
    const from = alertsFrom(ctx).getTime();
    const filter = encodeURIComponent(`start_time > ${from}`);
    for (let i = 0; i < 200_000; i += PAGE) {
      const page: Offense[] = await requestJson(ctx, LABEL, `${base(ctx)}/api/siem/offenses?filter=${filter}&fields=${FIELDS}&sort=%2Bstart_time`,
        { headers: headers(ctx, `items=${i}-${i + PAGE - 1}`) });
      const records = (page ?? []).map(mapOffense).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
      if ((page ?? []).length < PAGE) break;
    }
  },
};
