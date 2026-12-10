/**
 * Splunk Enterprise / Splunk Cloud (incl. Enterprise Security notable events) - read-only adapter.
 *
 * Runs one search per sync through the REST export endpoint and streams the results:
 *   POST {splunk}:8089/services/search/jobs/export   (form: search, output_mode=json, earliest_time, latest_time)
 * The default search reads Enterprise Security notable events. Customers without ES give their own search; it must return
 * one row per alert with the fields listed in SEARCH_FIELDS. Searches that write data (collect, outputlookup, delete,
 * sendemail ...) are refused, and the token's role should have only the `search` capability and read access to the index.
 * Auth: Splunk authentication token (Authorization: Bearer). Docs: help.splunk.com (Export data using the Splunk REST API).
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { alertsFrom, customerUrl, hostKey, requestJson, str } from './http';

const LABEL = 'splunk';
export const DEFAULT_SEARCH = 'search index=notable | eval aegis_host=coalesce(dest_nt_host, dest_dns, dest, orig_host, src), aegis_rule=coalesce(rule_name, search_name, source), aegis_severity=coalesce(urgency, severity), aegis_id=coalesce(event_id, _cd) | table _time aegis_id aegis_host aegis_rule aegis_severity';
export const SEARCH_FIELDS = ['_time', 'aegis_id', 'aegis_host', 'aegis_rule', 'aegis_severity'];
/** SPL commands that write, send or execute; refused anywhere in a customer-provided search. */
const WRITING = /\|\s*(collect|mcollect|meventcollect|tscollect|outputlookup|outputcsv|outputtext|delete|sendemail|sendalert|script|run|runshellscript|dbxoutput|dbxquery|map|rest|sendresults)\b/i;

export const safeSearch = (s: string) => !WRITING.test(s) && !/`[^`]*`/.test(s.replace(/`notable`/g, ''));

const configSchema = z.object({
  base_url: z.string().trim().refine(customerUrl, 'https URL of the Splunk management port, e.g. https://splunk.example.org:8089'),
  search: z.string().trim().max(2000).refine(safeSearch, 'the search may only read data').optional().or(z.literal('')),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ token: z.string().trim().min(20) });

interface Row { _time?: string; aegis_id?: string; aegis_host?: string; aegis_rule?: string; aegis_severity?: string }

export function mapSplunkRow(r: Row) {
  const host = str(r.aegis_host);
  const at = r._time ? Date.parse(r._time) : NaN;
  if (!host || !Number.isFinite(at)) return null;
  const rule = str(r.aegis_rule) ?? 'unknown';
  return {
    asset_ref: hostKey(host), asset_name: host,
    alert_id: (str(r.aegis_id) ?? `${rule}|${host}|${r._time}`).slice(0, 300),
    threat_signature: rule.slice(0, 300),
    native_severity: str(r.aegis_severity) ?? null,
    detected_at: new Date(at).toISOString(),
  };
}

/** Export output in JSON mode is one object per line: {"preview":false,"result":{...}}. */
export function parseExport(text: string): Row[] {
  const out: Row[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const o = JSON.parse(line); if (o?.result && o.preview !== true) out.push(o.result); } catch { /* skip partial line */ }
  }
  return out;
}

const base = (ctx: PullContext) => ctx.config.base_url.replace(/\/+$/, '');

async function exportSearch(ctx: PullContext, search: string, earliest: string, latest = 'now') {
  await ctx.checkHost?.(base(ctx));
  const res = await ctx.fetch(`${base(ctx)}/services/search/jobs/export`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ctx.secret.token}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ search, output_mode: 'json', earliest_time: earliest, latest_time: latest }),
    signal: AbortSignal.timeout(600_000),
  });
  if (!res.ok) throw new Error(`splunk export returned ${res.status}${res.status === 401 ? ' (token rejected)' : res.status === 403 ? ' (role lacks search access)' : ''}`);
  return parseExport(await res.text());
}

export const splunk: Adapter = {
  kind: 'splunk',
  vendor: 'Splunk',
  product: 'Enterprise / Cloud (SIEM)',
  reads: ['notable events (Enterprise Security) or the alerts your own search returns, with the host each concerns'],
  permissions: ['Authentication token for a user whose role has only the search capability', 'Read access to the notable index (or the index your search uses)'],
  fields: [
    { name: 'base_url', label: 'Management API URL', placeholder: 'https://splunk.example.org:8089' },
    { name: 'token', label: 'Authentication token', secret: true, help: 'Settings > Tokens; create it for a read-only service user.' },
    { name: 'search', label: 'Custom search (optional)', optional: true, placeholder: 'Leave empty for Enterprise Security notable events',
      help: `Must output ${SEARCH_FIELDS.join(', ')}. Commands that write data are refused.` },
    { name: 'alert_days', label: 'Days of alert history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    await ctx.checkHost?.(base(ctx));
    await requestJson(ctx, LABEL, `${base(ctx)}/services/authentication/current-context?output_mode=json`, { headers: { authorization: `Bearer ${ctx.secret.token}` } });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const search = ctx.config.search || DEFAULT_SEARCH;
    if (!safeSearch(search)) throw new Error('the configured search may only read data');
    const from = Math.floor(alertsFrom(ctx).getTime() / 1000);
    const rows = await exportSearch(ctx, search.startsWith('search ') || search.startsWith('|') ? search : `search ${search}`, String(from));
    const records = rows.map(mapSplunkRow).filter((x): x is NonNullable<typeof x> => !!x);
    for (let i = 0; i < records.length; i += 5000) yield { kind: 'detection', records: records.slice(i, i + 5000) };
  },
};
