/**
 * Qualys VMDR - read-only adapter (GET only).
 *
 *  - Detections:     GET {api}/api/2.0/fo/asset/host/vm/detection/?action=list&status=...&show_results=0&truncation_limit=1000
 *                    (XML; next page in RESPONSE/WARNING/URL). Later syncs add vm_processed_after and include Fixed.
 *  - Knowledge base: GET {api}/api/2.0/fo/knowledge_base/vuln/?action=list&details=All&ids=<QIDs>   (CVE list, CVSS, threat intel)
 * Auth: HTTP Basic for a user with the Reader role and API access, plus the X-Requested-With header Qualys requires.
 * Docs: docs.qualys.com/en/vm/api/assets/host_lists/host_detection.htm
 */
import { XMLParser } from 'fast-xml-parser';
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { aegisTagClass, classFromOs, cveOrNull, cvssOrNull, DAY_MS, HttpError, str, vendorUrl } from './http';

const LABEL = 'qualys';
export const QUALYS_DOMAINS = ['qualys.com', 'qualys.eu', 'qualys.it', 'qualys.in', 'qualys.ca', 'qualys.ae', 'qualys.co.uk', 'qualys.com.au', 'qualysksa.com'];
const EXPLOIT_INTEL = /^(exploit_public|easy_exploit|active_attacks|exploit_kit|wormable|ransomware|malware|cisa_known_exploited_vulns)$/i;

const configSchema = z.object({
  api_url: z.string().trim().refine((u) => vendorUrl(u, QUALYS_DOMAINS) && new URL(u).hostname.startsWith('qualysapi.'), 'your Qualys API server URL, e.g. https://qualysapi.qg2.apps.qualys.eu'),
});
const secretSchema = z.object({ username: z.string().trim().min(3), password: z.string().min(6) });

const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, trimValues: true,
  isArray: (name) => ['HOST', 'DETECTION', 'VULN', 'CVE', 'THREAT_INTEL', 'TAG'].includes(name),
});

const base = (ctx: PullContext) => ctx.config.api_url.replace(/\/+$/, '');

