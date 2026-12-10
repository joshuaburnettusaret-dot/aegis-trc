/**
 * Microsoft Sentinel - read-only adapter via the Azure Monitor Log Analytics query API.
 * Reads the SecurityAlert table, which holds alerts from every product connected to the workspace (Defender, third-party
 * EDR/firewall/identity connectors ...). Alerts map to assets through their Host entities.
 * Access: app registration with the Reader (or Microsoft Sentinel Reader / Log Analytics Reader) role on the workspace.
 * Docs: learn.microsoft.com/azure/azure-monitor/logs/api/access-api
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';

const API = 'https://api.loganalytics.azure.com/v1';
const SCOPE = 'https://api.loganalytics.io/.default';
const PAGE = 20000;
const DAY = 86_400_000;

const configSchema = z.object({
  tenant_id: z.string().trim().regex(/^[0-9a-f-]{36}$/i),
  workspace_id: z.string().trim().regex(/^[0-9a-f-]{36}$/i),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({ client_id: z.string().trim().min(8), client_secret: z.string().min(8) });

async function token(ctx: PullContext) {
  const res = await ctx.fetch(`https://login.microsoftonline.com/${encodeURIComponent(ctx.config.tenant_id)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: ctx.secret.client_id, client_secret: ctx.secret.client_secret, scope: SCOPE, grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`sign-in to Microsoft Entra failed (${body.error ?? res.status})`);
  return body.access_token as string;
}

/** Runs a KQL query (a read; the API uses POST to carry the query text). */
async function query(ctx: PullContext, bearer: string, kql: string): Promise<Record<string, unknown>[]> {
  const res = await ctx.fetch(`${API}/workspaces/${encodeURIComponent(ctx.config.workspace_id)}/query`, {
    method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query: kql }), signal: AbortSignal.timeout(180_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`workspace query returned ${res.status}${res.status === 403 ? ' (Reader role not granted)' : ''}: ${body?.error?.message ?? ''}`.slice(0, 300));
  const t = body.tables?.[0];
  if (!t) return [];
  const cols: string[] = t.columns.map((c: { name: string }) => c.name);
  return t.rows.map((r: unknown[]) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
}

interface HostEntity { Type?: string; type?: string; HostName?: string; DnsDomain?: string; MdatpDeviceId?: string; AzureID?: string; FQDN?: string }

/** Host entity -> asset ref; prefers the Defender device id so Sentinel and Defender data land on the same asset. */
export function hostRef(entitiesJson: unknown, compromised?: unknown): { ref: string; name: string } | null {
  let list: HostEntity[] = [];
  try { list = typeof entitiesJson === 'string' ? JSON.parse(entitiesJson) : Array.isArray(entitiesJson) ? entitiesJson as HostEntity[] : []; } catch { list = []; }
  const host = list.find((e) => (e.Type ?? e.type)?.toLowerCase() === 'host');
  if (host) {
    const fqdn = (host.FQDN ?? (host.HostName ? [host.HostName, host.DnsDomain].filter(Boolean).join('.') : '')).toLowerCase();
    if (host.MdatpDeviceId) return { ref: host.MdatpDeviceId, name: fqdn || host.MdatpDeviceId };
    if (fqdn) return { ref: `dns:${fqdn}`, name: fqdn };
    if (host.AzureID) return { ref: host.AzureID.toLowerCase(), name: host.AzureID.split('/').pop() ?? host.AzureID };
  }
  const c = typeof compromised === 'string' ? compromised.trim().toLowerCase() : '';
  return c && !c.includes('@') ? { ref: `dns:${c}`, name: c } : null;
}

export function mapSentinelAlert(r: Record<string, unknown>) {
  const host = hostRef(r.Entities, r.CompromisedEntity);
  if (!host || !r.SystemAlertId || !r.TimeGenerated) return null;
  return {
    asset_ref: host.ref, asset_name: host.name, alert_id: String(r.SystemAlertId),
    threat_signature: String(r.AlertType || r.AlertName || 'unknown').slice(0, 300),
    native_severity: r.AlertSeverity ? String(r.AlertSeverity) : null,
    detected_at: new Date(String(r.TimeGenerated)).toISOString(),
  };
}

export const microsoftSentinel: Adapter = {
  kind: 'microsoft-sentinel',
  vendor: 'Microsoft',
  product: 'Sentinel',
  reads: ['SecurityAlert table: alerts from every product connected to the workspace, with host entities'],
  permissions: ['Azure role on the Log Analytics workspace: Microsoft Sentinel Reader (or Log Analytics Reader)'],
  fields: [
    { name: 'tenant_id', label: 'Directory (tenant) ID' },
    { name: 'workspace_id', label: 'Log Analytics workspace ID', help: 'Workspace overview page, "Workspace ID" (a GUID).' },
    { name: 'client_id', label: 'Application (client) ID', secret: true },
    { name: 'client_secret', label: 'Client secret', secret: true },
    { name: 'alert_days', label: 'Days of alert history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    const bearer = await token(ctx);
    await query(ctx, bearer, 'SecurityAlert | take 1 | project TimeGenerated');
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const bearer = await token(ctx);
    const days = Number(ctx.config.alert_days || 30);
    // Small overlap with the previous sync: ingestion is idempotent on SystemAlertId.
    let from = ctx.since ? new Date(ctx.since.getTime() - 60 * 60_000) : new Date(Date.now() - days * DAY);
    for (let guard = 0; guard < 200; guard++) {
      const rows = await query(ctx, bearer, [
        'SecurityAlert',
        `| where TimeGenerated > datetime(${from.toISOString()})`,
        '| summarize arg_max(TimeGenerated, *) by SystemAlertId',
        '| project TimeGenerated, SystemAlertId, AlertName, AlertType, AlertSeverity, ProductName, Entities, CompromisedEntity',
        '| order by TimeGenerated asc',
        `| take ${PAGE}`,
      ].join('\n'));
      const records = rows.map(mapSentinelAlert).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
      if (rows.length < PAGE) return;
      from = new Date(String(rows[rows.length - 1].TimeGenerated));
    }
  },
};
