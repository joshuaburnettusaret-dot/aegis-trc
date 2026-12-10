/**
 * Microsoft Defender for Endpoint + Microsoft Sentinel (via Defender XDR / Microsoft Graph) - read-only adapter.
 *
 * Reads (GET only):
 *  - Devices:          GET {mde}/api/machines                                   (Machine.Read.All)
 *  - Vulnerabilities:  GET {mde}/api/machines/SoftwareVulnerabilitiesByMachine  (full export)        (Vulnerability.Read.All)
 *                      GET {mde}/api/machines/SoftwareVulnerabilityChangesByMachine?sinceTime=...  (delta, max 14 days)
 *  - Alerts:           GET https://graph.microsoft.com/v1.0/security/alerts_v2   (SecurityAlert.Read.All)
 *                      Includes Defender for Endpoint and Microsoft Sentinel alerts (Sentinel workspaces connected to the
 *                      Defender portal). Alerts are mapped to devices through their deviceEvidence.
 * Docs: learn.microsoft.com/defender-endpoint/api/get-assessment-software-vulnerabilities, learn.microsoft.com/graph/api/security-list-alerts_v2
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { vendorUrl } from './http';

const MDE_SCOPE = 'https://api.securitycenter.microsoft.com/.default';
const GRAPH_SCOPE = 'https://graph.microsoft.com/.default';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const EXPLOITABLE = new Set(['ExploitIsPublic', 'ExploitIsVerified', 'ExploitIsInKit']);
const DAY = 86_400_000;

const configSchema = z.object({
  tenant_id: z.string().trim().regex(/^[0-9a-f-]{36}$/i, 'Directory (tenant) ID'),
  api_base: z.string().trim().refine((u) => vendorUrl(u, ['security.microsoft.com', 'securitycenter.microsoft.com']), 'a Microsoft Defender API URL').optional().or(z.literal('')),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ client_id: z.string().trim().min(8), client_secret: z.string().min(8) });

async function token(ctx: PullContext, scope: string) {
  const res = await ctx.fetch(`https://login.microsoftonline.com/${encodeURIComponent(ctx.config.tenant_id)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: ctx.secret.client_id, client_secret: ctx.secret.client_secret, scope, grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`sign-in to Microsoft Entra failed (${body.error ?? res.status})`);
  return body.access_token as string;
}

async function get<T>(ctx: PullContext, url: string, bearer: string): Promise<T> {
  for (let attempt = 0;; attempt++) {
    const res = await ctx.fetch(url, { headers: { authorization: `Bearer ${bearer}`, accept: 'application/json' }, signal: AbortSignal.timeout(120_000) });
    if (res.status === 429 && attempt < 4) {
      const wait = Number(res.headers.get('retry-after') ?? 30) * 1000;
      ctx.log(`defender: rate limited, waiting ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, Math.min(wait, 120_000)));
      continue;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GET ${new URL(url).pathname} returned ${res.status}${res.status === 403 ? ' (permission not granted)' : ''} ${text.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }
}

async function* pages<T>(ctx: PullContext, first: string, bearer: string): AsyncGenerator<T[]> {
  let url: string | undefined = first;
  while (url) {
    const body: { value?: T[]; '@odata.nextLink'?: string } = await get(ctx, url, bearer);
    yield body.value ?? [];
    url = body['@odata.nextLink'];
  }
}

/** Case-insensitive property read: the export documents PascalCase, the examples return camelCase. */
const prop = (o: Record<string, unknown>, name: string) => {
  if (name in o) return o[name];
  const lower = name.charAt(0).toLowerCase() + name.slice(1);
  return o[lower];
};
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

interface Machine { id: string; computerDnsName?: string; osPlatform?: string; lastSeen?: string; onboardingStatus?: string; healthStatus?: string; machineTags?: string[] }

