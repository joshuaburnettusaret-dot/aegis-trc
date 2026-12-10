/**
 * ITSM / CMDB - read-only adapters that bring the system of record's asset inventory: which hosts exist, what they are,
 * and how critical they are to the business. Criticality drives the working-default asset value in Model A, so an
 * accurate CMDB moves € figures from defaults toward the organisation's own view. Manual assignments in AEGIS-TRC are
 * never overwritten.
 *
 * ServiceNow: GET {instance}/api/now/table/{table}?sysparm_fields=...&sysparm_query=...&sysparm_limit=&sysparm_offset=
 *   (Table API; default table cmdb_ci_server, which includes its child classes). Basic auth for an integration user
 *   with the snc_read_only role plus read ACLs on the CMDB tables (or the itil role, which can read but should be avoided).
 *   Criticality comes from a field the customer names (e.g. u_business_criticality); values like "1 - most critical".
 * Jira Service Management Assets: POST https://api.atlassian.com/jsm/assets/workspace/{id}/v1/object/aql?startAt&maxResults
 *   (AQL search; read only). Basic auth with an Atlassian account email + API token for a user with Assets viewer access.
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { aegisTagClass, classFromOs, hostKey, requestJson, str, vendorUrl } from './http';

type Crit = 'critical' | 'high' | 'medium' | 'low';
/** Maps common criticality vocabularies (ServiceNow "1 - most critical", Tier 0-3, P1-P4, words) to the platform scale. */
export function toCriticality(v: unknown): Crit | null {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^(1\b|1 -|tier ?0|p1|critical|most critical|mission)/.test(s)) return 'critical';
  if (/^(2\b|2 -|tier ?1|p2|high|somewhat critical|business critical)/.test(s)) return 'high';
  if (/^(3\b|3 -|tier ?2|p3|medium|moderate|less critical)/.test(s)) return 'medium';
  if (/^(4\b|4 -|5\b|tier ?3|p4|low|not critical|non-critical)/.test(s)) return 'low';
  return null;
}

const display = (v: unknown) => (v && typeof v === 'object' ? (v as { display_value?: string; value?: string }).display_value ?? (v as { value?: string }).value : v);

// ---------- ServiceNow ----------
export function mapCi(ci: Record<string, unknown>, critField?: string) {
  const name = str(display(ci.fqdn)) ?? str(display(ci.name)) ?? str(display(ci.ip_address));
  const id = str(display(ci.sys_id));
  if (!name || !id) return null;
  const cls = String(display(ci.sys_class_name) ?? '').replace(/^cmdb_ci_?/, '');
  const asset_class = aegisTagClass([display(ci.u_aegis_class)].filter(Boolean).map((x) => `aegis:${x}`))
    ?? (/database|(^|_)db(_|$)/i.test(cls) ? 'DATA_STORE' : /cloud|vm_instance|aws|azure|gcp/i.test(cls) ? 'CLOUD_WORKLOAD'
      : /computer|pc_hardware|desktop|laptop/i.test(cls) ? 'INT_ENDPOINT' : classFromOs('server', str(display(ci.os))));
  return { asset_ref: hostKey(name), asset_name: name, asset_class, criticality: critField ? toCriticality(display(ci[critField])) : null, _sys_id: id };
}

