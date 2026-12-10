/**
 * Microsoft Defender for Cloud - read-only adapter via Azure Resource Graph (one query API for all subscriptions).
 *
 *   POST https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01  { query, options.$skipToken }
 *  - securityresources type microsoft.security/assessments/subassessments -> per-resource vulnerability findings (VMs,
 *    container images, SQL); CVEs from properties.additionalData.cve[].title / properties.id, severity from status.severity.
 *  - securityresources type microsoft.security/locations/alerts (Active)   -> detections on the affected resource.
 * Access: app registration with the Reader (or Security Reader) role on the subscriptions or management group.
 * Docs: learn.microsoft.com/azure/defender-for-cloud/resource-graph-samples
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { alertsFrom, cveOrNull, cvssOrNull, requestJson, str } from './http';

const LABEL = 'defender-for-cloud';
const ARG = 'https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01';
const configSchema = z.object({
  tenant_id: z.string().trim().regex(/^[0-9a-f-]{36}$/i, 'Directory (tenant) ID'),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ client_id: z.string().trim().min(8), client_secret: z.string().min(8) });

export const VULN_KQL = `securityresources
| where type == 'microsoft.security/assessments/subassessments'
| extend resourceId = tolower(tostring(properties.resourceDetails.id)), sev = tostring(properties.status.severity),
  code = tostring(properties.status.code), vulnId = tostring(properties.id), title = tostring(properties.displayName),
  cves = properties.additionalData.cve, cvss = properties.additionalData.cvss, ts = tostring(properties.timeGenerated)
| where code == 'Unhealthy'
| project id, resourceId, sev, vulnId, title, cves, cvss, ts`;

export const alertKql = (fromIso: string) => `securityresources
| where type =~ 'microsoft.security/locations/alerts'
| where properties.Status in ('Active') and todatetime(properties.TimeGeneratedUtc) >= datetime(${fromIso})
| project id, alertType = tostring(properties.AlertType), severity = tostring(properties.Severity),
  generated = tostring(properties.TimeGeneratedUtc), resourceIds = properties.ResourceIdentifiers, entity = tostring(properties.CompromisedEntity)`;

async function token(ctx: PullContext) {
  const res = await ctx.fetch(`https://login.microsoftonline.com/${encodeURIComponent(ctx.config.tenant_id)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: ctx.secret.client_id, client_secret: ctx.secret.client_secret, scope: 'https://management.azure.com/.default', grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`sign-in to Microsoft Entra failed (${body.error ?? res.status})`);
  return body.access_token as string;
}

async function* rows(ctx: PullContext, bearer: string, query: string): AsyncGenerator<Record<string, unknown>[]> {
  let skip: string | undefined;
  for (let guard = 0; guard < 10_000; guard++) {
    const body: { data?: Record<string, unknown>[]; $skipToken?: string } = await requestJson(ctx, LABEL, ARG, {
      method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query, options: { resultFormat: 'objectArray', $top: 1000, ...(skip ? { $skipToken: skip } : {}) } }),
    });
    yield body.data ?? [];
    skip = body.$skipToken || undefined;
    if (!skip) break;
  }
}

const nameOf = (id: string) => id.split('/').filter(Boolean).pop() ?? id;
const classOf = (id: string) => /virtualmachines|kubernetes|containerregistry|managedclusters/i.test(id) ? 'CLOUD_WORKLOAD'
  : /sql|storageaccounts|cosmos|postgres|mysql/i.test(id) ? 'DATA_STORE' : 'CLOUD_WORKLOAD';

export function mapSubAssessment(r: Record<string, unknown>, now = new Date().toISOString()) {
  const rid = str(r.resourceId);
  if (!rid || !r.id) return [];
  const cveList = Array.isArray(r.cves) ? (r.cves as Array<{ title?: string }>).map((c) => cveOrNull(c?.title)).filter((x): x is string => !!x) : [];
  const own = cveOrNull(r.vulnId);
  const cves = cveList.length ? cveList : own ? [own] : [];
  const cvssObj = r.cvss as Record<string, { base?: number }> | undefined;
  const cvss = cvssOrNull(cvssObj?.['3.0']?.base ?? cvssObj?.['2.0']?.base);
  const base = {
    asset_ref: rid.slice(0, 300), asset_name: nameOf(rid), asset_class: classOf(rid),
    title: (str(r.title) ?? str(r.vulnId) ?? 'Defender for Cloud finding').slice(0, 300),
    cvss, native_severity: str(r.sev) ?? null, exploit_available: false, status: 'open', observed_at: str(r.ts) ?? now,
  };
  const id = String(r.id).toLowerCase();
  return cves.length ? cves.map((cve) => ({ ...base, finding_id: `${id}|${cve}`.slice(-300), cve: cve as string | null }))
    : [{ ...base, finding_id: id.slice(-300), cve: null as string | null }];
}

export function mapCloudAlert(r: Record<string, unknown>) {
  const ids = Array.isArray(r.resourceIds) ? r.resourceIds as Array<{ AzureResourceId?: string; Type?: string }> : [];
  const res = ids.find((x) => x?.AzureResourceId)?.AzureResourceId?.toLowerCase();
  const at = str(r.generated);
  if (!res || !at || !r.id) return null;
  return {
    asset_ref: res.slice(0, 300), asset_name: nameOf(res), asset_class: classOf(res),
    alert_id: String(r.id).toLowerCase().slice(-300), threat_signature: (str(r.alertType) ?? 'unknown').slice(0, 300),
    native_severity: str(r.severity) ?? null, detected_at: at,
  };
}

export const defenderForCloud: Adapter = {
  kind: 'defender-for-cloud',
  vendor: 'Microsoft',
  product: 'Defender for Cloud',
  reads: ['vulnerability findings per Azure (and connected AWS/GCP) resource', 'active Defender for Cloud security alerts per resource'],
  permissions: ['Azure role Reader or Security Reader on the subscriptions or management group (nothing else)'],
  fields: [
    { name: 'tenant_id', label: 'Directory (tenant) ID', placeholder: '00000000-0000-0000-0000-000000000000' },
    { name: 'client_id', label: 'Application (client) ID', secret: true },
    { name: 'client_secret', label: 'Client secret', secret: true },
    { name: 'alert_days', label: 'Days of alert history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    const t = await token(ctx);
    for await (const _ of rows(ctx, t, 'securityresources | take 1')) break;
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const t = await token(ctx);
    let first = true;
    for await (const page of rows(ctx, t, VULN_KQL)) {
      // Resource Graph holds current state only: every sync is a full snapshot of unhealthy findings.
      yield { kind: 'vulnerability', records: page.flatMap((r) => mapSubAssessment(r)), snapshot: true };
      first = false;
    }
    if (first) yield { kind: 'vulnerability', records: [], snapshot: true };
    for await (const page of rows(ctx, t, alertKql(alertsFrom(ctx).toISOString()))) {
      const records = page.map(mapCloudAlert).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
    }
  },
};
