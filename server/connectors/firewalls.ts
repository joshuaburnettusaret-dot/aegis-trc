/**
 * Next-generation firewall threat logs - read-only adapters. Firewall IPS/anti-malware events become detections on the
 * targeted internal host (keyed by IP; matched to scanner/EDR assets of the same IP name).
 *
 * Palo Alto Networks PAN-OS / Panorama (XML API):
 *   POST {fw}/api/  type=log&log-type=threat&query=(receive_time geq '...')&nlogs=5000&dir=forward  -> job id
 *   POST {fw}/api/  type=log&action=get&job-id=N  until status FIN; entries under result/log/logs/entry
 *   Header X-PAN-KEY. Admin role: a custom role with XML API "Log" access only (no configuration, no commit, no operational).
 *   Victim: server-to-client threats target the client (src); otherwise the server (dst).
 * Fortinet FortiGate (REST API):
 *   GET {fgt}/api/v2/log/{source}/utm/ips?rows=1000&start=N&filter=_metadata.timestamp>=ms   (Authorization: Bearer)
 *   REST API admin with a read-only profile (Log & Report: read). Victim: dstip.
 */
import { XMLParser } from 'fast-xml-parser';
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { alertsFrom, customerUrl, HttpError, num, requestJson, str } from './http';

const ipRef = (ip: string) => `ip:${ip}`;
const isIp = (s?: string) => !!s && (/^\d{1,3}(\.\d{1,3}){3}$/.test(s) || s.includes(':'));

// ---------- Palo Alto Networks PAN-OS ----------
const PAN_SUBTYPES = new Set(['vulnerability', 'virus', 'spyware', 'wildfire-virus', 'wildfire']);
const panParser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, isArray: (n) => n === 'entry' });

interface PanEntry { seqno?: string; serial?: string; receive_time?: string; time_generated?: string; src?: string; dst?: string; subtype?: string;
  threatid?: string; tid?: string; severity?: string; direction?: string; action?: string }

/** PAN-OS log times are firewall-local "YYYY/MM/DD HH:MM:SS"; offset is configured per connector (default UTC). */
export function panTime(s: string | undefined, offsetMinutes = 0) {
  const m = s && /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - offsetMinutes * 60_000).toISOString();
}

export function mapPanEntry(e: PanEntry, offsetMinutes = 0) {
  if (!PAN_SUBTYPES.has(e.subtype ?? '') || !e.seqno) return null;
  const victim = e.direction === 'server-to-client' ? e.src : e.dst;
  const at = panTime(e.time_generated ?? e.receive_time, offsetMinutes);
  if (!isIp(victim) || !at) return null;
  return {
    asset_ref: ipRef(victim!), asset_name: victim!,
    alert_id: `${e.serial ?? 'fw'}:${e.seqno}`,
    threat_signature: (str(e.threatid) ?? str(e.tid) ?? e.subtype!).slice(0, 300),
    native_severity: str(e.severity) ?? null,
    detected_at: at,
  };
}

const panConfig = z.object({
  base_url: z.string().trim().refine(customerUrl, 'https URL of the firewall or Panorama'),
  utc_offset_minutes: z.string().regex(/^-?\d{1,3}$/).optional().or(z.literal('')),
  alert_days: z.string().regex(/^\d{1,2}$/).optional().or(z.literal('')),
});