export const serviceNow: Adapter = {
  kind: 'servicenow-cmdb',
  vendor: 'ServiceNow',
  product: 'CMDB',
  reads: ['configuration items (servers and their subclasses by default) with class and business criticality'],
  permissions: ['Integration user with the snc_read_only role and read access to the CMDB tables (no write roles)'],
  fields: [
    { name: 'instance_url', label: 'Instance URL', placeholder: 'https://example.service-now.com' },
    { name: 'username', label: 'Integration username', secret: true },
    { name: 'password', label: 'Password', secret: true },
    { name: 'table', label: 'CMDB table', optional: true, placeholder: 'cmdb_ci_server' },
    { name: 'criticality_field', label: 'Criticality field', optional: true, placeholder: 'u_business_criticality', help: 'Column holding business criticality on that table.' },
    { name: 'query', label: 'Encoded query filter', optional: true, placeholder: 'operational_status=1' },
  ],
  configSchema: z.object({
    instance_url: z.string().trim().refine((u) => vendorUrl(u, ['service-now.com', 'servicenowservices.com']), 'your https://….service-now.com instance'),
    table: z.string().trim().regex(/^cmdb_ci[a-z0-9_]*$/).optional().or(z.literal('')),
    criticality_field: z.string().trim().regex(/^[a-z][a-z0-9_]{1,79}$/).optional().or(z.literal('')),
    query: z.string().trim().max(500).regex(/^[^\s]*$/).optional().or(z.literal('')),
  }) as unknown as z.ZodType<Record<string, string>>,
  secretSchema: z.object({ username: z.string().trim().min(2), password: z.string().min(6) }),

  async test(ctx) {
    await requestJson(ctx, 'servicenow', `${snBase(ctx)}?sysparm_limit=1&sysparm_fields=sys_id`, { headers: snAuth(ctx) });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const crit = ctx.config.criticality_field || undefined;
    const fields = ['sys_id', 'name', 'fqdn', 'ip_address', 'os', 'sys_class_name', 'u_aegis_class', ...(crit ? [crit] : [])].join(',');
    const query = ['install_status!=7', ctx.config.query].filter(Boolean).join('^'); // 7 = retired
    for (let offset = 0; offset < 2_000_000; offset += 1000) {
      const q = new URLSearchParams({ sysparm_fields: fields, sysparm_query: query, sysparm_limit: '1000', sysparm_offset: String(offset), sysparm_display_value: 'true', sysparm_exclude_reference_link: 'true' });
      const body: { result?: Array<Record<string, unknown>> } = await requestJson(ctx, 'servicenow', `${snBase(ctx)}?${q}`, { headers: snAuth(ctx) });
      const list = body.result ?? [];
      const records = list.map((ci) => mapCi(ci, crit)).filter((x): x is NonNullable<typeof x> => !!x).map(({ _sys_id: _, ...r }) => r);
      if (records.length) yield { kind: 'inventory', records };
      if (list.length < 1000) break;
    }
  },
};

function snBase(ctx: PullContext) { return `${new URL(ctx.config.instance_url).origin}/api/now/table/${ctx.config.table || 'cmdb_ci_server'}`; }
function snAuth(ctx: PullContext) { return { authorization: `Basic ${Buffer.from(`${ctx.secret.username}:${ctx.secret.password}`).toString('base64')}` }; }

// ---------- ServiceNow security incident costs ----------
/** Amount from a ServiceNow field read with sysparm_display_value=all: currency values can look like "USD;1234.5" or "$1,234.50". */
export function snAmount(v: unknown): number | null {
  const raw = v && typeof v === 'object' ? (v as { value?: unknown }).value ?? (v as { display_value?: unknown }).display_value : v;
  const m = /-?\d+(\.\d+)?/.exec(String(raw ?? '').replace(/^[A-Z]{3};/, '').replace(/,/g, ''));
  const n = m ? Number(m[0]) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}
const dv = (v: unknown) => (v && typeof v === 'object' ? (v as { display_value?: string }).display_value : v);
const val = (v: unknown) => (v && typeof v === 'object' ? (v as { value?: string }).value : v);

export function mapIncidentCost(r: Record<string, unknown>, costField: string, secondaryField: string | undefined, currency: 'USD' | 'EUR') {
  const id = str(val(r.sys_id));
  const primary = snAmount(r[costField]) ?? 0;
  const secondary = secondaryField ? snAmount(r[secondaryField]) ?? 0 : 0;
  const opened = str(val(r.opened_at)) ?? str(val(r.sys_created_on));
  if (!id || primary + secondary <= 0 || !opened) return null;
  const ci = str(dv(r.cmdb_ci));
  const when = new Date(opened.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(opened) ? '' : 'Z'));
  if (Number.isNaN(when.getTime())) return null;
  return {
    loss_id: id, title: [str(dv(r.number)), str(dv(r.short_description))].filter(Boolean).join(' ').slice(0, 300) || null,
    // Unmatched or missing CI: counted as an internal server loss (working default) and reported in the sync summary.
    occurred_at: when.toISOString(), asset_ref: ci ? hostKey(ci) : null, asset_class: 'INT_SERVER',
    primary_amount: primary, secondary_amount: secondary, currency,
  };
}

