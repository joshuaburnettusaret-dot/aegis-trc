/**
 * Palo Alto Networks Prisma Cloud (Compute / CWP, SaaS) - read-only adapter. Response shape from the Compute API's host
 * scan reports; confirm against a live console before customers rely on it.
 *
 *  - Token:   POST {console}/api/v1/authenticate { username: access key ID, password: secret key }  -> token
 *  - Hosts:   GET  {console}/api/v1/hosts?offset=&limit=50   host scan reports with vulnerabilities[] (30 requests / 30 s)
 * Role: a Prisma Cloud role with view-only access to Monitor > Vulnerabilities (Hosts). Self-hosted Compute consoles are
 * not supported by this adapter (its URL guard accepts Prisma Cloud SaaS domains only).
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { aegisTagClass, classFromOs, cveOrNull, cvssOrNull, requestJson, str, vendorUrl } from './http';

const LABEL = 'prisma-cloud';
const PAGE = 50;
const configSchema = z.object({
  console_url: z.string().trim().refine((u) => vendorUrl(u, ['twistlock.com', 'prismacloud.io']), 'your Prisma Cloud Compute console URL (Runtime Security > System > Utilities)'),
});
const secretSchema = z.object({ access_key: z.string().trim().min(10), secret_key: z.string().min(10) });

interface Vuln { cve?: string; cvss?: number; severity?: string; status?: string; exploit?: string; exploits?: unknown[]; packageName?: string; packageVersion?: string; discovered?: string }
interface HostReport { _id?: string; hostname?: string; osDistro?: string; distro?: string; type?: string; scanTime?: string; labels?: string[]; vulnerabilities?: Vuln[] | null }

export function mapPrismaHost(h: HostReport, now = new Date().toISOString()) {
  const id = h.hostname ?? h._id;
  if (!id) return [];
  const cls = aegisTagClass(h.labels) ?? (/(aws|azure|gcp|cloud)/i.test((h.labels ?? []).join(' ')) ? 'CLOUD_WORKLOAD' : classFromOs('server', h.osDistro, h.distro));
  return (h.vulnerabilities ?? []).filter((v) => v.cve || v.packageName).map((v) => ({
    asset_ref: `prisma:${id}`.slice(0, 300), asset_name: id, asset_class: cls,
    finding_id: `${id}|${v.cve ?? ''}|${v.packageName ?? ''}|${v.packageVersion ?? ''}`.slice(0, 300),
    cve: cveOrNull(v.cve),
    title: [v.packageName, v.packageVersion].filter(Boolean).join(' ').slice(0, 300) || null,
    cvss: cvssOrNull(v.cvss), native_severity: str(v.severity) ?? null,
    exploit_available: (!!v.exploit && !/^(|none)$/i.test(v.exploit)) || (v.exploits ?? []).length > 0,
    status: 'open' as const,
    observed_at: h.scanTime ?? v.discovered ?? now,
  }));
}

const base = (ctx: PullContext) => ctx.config.console_url.replace(/\/+$/, '');

async function token(ctx: PullContext) {
  const body = await requestJson<{ token?: string }>(ctx, LABEL, `${base(ctx)}/api/v1/authenticate`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: ctx.secret.access_key, password: ctx.secret.secret_key }),
  });
  if (!body.token) throw new Error('Prisma Cloud sign-in returned no token');
  return body.token;
}

export const prismaCloud: Adapter = {
  kind: 'prisma-cloud',
  vendor: 'Palo Alto Networks',
  product: 'Prisma Cloud (Compute)',
  reads: ['host vulnerability scan reports (CVE, CVSS, exploit, package) from Prisma Cloud Defenders'],
  permissions: ['Access key of a service account whose role is view-only on Monitor > Vulnerabilities'],
  fields: [
    { name: 'console_url', label: 'Compute console URL', placeholder: 'https://europe-west3.cloud.twistlock.com/eu-1234567' },
    { name: 'access_key', label: 'Access key ID', secret: true },
    { name: 'secret_key', label: 'Secret key', secret: true },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    const t = await token(ctx);
    await requestJson(ctx, LABEL, `${base(ctx)}/api/v1/hosts?limit=1`, { headers: { authorization: `Bearer ${t}` } });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const t = await token(ctx);
    for (let offset = 0; offset < 1_000_000; offset += PAGE) {
      const page: HostReport[] = await requestJson(ctx, LABEL, `${base(ctx)}/api/v1/hosts?offset=${offset}&limit=${PAGE}`, { headers: { authorization: `Bearer ${t}` } });
      const list = Array.isArray(page) ? page : [];
      yield { kind: 'vulnerability', records: list.flatMap((h) => mapPrismaHost(h)), scanned_asset_refs: list.map((h) => h.hostname ?? h._id).filter((x): x is string => !!x).map((x) => `prisma:${x}`.slice(0, 300)), snapshot: true };
      if (list.length < PAGE) break;
    }
  },
};
