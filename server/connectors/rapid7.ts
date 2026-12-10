/**
 * Rapid7 InsightVM (Cloud Integrations API v4) - read-only adapter. Request shapes partly verified (endpoint paths, base
 * URL, cursor paging); the vulnerability filter grammar needs a live check before customers rely on it.
 *
 *  - Assets + findings: POST https://{region}.api.insight.rapid7.com/vm/v4/integration/assets?includeSame=true&size=500&cursor=
 *                       body { asset: "<filter>", vulnerability: "" }  -> data[] with new[], same[], remediated[] findings
 *  - Definitions:       POST /vm/v4/integration/vulnerabilities?size=500  body { vulnerability: "vulnerability.id IN [...]" }
 * Both are searches (POST carries the query); nothing is changed. Auth: X-Api-Key of an organisation or user key whose
 * user has a read-only role. Severity: Critical->Critical, Severe->High, Moderate->Medium (adapter mapping; CVSS wins).
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { aegisTagClass, classFromOs, cveOrNull, cvssOrNull, DAY_MS, requestJson, str } from './http';

const LABEL = 'rapid7';
export const R7_REGIONS = ['us', 'us2', 'us3', 'eu', 'ca', 'au', 'ap', 'me-central-1'];
const configSchema = z.object({ region: z.enum(R7_REGIONS as [string, ...string[]]) });
const secretSchema = z.object({ api_key: z.string().trim().min(20) });

const base = (ctx: PullContext) => `https://${ctx.config.region}.api.insight.rapid7.com/vm/v4/integration`;
const headers = (ctx: PullContext) => ({ 'x-api-key': ctx.secret.api_key, 'content-type': 'application/json' });

interface Finding { vulnerability_id?: string; check_id?: string; first_found?: string; last_found?: string; status?: string }
interface R7Asset { id?: string; host_name?: string; ip?: string; os_type?: string; os_family?: string; os_description?: string; tags?: Array<{ name?: string }>;
  new?: Finding[]; same?: Finding[]; remediated?: Finding[] }
interface R7Vuln { id?: string; title?: string; severity?: string; cvss_v3_score?: number; cvss_v2_score?: number; cves?: string[]; exploits?: unknown[] }

export const r7Severity = (s?: string) => ({ critical: 'Critical', severe: 'High', moderate: 'Medium' } as Record<string, string>)[(s ?? '').toLowerCase()] ?? s ?? null;

export function mapR7Asset(a: R7Asset, defs: Map<string, R7Vuln>, now = new Date().toISOString()) {
  if (!a.id) return [];
  const name = str(a.host_name) ?? str(a.ip) ?? a.id;
  const cls = aegisTagClass((a.tags ?? []).map((t) => t.name)) ?? classFromOs(a.os_type, a.os_family, a.os_description);
  const rows: Array<[Finding, boolean]> = [...(a.new ?? []), ...(a.same ?? [])].map((f) => [f, false] as [Finding, boolean])
    .concat((a.remediated ?? []).map((f) => [f, true] as [Finding, boolean]));
  return rows.filter(([f]) => f.vulnerability_id).flatMap(([f, fixed]) => {
    const d = defs.get(f.vulnerability_id!);
    const common = {
      asset_ref: a.id!, asset_name: name, asset_class: cls,
      title: (d?.title ?? f.vulnerability_id!).slice(0, 300),
      cvss: cvssOrNull(d?.cvss_v3_score ?? d?.cvss_v2_score),
      native_severity: r7Severity(d?.severity),
      exploit_available: (d?.exploits ?? []).length > 0,
      status: fixed ? 'resolved' : 'open',
      observed_at: f.last_found ?? now,
    };
    const cves = (d?.cves ?? []).map(cveOrNull).filter((x): x is string => !!x);
    return cves.length ? cves.map((cve) => ({ ...common, finding_id: `${a.id}|${f.vulnerability_id}|${cve}`.slice(0, 300), cve: cve as string | null }))
      : [{ ...common, finding_id: `${a.id}|${f.vulnerability_id}`.slice(0, 300), cve: null }];
  });
}

const quoteR7 = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export const rapid7: Adapter = {
  kind: 'rapid7-insightvm',
  vendor: 'Rapid7',
  product: 'InsightVM',
  reads: ['assets with new, ongoing and remediated vulnerability findings', 'vulnerability definitions (CVE, CVSS, known exploits)'],
  permissions: ['Insight platform API key of a user with a read-only InsightVM role'],
  fields: [
    { name: 'region', label: 'Insight platform region', options: R7_REGIONS.map((r) => ({ value: r, label: r.toUpperCase() })) },
    { name: 'api_key', label: 'API key', secret: true, help: 'Insight Platform > API Key Management.' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    await requestJson(ctx, LABEL, `${base(ctx)}/assets?size=1`, { method: 'POST', headers: headers(ctx), body: JSON.stringify({ asset: '', vulnerability: '' }) });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const delta = ctx.since && Date.now() - ctx.since.getTime() < 7 * DAY_MS;
    const assetFilter = delta ? `asset.lastScanEnd > ${new Date(ctx.since!.getTime() - 3600_000).toISOString()}` : '';
    const defs = new Map<string, R7Vuln>();
    let cursor: string | undefined;
    for (let guard = 0; guard < 20_000; guard++) {
      const body: { data?: R7Asset[]; metadata?: { cursor?: string } } = await requestJson(ctx, LABEL,
        `${base(ctx)}/assets?includeSame=true&size=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        { method: 'POST', headers: headers(ctx), body: JSON.stringify({ asset: assetFilter, vulnerability: '' }) });
      const assets = body.data ?? [];
      const ids = [...new Set(assets.flatMap((a) => [...(a.new ?? []), ...(a.same ?? []), ...(a.remediated ?? [])].map((f) => f.vulnerability_id)))]
        .filter((x): x is string => !!x && !defs.has(x));
      for (let i = 0; i < ids.length; i += 100) {
        const part = ids.slice(i, i + 100);
        const r: { data?: R7Vuln[] } = await requestJson(ctx, LABEL, `${base(ctx)}/vulnerabilities?size=500`, {
          method: 'POST', headers: headers(ctx), body: JSON.stringify({ vulnerability: `vulnerability.id IN [${part.map(quoteR7).join(',')}]` }),
        });
        for (const v of r.data ?? []) if (v.id) defs.set(v.id, v);
      }
      const records = assets.flatMap((a) => mapR7Asset(a, defs));
      yield { kind: 'vulnerability', records, scanned_asset_refs: assets.map((a) => a.id).filter((x): x is string => !!x), ...(delta ? {} : { snapshot: true }) };
      cursor = assets.length ? body.metadata?.cursor || undefined : undefined;
      if (!cursor) break;
    }
  },
};