async function panCall(ctx: PullContext, params: Record<string, string>) {
  const res = await ctx.fetch(`${ctx.config.base_url.replace(/\/+$/, '')}/api/`, {
    method: 'POST', headers: { 'x-pan-key': ctx.secret.api_key, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params), signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new HttpError(res.status, `pan-os API returned ${res.status}${res.status === 403 ? ' (role lacks XML API log access)' : ''}`);
  const doc = panParser.parse(await res.text());
  const r = doc?.response;
  if (r?.['@status'] !== 'success') throw new Error(`pan-os API error: ${JSON.stringify(r?.msg ?? r?.result?.msg ?? 'unknown').slice(0, 200)}`);
  return r.result;
}

const panTimeOut = (d: Date, offsetMinutes: number) => new Date(d.getTime() + offsetMinutes * 60_000).toISOString().replace('T', ' ').slice(0, 19).replace(/-/g, '/');

export const paloAltoFirewall: Adapter = {
  kind: 'paloalto-ngfw',
  vendor: 'Palo Alto Networks',
  product: 'Next-Generation Firewall / Panorama',
  reads: ['threat logs (vulnerability exploits, malware, spyware/C2) with the targeted host'],
  permissions: ['Admin role with XML API: Log access only (no configuration, commit or operational requests)'],
  fields: [
    { name: 'base_url', label: 'Firewall or Panorama URL', placeholder: 'https://panorama.example.org' },
    { name: 'api_key', label: 'API key', secret: true, help: 'Generated for the read-only API admin.' },
    { name: 'utc_offset_minutes', label: 'Device time zone offset from UTC, minutes', optional: true, placeholder: '60' },
    { name: 'alert_days', label: 'Days of history on first sync', optional: true, placeholder: '7' },
  ],
  configSchema: panConfig as unknown as z.ZodType<Record<string, string>>,
  secretSchema: z.object({ api_key: z.string().trim().min(20) }),

  async test(ctx) {
    await ctx.checkHost?.(ctx.config.base_url);
    const job = await panCall(ctx, { type: 'log', 'log-type': 'threat', nlogs: '1' });
    if (job?.job) await panCall(ctx, { type: 'log', action: 'finish', 'job-id': String(job.job) }).catch(() => undefined);
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    await ctx.checkHost?.(ctx.config.base_url);
    const offset = Number(ctx.config.utc_offset_minutes || 0);
    const from = ctx.since ? new Date(ctx.since.getTime() - 15 * 60_000) : alertsFrom({ ...ctx, config: { ...ctx.config, alert_days: ctx.config.alert_days || '7' } });
    const query = `(receive_time geq '${panTimeOut(from, offset)}')`;
    for (let skip = 0; skip < 500_000; skip += 5000) {
      const created = await panCall(ctx, { type: 'log', 'log-type': 'threat', query, nlogs: '5000', skip: String(skip), dir: 'forward' });
      const jobId = String(created?.job ?? '');
      if (!/^\d+$/.test(jobId)) throw new Error('pan-os did not return a log job id');
      let entries: PanEntry[] = [];
      for (let i = 0; i < 120; i++) {
        const r = await panCall(ctx, { type: 'log', action: 'get', 'job-id': jobId });
        if (r?.job?.status === 'FIN') { entries = r?.log?.logs?.entry ?? []; break; }
        await new Promise((res) => setTimeout(res, i < 5 ? 500 : 2000));
        if (i === 119) throw new Error('pan-os log job did not finish');
      }
      const records = entries.map((e) => mapPanEntry(e, offset)).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
      if (entries.length < 5000) break;
    }
  },
};

// ---------- Fortinet FortiGate ----------
interface FgtLog { srcip?: string; dstip?: string; attack?: string; attackid?: number | string; severity?: string; eventtime?: number | string;
  date?: string; time?: string; logid?: string; sessionid?: number; _metadata?: { timestamp?: number } }

export function fgtTime(l: FgtLog) {
  const ms = num(l._metadata?.timestamp);
  if (ms) return new Date(ms).toISOString();
  const et = num(l.eventtime);
  if (et) return new Date(et > 1e17 ? et / 1e6 : et > 1e14 ? et / 1e3 : et > 1e11 ? et : et * 1000).toISOString();
  return null;
}

export function mapFgtLog(l: FgtLog) {
  const at = fgtTime(l);
  if (!isIp(l.dstip) || !at) return null;
  return {
    asset_ref: ipRef(l.dstip!), asset_name: l.dstip!,
    alert_id: `${l.logid ?? 'ips'}:${l.sessionid ?? ''}:${l.attackid ?? ''}:${at}`.slice(0, 300),
    threat_signature: String(l.attackid ?? l.attack ?? 'ips').slice(0, 300),
    native_severity: str(l.severity) ?? null,
    detected_at: at,
  };
}

const fgtConfig = z.object({
  base_url: z.string().trim().refine(customerUrl, 'https URL of the FortiGate'),
  log_source: z.enum(['disk', 'memory', 'fortianalyzer', 'forticloud']),
  vdom: z.string().trim().regex(/^[\w-]{1,31}$/).optional().or(z.literal('')),
  alert_days: z.string().regex(/^\d{1,2}$/).optional().or(z.literal('')),
});

export const fortigate: Adapter = {
  kind: 'fortinet-fortigate',
  vendor: 'Fortinet',
  product: 'FortiGate',
  reads: ['IPS attack logs with the targeted host'],
  permissions: ['REST API administrator with a read-only admin profile (Log & Report: Read), trusted hosts set to this server'],
  fields: [
    { name: 'base_url', label: 'FortiGate URL', placeholder: 'https://fw.example.org' },
    { name: 'token', label: 'REST API token', secret: true },
    { name: 'log_source', label: 'Log source', options: ['disk', 'memory', 'fortianalyzer', 'forticloud'].map((v) => ({ value: v, label: v })) },
    { name: 'vdom', label: 'VDOM', optional: true, placeholder: 'root' },
    { name: 'alert_days', label: 'Days of history on first sync', optional: true, placeholder: '7' },
  ],
  configSchema: fgtConfig as unknown as z.ZodType<Record<string, string>>,
  secretSchema: z.object({ token: z.string().trim().min(20) }),

  async test(ctx) {
    await ctx.checkHost?.(ctx.config.base_url);
    await requestJson(ctx, 'fortigate', `${ctx.config.base_url.replace(/\/+$/, '')}/api/v2/log/${ctx.config.log_source}/utm/ips?rows=1${ctx.config.vdom ? `&vdom=${ctx.config.vdom}` : ''}`,
      { headers: { authorization: `Bearer ${ctx.secret.token}` } });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    await ctx.checkHost?.(ctx.config.base_url);
    const from = ctx.since ? new Date(ctx.since.getTime() - 15 * 60_000) : alertsFrom({ ...ctx, config: { ...ctx.config, alert_days: ctx.config.alert_days || '7' } });
    const base = `${ctx.config.base_url.replace(/\/+$/, '')}/api/v2/log/${ctx.config.log_source}/utm/ips`;
    for (let start = 0; start < 1_000_000; start += 1000) {
      const q = new URLSearchParams({ rows: '1000', start: String(start), filter: `_metadata.timestamp>=${from.getTime()}`, ...(ctx.config.vdom ? { vdom: ctx.config.vdom } : {}) });
      const body: { results?: FgtLog[] } = await requestJson(ctx, 'fortigate', `${base}?${q}`, { headers: { authorization: `Bearer ${ctx.secret.token}` } });
      const list = body.results ?? [];
      const records = list.map(mapFgtLog).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
      if (list.length < 1000) break;
    }
  },
};