/** Vendor-tag inference (GRL 5): OS platform and Aegis machine tags; EDR active only if seen within 7 days (GRL 12). */
export function machineHint(m: Machine, now = Date.now()) {
  const tag = (m.machineTags ?? []).map((t) => /^aegis:([A-Z_]+)$/i.exec(t)?.[1]?.toUpperCase()).find(Boolean);
  const os = (m.osPlatform ?? '').toLowerCase();
  const asset_class = tag && ['EXT_WEB', 'EXT_NET', 'IDENTITY_INFRA', 'DATA_STORE', 'OT_ICS', 'CLOUD_WORKLOAD', 'INT_SERVER', 'INT_ENDPOINT'].includes(tag)
    ? tag : os.includes('server') || os === 'linux' ? 'INT_SERVER' : 'INT_ENDPOINT';
  const active = m.onboardingStatus === 'Onboarded' && m.healthStatus !== 'Inactive' && !!m.lastSeen && now - Date.parse(m.lastSeen) <= 7 * DAY;
  return { asset_ref: m.id, asset_name: m.computerDnsName || m.id, asset_class, control_tags: [active ? 'EDR_COVERED' : 'UNMANAGED'] };
}

export function mapVulnerability(v: Record<string, unknown>, observedAt: string, hints: Map<string, ReturnType<typeof machineHint>>) {
  const deviceId = str(prop(v, 'DeviceId'));
  const cve = str(prop(v, 'CveId'));
  if (!deviceId || !cve) return null;
  const vendor = str(prop(v, 'SoftwareVendor')) ?? '';
  const name = str(prop(v, 'SoftwareName')) ?? '';
  const version = str(prop(v, 'SoftwareVersion')) ?? '';
  const status = str(prop(v, 'Status'));
  const cvss = Number(prop(v, 'CvssScore'));
  const hint = hints.get(deviceId);
  return {
    asset_ref: deviceId,
    asset_name: hint?.asset_name ?? str(prop(v, 'DeviceName')) ?? deviceId,
    ...(hint ? { asset_class: hint.asset_class, control_tags: hint.control_tags } : {}),
    finding_id: [deviceId, cve, vendor, name, version].join('|').slice(0, 300),
    cve: /^CVE-\d{4}-\d{4,}$/i.test(cve) ? cve : null,
    title: [vendor, name, version].filter(Boolean).join(' ').slice(0, 300) || null,
    cvss: Number.isFinite(cvss) && cvss >= 0 && cvss <= 10 ? cvss : null,
    native_severity: str(prop(v, 'VulnerabilitySeverityLevel')) ?? null,
    exploit_available: EXPLOITABLE.has(String(prop(v, 'ExploitabilityLevel'))),
    status: status === 'Fixed' ? 'resolved' : 'open',
    observed_at: str(prop(v, 'EventTimestamp')) ?? observedAt,
  };
}

interface GraphAlert {
  id: string; title?: string; severity?: string; createdDateTime?: string; detectorId?: string; serviceSource?: string;
  evidence?: Array<{ '@odata.type'?: string; mdeDeviceId?: string; deviceDnsName?: string }>;
}

export function mapAlert(a: GraphAlert, hints: Map<string, ReturnType<typeof machineHint>>) {
  const dev = (a.evidence ?? []).find((e) => e['@odata.type']?.endsWith('deviceEvidence') && (e.mdeDeviceId || e.deviceDnsName));
  if (!dev || !a.createdDateTime) return null;
  const ref = dev.mdeDeviceId || `dns:${dev.deviceDnsName!.toLowerCase()}`;
  const hint = dev.mdeDeviceId ? hints.get(dev.mdeDeviceId) : undefined;
  return {
    asset_ref: ref,
    asset_name: hint?.asset_name ?? dev.deviceDnsName ?? ref,
    ...(hint ? { asset_class: hint.asset_class, control_tags: hint.control_tags } : {}),
    alert_id: a.id,
    threat_signature: (a.detectorId || a.title || 'unknown').slice(0, 300),
    native_severity: a.severity ?? null,
    detected_at: a.createdDateTime,
  };
}