async function getXml(ctx: PullContext, url: string) {
  for (let attempt = 0;; attempt++) {
    const res = await ctx.fetch(url, {
      headers: { authorization: `Basic ${Buffer.from(`${ctx.secret.username}:${ctx.secret.password}`).toString('base64')}`, 'x-requested-with': 'aegis-trc' },
      signal: AbortSignal.timeout(600_000),
    });
    if ((res.status === 409 || res.status === 429) && attempt < 4) {
      // Qualys signals concurrency/rate limits with 409 and X-RateLimit-ToWait-Sec.
      const wait = Math.min(Number(res.headers.get('x-ratelimit-towait-sec') ?? 30) * 1000, 300_000);
      ctx.log(`qualys: rate limited, waiting ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) throw new HttpError(res.status, `${LABEL} GET ${new URL(url).pathname} returned ${res.status}${res.status === 401 ? ' (credentials rejected)' : ''}`);
    return parser.parse(await res.text());
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any -- parsed Qualys XML has no static shape; values are checked as they are read */
interface Kb { cves: string[]; cvss: number | null; exploit: boolean; title: string }
export function parseKb(doc: unknown): Map<string, Kb> {
  const out = new Map<string, Kb>();
  const vulns = (doc as any)?.KNOWLEDGE_BASE_VULN_LIST_OUTPUT?.RESPONSE?.VULN_LIST?.VULN ?? [];
  for (const v of vulns) {
    const intel = (v.THREAT_INTELLIGENCE?.THREAT_INTEL ?? []).map((t: any) => (typeof t === 'string' ? t : t['#text'] ?? ''));
    out.set(String(v.QID), {
      cves: (v.CVE_LIST?.CVE ?? []).map((c: any) => cveOrNull(c.ID)).filter(Boolean),
      cvss: cvssOrNull(v.CVSS_V3?.BASE ?? v.CVSS?.BASE),
      exploit: intel.some((t: string) => EXPLOIT_INTEL.test(t)) || !!v.CORRELATION?.EXPLOITS,
      title: String(v.TITLE ?? `QID ${v.QID}`).slice(0, 300),
    });
  }
  return out;
}

export interface QHost { ID?: string; IP?: string; DNS?: string; NETBIOS?: string; OS?: string; TAGS?: { TAG?: Array<{ NAME?: string }> };
  DETECTION_LIST?: { DETECTION?: Array<{ QID?: string; TYPE?: string; SEVERITY?: string; STATUS?: string; LAST_FOUND_DATETIME?: string; LAST_FIXED_DATETIME?: string }> } }

export function parseDetections(doc: unknown): { hosts: QHost[]; next?: string } {
  const r = (doc as any)?.HOST_LIST_VM_DETECTION_OUTPUT?.RESPONSE;
  return { hosts: r?.HOST_LIST?.HOST ?? [], next: str(r?.WARNING?.URL) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function mapQualysHost(h: QHost, kb: Map<string, Kb>) {
  if (!h.ID) return [];
  const name = str(h.DNS) ?? str(h.NETBIOS) ?? str(h.IP) ?? `qualys-host-${h.ID}`;
  const cls = aegisTagClass((h.TAGS?.TAG ?? []).map((t) => t.NAME)) ?? classFromOs(h.OS);
  return (h.DETECTION_LIST?.DETECTION ?? []).filter((d) => d.QID && (d.TYPE ?? 'Confirmed') === 'Confirmed').flatMap((d) => {
    const k = kb.get(String(d.QID));
    const fixed = d.STATUS === 'Fixed';
    const common = {
      asset_ref: `qualys:${h.ID}`, asset_name: name, asset_class: cls,
      title: k?.title ?? `QID ${d.QID}`, cvss: k?.cvss ?? null, native_severity: str(d.SEVERITY) ?? null,
      exploit_available: k?.exploit ?? false, status: fixed ? 'resolved' : 'open',
      observed_at: (fixed ? d.LAST_FIXED_DATETIME : d.LAST_FOUND_DATETIME) ?? new Date().toISOString(),
    };
    const cves = k?.cves ?? [];
    return cves.length ? cves.map((cve) => ({ ...common, finding_id: `${h.ID}|${d.QID}|${cve}`, cve: cve as string | null }))
      : [{ ...common, finding_id: `${h.ID}|${d.QID}`, cve: null }];
  });
}

export const qualys: Adapter = {
  kind: 'qualys-vmdr',
  vendor: 'Qualys',
  product: 'VMDR',
  reads: ['confirmed vulnerability detections per host (QID mapped to CVE, CVSS and exploit intelligence)'],
  permissions: ['Qualys user with the Reader role and API access enabled', 'Asset group scope limited to this entity'],
  fields: [
    { name: 'api_url', label: 'API server URL', placeholder: 'https://qualysapi.qg2.apps.qualys.eu', help: 'Help > About shows your platform\'s API server.' },
    { name: 'username', label: 'Username', secret: true },
    { name: 'password', label: 'Password', secret: true },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    await getXml(ctx, `${base(ctx)}/api/2.0/fo/asset/host/vm/detection/?action=list&show_results=0&truncation_limit=1`);
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const delta = ctx.since && Date.now() - ctx.since.getTime() < 7 * DAY_MS;
    const q = new URLSearchParams({ action: 'list', show_results: '0', truncation_limit: '1000', show_tags: '1',
      status: delta ? 'New,Active,Re-Opened,Fixed' : 'New,Active,Re-Opened' });
    if (delta) q.set('vm_processed_after', `${new Date(ctx.since!.getTime() - 3600_000).toISOString().slice(0, 19)}Z`);
    let url: string | undefined = `${base(ctx)}/api/2.0/fo/asset/host/vm/detection/?${q}`;
    const kb = new Map<string, Kb>();
    for (let guard = 0; url && guard < 10_000; guard++) {
      const { hosts, next } = parseDetections(await getXml(ctx, url));
      const qids = [...new Set(hosts.flatMap((h) => (h.DETECTION_LIST?.DETECTION ?? []).map((d) => String(d.QID))))].filter((x) => x && !kb.has(x));
      for (let i = 0; i < qids.length; i += 300) {
        for (const [k, v] of parseKb(await getXml(ctx, `${base(ctx)}/api/2.0/fo/knowledge_base/vuln/?action=list&details=All&ids=${qids.slice(i, i + 300).join(',')}`))) kb.set(k, v);
      }
      const records = hosts.flatMap((h) => mapQualysHost(h, kb));
      yield { kind: 'vulnerability', records, scanned_asset_refs: hosts.map((h) => `qualys:${h.ID}`), ...(delta ? {} : { snapshot: true }) };
      // Follow the truncation link only on the same API server.
      url = next && next.startsWith(`${base(ctx)}/`) ? next : undefined;
    }
  },
};