export const serviceNowLosses: Adapter = {
  kind: 'servicenow-incident-costs',
  vendor: 'ServiceNow',
  product: 'Security Incident costs',
  reads: ['security incidents that carry a cost, with the affected configuration item and the date'],
  permissions: ['Integration user with the sn_si.read role (read-only access to security incidents) and read access to the cost fields'],
  fields: [
    { name: 'instance_url', label: 'Instance URL', placeholder: 'https://example.service-now.com' },
    { name: 'username', label: 'Integration username', secret: true },
    { name: 'password', label: 'Password', secret: true },
    { name: 'table', label: 'Incident table', optional: true, placeholder: 'sn_si_incident' },
    { name: 'cost_field', label: 'Direct cost field', placeholder: 'u_total_cost', help: 'Response, recovery, replacement and lost productivity.' },
    { name: 'secondary_cost_field', label: 'Fines and legal cost field', optional: true, placeholder: 'u_regulatory_cost' },
    { name: 'currency', label: 'Currency of those fields', options: [{ value: 'EUR', label: 'EUR' }, { value: 'USD', label: 'USD' }] },
    { name: 'query', label: 'Encoded query filter', optional: true, placeholder: 'state=3' },
  ],
  configSchema: z.object({
    instance_url: z.string().trim().refine((u) => vendorUrl(u, ['service-now.com', 'servicenowservices.com']), 'your https://….service-now.com instance'),
    table: z.string().trim().regex(/^[a-z][a-z0-9_]{1,79}$/).optional().or(z.literal('')),
    cost_field: z.string().trim().regex(/^[a-z][a-z0-9_]{1,79}$/),
    secondary_cost_field: z.string().trim().regex(/^[a-z][a-z0-9_]{1,79}$/).optional().or(z.literal('')),
    currency: z.enum(['USD', 'EUR']),
    query: z.string().trim().max(500).regex(/^[^\s]*$/).optional().or(z.literal('')),
  }) as unknown as z.ZodType<Record<string, string>>,
  secretSchema: z.object({ username: z.string().trim().min(2), password: z.string().min(6) }),

  async test(ctx) {
    await requestJson(ctx, 'servicenow', `${lossBase(ctx)}?sysparm_limit=1&sysparm_fields=sys_id,${ctx.config.cost_field}`, { headers: snAuth(ctx) });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const cost = ctx.config.cost_field;
    const sec = ctx.config.secondary_cost_field || undefined;
    const fields = ['sys_id', 'number', 'short_description', 'cmdb_ci', 'opened_at', 'sys_created_on', cost, ...(sec ? [sec] : [])].join(',');
    // Every incident with a cost: costs are revised while incidents are worked, so the whole set is read each sync.
    const query = [sec ? `${cost}>0^OR${sec}>0` : `${cost}>0`, ctx.config.query, 'ORDERBYopened_at'].filter(Boolean).join('^');
    for (let offset = 0; offset < 200_000; offset += 1000) {
      const q = new URLSearchParams({ sysparm_fields: fields, sysparm_query: query, sysparm_limit: '1000', sysparm_offset: String(offset),
        sysparm_display_value: 'all', sysparm_exclude_reference_link: 'true' });
      const body: { result?: Array<Record<string, unknown>> } = await requestJson(ctx, 'servicenow', `${lossBase(ctx)}?${q}`, { headers: snAuth(ctx) });
      const list = body.result ?? [];
      const records = list.map((r) => mapIncidentCost(r, cost, sec, ctx.config.currency as 'USD' | 'EUR')).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'loss', records };
      if (list.length < 1000) break;
    }
  },
};
function lossBase(ctx: PullContext) { return `${new URL(ctx.config.instance_url).origin}/api/now/table/${ctx.config.table || 'sn_si_incident'}`; }