export const microsoftDefender: Adapter = {
  kind: 'microsoft-defender',
  vendor: 'Microsoft',
  product: 'Defender for Endpoint + Sentinel',
  reads: ['devices and onboarding status', 'software vulnerabilities per device (CVE, CVSS, exploitability)', 'Defender XDR and Sentinel alerts with device evidence'],
  permissions: [
    'WindowsDefenderATP (Microsoft Threat Protection) application permission: Machine.Read.All',
    'WindowsDefenderATP application permission: Vulnerability.Read.All',
    'Microsoft Graph application permission: SecurityAlert.Read.All',
  ],
  fields: [
    { name: 'tenant_id', label: 'Directory (tenant) ID', placeholder: '00000000-0000-0000-0000-000000000000' },
    { name: 'client_id', label: 'Application (client) ID', secret: true, help: 'App registration with the read-only permissions above, admin-consented.' },
    { name: 'client_secret', label: 'Client secret', secret: true },
    { name: 'api_base', label: 'Defender API base URL', optional: true, placeholder: 'https://api.security.microsoft.com', help: 'Only for a regional endpoint, e.g. https://eu.api.security.microsoft.com' },
    { name: 'alert_days', label: 'Days of alert history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    const base = ctx.config.api_base || 'https://api.security.microsoft.com';
    const mde = await token(ctx, MDE_SCOPE);
    await get(ctx, `${base}/api/machines?$top=1`, mde);
    await get(ctx, `${base}/api/machines/SoftwareVulnerabilitiesByMachine?$top=1`, mde);
    const graph = await token(ctx, GRAPH_SCOPE);
    await get(ctx, `${GRAPH}/security/alerts_v2?$top=1`, graph);
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const base = ctx.config.api_base || 'https://api.security.microsoft.com';
    const now = new Date();
    const mde = await token(ctx, MDE_SCOPE);

    const hints = new Map<string, ReturnType<typeof machineHint>>();
    for await (const page of pages<Machine>(ctx, `${base}/api/machines`, mde)) {
      for (const m of page) hints.set(m.id, machineHint(m, now.getTime()));
    }
    const onboarded = [...hints.values()].map((h) => h.asset_ref);

    // Delta when the last sync is recent enough (API limit 14 days); otherwise a full snapshot.
    const delta = ctx.since && now.getTime() - ctx.since.getTime() < 13 * DAY;
    const vulnUrl = delta
      ? `${base}/api/machines/SoftwareVulnerabilityChangesByMachine?pageSize=50000&sinceTime=${encodeURIComponent(new Date(ctx.since!.getTime() - 6 * 3600_000).toISOString())}`
      : `${base}/api/machines/SoftwareVulnerabilitiesByMachine?pageSize=50000`;
    let first = true;
    for await (const page of pages<Record<string, unknown>>(ctx, vulnUrl, mde)) {
      const records = page.map((v) => mapVulnerability(v, now.toISOString(), hints)).filter((x): x is NonNullable<typeof x> => !!x);
      yield { kind: 'vulnerability', records, ...(first ? { scanned_asset_refs: onboarded } : {}), ...(delta ? {} : { snapshot: true }) };
      first = false;
    }
    if (first) yield { kind: 'vulnerability', records: [], scanned_asset_refs: onboarded, ...(delta ? {} : { snapshot: true }) };

    const graph = await token(ctx, GRAPH_SCOPE);
    const days = Number(ctx.config.alert_days || 30);
    const from = ctx.since ? new Date(ctx.since.getTime() - 15 * 60_000) : new Date(now.getTime() - days * DAY);
    const alertUrl = `${GRAPH}/security/alerts_v2?$filter=${encodeURIComponent(`createdDateTime ge ${from.toISOString()}`)}&$top=500`;
    for await (const page of pages<GraphAlert>(ctx, alertUrl, graph)) {
      const records = page.map((a) => mapAlert(a, hints)).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
    }
  },
};
