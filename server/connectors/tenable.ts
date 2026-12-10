/**
 * Tenable Vulnerability Management (Tenable.io / Tenable One) - read-only adapter.
 *
 * Uses the vulnerability export API (an export job is created server-side; no vulnerability or asset data is changed):
 *   POST /vulns/export                      { num_assets, include_plugin_output:false, filters }  -> export_uuid
 *   GET  /vulns/export/{uuid}/status        -> status, chunks_available
 *   GET  /vulns/export/{uuid}/chunks/{id}   -> vulnerability records
 * First sync (or > 7 days since the last): open and reopened findings seen in the past year, as a snapshot.
 * Later syncs: every state change since the last sync, including FIXED, so remediation lowers the risk register.
 * Auth: X-ApiKeys accessKey/secretKey of a user with the Basic [16] role (or the VM export privilege) and Can View on assets.
 * Docs: developer.tenable.com/reference/exports-vulnerabilities
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { aegisTagClass, classFromOs, cveOrNull, cvssOrNull, DAY_MS, requestJson, str } from './http';

const LABEL = 'tenable';
const BASE = 'https://cloud.tenable.com';
const configSchema = z.object({ poll_seconds: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')) });
const secretSchema = z.object({ access_key: z.string().trim().regex(/^[0-9a-f]{64}$/i), secret_key: z.string().trim().regex(/^[0-9a-f]{64}$/i) });

const headers = (ctx: PullContext) => ({ 'x-apikeys': `accessKey=${ctx.secret.access_key};secretKey=${ctx.secret.secret_key}`, 'content-type': 'application/json' });

interface TenableVuln {
  asset?: { uuid?: string; hostname?: string; fqdn?: string | string[]; ipv4?: string | string[]; operating_system?: string[]; device_type?: string; tags?: Array<{ key?: string; value?: string }> };
  plugin?: { id?: number; name?: string; cve?: string[]; cvss3_base_score?: number; cvss_base_score?: number; exploit_available?: boolean };
  port?: { port?: number; protocol?: string };
  severity?: string; state?: string; last_found?: string; last_fixed?: string;
}

const firstOf = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** One record per CVE on the finding (a plugin can cover several); findings without a CVE keep the plugin as their identity. */
export function mapTenable(v: TenableVuln) {
  const a = v.asset ?? {};
  const p = v.plugin ?? {};
  if (!a.uuid || p.id === undefined) return [];
  const name = str(a.hostname) ?? str(firstOf(a.fqdn)) ?? str(firstOf(a.ipv4)) ?? a.uuid;
  const tagClass = aegisTagClass((a.tags ?? []).map((t) => `${t.key}:${t.value}`));
  const base = {
    asset_ref: a.uuid, asset_name: name,
    asset_class: tagClass ?? classFromOs(a.device_type, ...(a.operating_system ?? [])),
    title: (p.name ?? `Tenable plugin ${p.id}`).slice(0, 300),
    cvss: cvssOrNull(p.cvss3_base_score ?? p.cvss_base_score),
    native_severity: str(v.severity) ?? null,
    exploit_available: p.exploit_available === true,
    status: v.state === 'FIXED' ? 'resolved' : 'open',
    observed_at: (v.state === 'FIXED' ? v.last_fixed : v.last_found) ?? new Date().toISOString(),
  };
  const port = v.port?.port ? `:${v.port.port}/${v.port.protocol ?? ''}` : '';
  const cves = (p.cve ?? []).map(cveOrNull).filter((x): x is string => !!x);
  if (!cves.length) return [{ ...base, finding_id: `${a.uuid}|${p.id}${port}`, cve: null }];
  return cves.map((cve) => ({ ...base, finding_id: `${a.uuid}|${p.id}${port}|${cve}`.slice(0, 300), cve: cve as string | null }));
}

export const tenable: Adapter = {
  kind: 'tenable-vm',
  vendor: 'Tenable',
  product: 'Vulnerability Management',
  reads: ['vulnerability findings per asset (CVE, CVSS, exploit available, open/fixed state)'],
  permissions: ['API keys of a user with the Basic role (or the vulnerability export privilege)', 'Can View on the asset groups this entity covers'],
  fields: [
    { name: 'access_key', label: 'Access key', secret: true, help: 'Settings > My Account > API Keys, for a dedicated read-only user.' },
    { name: 'secret_key', label: 'Secret key', secret: true },
    { name: 'poll_seconds', label: 'Export poll interval, seconds', optional: true, placeholder: '10' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    await requestJson(ctx, LABEL, `${BASE}/session`, { headers: headers(ctx) });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const now = Date.now();
    const delta = ctx.since && now - ctx.since.getTime() < 7 * DAY_MS;
    const filters = delta
      ? { state: ['OPEN', 'REOPENED', 'FIXED'], since: Math.floor((ctx.since!.getTime() - 3600_000) / 1000), severity: ['low', 'medium', 'high', 'critical'] }
      : { state: ['OPEN', 'REOPENED'], last_found: Math.floor((now - 365 * DAY_MS) / 1000), severity: ['low', 'medium', 'high', 'critical'] };
    const { export_uuid: id } = await requestJson<{ export_uuid: string }>(ctx, LABEL, `${BASE}/vulns/export`, {
      method: 'POST', headers: headers(ctx), body: JSON.stringify({ num_assets: 500, include_plugin_output: false, filters }),
    });
    if (!/^[\w-]{8,64}$/.test(id ?? '')) throw new Error('tenable export did not return an id');
    const pollMs = Number(ctx.config.poll_seconds || 10) * 1000;
    const done = new Set<number>();
    let first = true;
    let finished = false;
    for (let i = 0; i < 2000 && !finished; i++) {
      const st = await requestJson<{ status: string; chunks_available?: number[] }>(ctx, LABEL, `${BASE}/vulns/export/${id}/status`, { headers: headers(ctx) });
      // Chunks can be fetched while the export is still processing.
      for (const c of st.chunks_available ?? []) {
        if (done.has(c)) continue;
        const rows = await requestJson<TenableVuln[]>(ctx, LABEL, `${BASE}/vulns/export/${id}/chunks/${c}`, { headers: headers(ctx) });
        done.add(c);
        const records = (rows ?? []).flatMap(mapTenable);
        const scanned = [...new Set((rows ?? []).map((r) => r.asset?.uuid).filter((x): x is string => !!x))];
        yield { kind: 'vulnerability', records, scanned_asset_refs: scanned, ...(delta ? {} : { snapshot: true }) };
        first = false;
      }
      if (st.status === 'FINISHED') { finished = true; break; }
      if (['ERROR', 'CANCELLED'].includes(st.status)) throw new Error(`tenable export ${st.status.toLowerCase()}`);
      await new Promise((r) => setTimeout(r, pollMs));
    }
    // An unfinished export must not count as a snapshot, or findings it missed would be marked resolved.
    if (!finished) throw new Error('tenable export did not finish in time');
    if (first) yield { kind: 'vulnerability', records: [], ...(delta ? {} : { snapshot: true }) };
  },
};