// ---------- Jira Service Management Assets ----------
interface AssetsObject { id?: string; objectKey?: string; label?: string; objectType?: { name?: string };
  attributes?: Array<{ objectTypeAttribute?: { name?: string }; objectAttributeValues?: Array<{ value?: string; displayValue?: string }> }> }

export function mapAssetsObject(o: AssetsObject, hostAttr: string, critAttr?: string) {
  const attr = (n?: string) => n ? o.attributes?.find((a) => a.objectTypeAttribute?.name?.toLowerCase() === n.toLowerCase())?.objectAttributeValues?.[0] : undefined;
  const hostVal = attr(hostAttr);
  const name = str(hostVal?.displayValue ?? hostVal?.value) ?? str(o.label);
  if (!name || !o.id) return null;
  const critVal = attr(critAttr);
  const t = o.objectType?.name ?? '';
  return {
    asset_ref: hostKey(name), asset_name: name,
    asset_class: /database/i.test(t) ? 'DATA_STORE' : /laptop|desktop|workstation|computer/i.test(t) ? 'INT_ENDPOINT' : /cloud|virtual/i.test(t) ? 'CLOUD_WORKLOAD' : 'INT_SERVER',
    criticality: critVal ? toCriticality(critVal.displayValue ?? critVal.value) : null,
  };
}

export const jiraAssets: Adapter = {
  kind: 'jira-assets',
  vendor: 'Atlassian',
  product: 'Jira Service Management Assets',
  reads: ['asset objects matched by your AQL query, with host name and criticality attributes'],
  permissions: ['Atlassian account with Assets object viewer access only, and an API token for it'],
  fields: [
    { name: 'workspace_id', label: 'Assets workspace ID', placeholder: '00000000-0000-0000-0000-000000000000', help: 'GET https://<site>.atlassian.net/rest/servicedeskapi/assets/workspace shows it.' },
    { name: 'email', label: 'Account email', secret: true },
    { name: 'api_token', label: 'API token', secret: true },
    { name: 'aql', label: 'AQL query', optional: true, placeholder: 'objectType = "Server"' },
    { name: 'host_attribute', label: 'Host name attribute', optional: true, placeholder: 'Hostname' },
    { name: 'criticality_attribute', label: 'Criticality attribute', optional: true, placeholder: 'Criticality' },
  ],
  configSchema: z.object({
    workspace_id: z.string().trim().regex(/^[0-9a-f-]{36}$/i),
    aql: z.string().trim().max(500).optional().or(z.literal('')),
    host_attribute: z.string().trim().max(80).optional().or(z.literal('')),
    criticality_attribute: z.string().trim().max(80).optional().or(z.literal('')),
  }) as unknown as z.ZodType<Record<string, string>>,
  secretSchema: z.object({ email: z.string().trim().email(), api_token: z.string().trim().min(20) }),

  async test(ctx) {
    await aql(ctx, 0, 1);
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    for (let startAt = 0; startAt < 1_000_000; startAt += 500) {
      const body = await aql(ctx, startAt, 500);
      const list = body.values ?? [];
      const records = list.map((o) => mapAssetsObject(o, ctx.config.host_attribute || 'Hostname', ctx.config.criticality_attribute || 'Criticality'))
        .filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'inventory', records };
      if (body.isLast !== false || list.length < 500) break;
    }
  },
};

function aql(ctx: PullContext, startAt: number, maxResults: number) {
  return requestJson<{ values?: AssetsObject[]; isLast?: boolean }>(ctx, 'jira-assets',
    `https://api.atlassian.com/jsm/assets/workspace/${ctx.config.workspace_id}/v1/object/aql?startAt=${startAt}&maxResults=${maxResults}&includeAttributes=true`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${ctx.secret.email}:${ctx.secret.api_token}`).toString('base64')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ qlQuery: ctx.config.aql || 'objectType = "Server"' }),
    });
}
