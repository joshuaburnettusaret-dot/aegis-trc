/**
 * Identity and email security - read-only adapters. These tools report threats against people and accounts rather than
 * hosts, so each connection feeds one platform asset that stands for the service under attack (working default, for
 * CIO/CISO review): the identity provider (class IDENTITY_INFRA) or the email service (class EXT_NET).
 *
 * Microsoft Entra ID Protection: GET https://graph.microsoft.com/v1.0/identityProtection/riskDetections?$filter=detectedDateTime ge ...
 *   Application permission IdentityRiskEvent.Read.All only. Dismissed / confirmed-safe detections are skipped.
 * Okta: GET https://{org}/api/v1/logs?since=...&filter=eventType eq "security.threat.detected" or ...   (Link rel="next" paging)
 *   API token created by a Read-only Administrator (tokens inherit the creator's rights).
 * Proofpoint TAP: GET https://tap-api-v2.proofpoint.com/v2/siem/all?format=json&interval=<1 hour>   (Basic auth service
 *   principal; 7-day look-back, 1-hour windows). Delivered threat messages and permitted clicks on threats count as events.
 */
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { alertsFrom, DAY_MS, requestJson, str, vendorUrl } from './http';

// ---------- Microsoft Entra ID Protection ----------
interface RiskDetection { id?: string; riskEventType?: string; riskLevel?: string; riskState?: string; detectedDateTime?: string; userPrincipalName?: string }

export function mapRiskDetection(r: RiskDetection, tenantId: string) {
  if (!r.id || !r.detectedDateTime || /dismissed|confirmedSafe|remediated/i.test(r.riskState ?? '')) return null;
  return {
    asset_ref: `entra:${tenantId}`, asset_name: 'Microsoft Entra ID (identity provider)', asset_class: 'IDENTITY_INFRA' as const,
    alert_id: r.id, threat_signature: (r.riskEventType ?? 'riskDetection').slice(0, 300),
    native_severity: str(r.riskLevel) ?? null, detected_at: r.detectedDateTime,
  };
}

async function graphToken(ctx: PullContext) {
  const res = await ctx.fetch(`https://login.microsoftonline.com/${encodeURIComponent(ctx.config.tenant_id)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: ctx.secret.client_id, client_secret: ctx.secret.client_secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`sign-in to Microsoft Entra failed (${body.error ?? res.status})`);
  return body.access_token as string;
}

export const entraIdProtection: Adapter = {
  kind: 'entra-id-protection',
  vendor: 'Microsoft',
  product: 'Entra ID Protection',
  reads: ['risk detections (leaked credentials, password spray, anomalous sign-ins, token theft ...)'],
  permissions: ['Microsoft Graph application permission IdentityRiskEvent.Read.All only'],
  fields: [
    { name: 'tenant_id', label: 'Directory (tenant) ID', placeholder: '00000000-0000-0000-0000-000000000000' },
    { name: 'client_id', label: 'Application (client) ID', secret: true },
    { name: 'client_secret', label: 'Client secret', secret: true },
    { name: 'alert_days', label: 'Days of history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: z.object({ tenant_id: z.string().trim().regex(/^[0-9a-f-]{36}$/i), alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')) }) as unknown as z.ZodType<Record<string, string>>,
  secretSchema: z.object({ client_id: z.string().trim().min(8), client_secret: z.string().min(8) }),

  async test(ctx) {
    const t = await graphToken(ctx);
    await requestJson(ctx, 'entra', 'https://graph.microsoft.com/v1.0/identityProtection/riskDetections?$top=1', { headers: { authorization: `Bearer ${t}` } });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const t = await graphToken(ctx);
    let url: string | undefined = `https://graph.microsoft.com/v1.0/identityProtection/riskDetections?$filter=${encodeURIComponent(`detectedDateTime ge ${alertsFrom(ctx).toISOString()}`)}&$top=500`;
    for (let guard = 0; url && guard < 5000; guard++) {
      const body: { value?: RiskDetection[]; '@odata.nextLink'?: string } = await requestJson(ctx, 'entra', url, { headers: { authorization: `Bearer ${t}` } });
      const records = (body.value ?? []).map((r) => mapRiskDetection(r, ctx.config.tenant_id)).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
      const next = body['@odata.nextLink'];
      url = next?.startsWith('https://graph.microsoft.com/') ? next : undefined;
    }
  },
};

// ---------- Okta ----------
const OKTA_EVENTS = ['security.threat.detected', 'security.attack.start', 'user.risk.detect', 'security.breached_credential.detected'];
interface OktaEvent { uuid?: string; eventType?: string; severity?: string; published?: string; debugContext?: { debugData?: { risk?: string; riskLevel?: string } } }

export function mapOktaEvent(e: OktaEvent, org: string) {
  if (!e.uuid || !e.published || !OKTA_EVENTS.includes(e.eventType ?? '')) return null;
  const risk = e.debugContext?.debugData?.riskLevel ?? /level=(\w+)/i.exec(e.debugContext?.debugData?.risk ?? '')?.[1];
  return {
    asset_ref: `okta:${org}`, asset_name: `Okta (${org})`, asset_class: 'IDENTITY_INFRA' as const,
    alert_id: e.uuid, threat_signature: e.eventType!,
    // Threat and attack events are High; risk events carry their own level.
    native_severity: e.eventType === 'user.risk.detect' ? (risk ?? 'Medium') : 'High',
    detected_at: e.published,
  };
}

export const okta: Adapter = {
  kind: 'okta',
  vendor: 'Okta',
  product: 'Workforce Identity (ThreatInsight, Identity Threat Protection)',
  reads: ['System Log threat, attack, breached-credential and user-risk events'],
  permissions: ['API token created by an admin with the Read-only Administrator role'],
  fields: [
    { name: 'org_url', label: 'Okta org URL', placeholder: 'https://example.okta.com' },
    { name: 'token', label: 'API token', secret: true },
    { name: 'alert_days', label: 'Days of history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: z.object({
    org_url: z.string().trim().refine((u) => vendorUrl(u, ['okta.com', 'oktapreview.com', 'okta-emea.com', 'okta-gov.com', 'okta.mil']), 'your https://….okta.com org URL'),
    alert_days: z.string().regex(/^\d{1,2}$/).optional().or(z.literal('')),
  }) as unknown as z.ZodType<Record<string, string>>,
  secretSchema: z.object({ token: z.string().trim().min(20) }),

  async test(ctx) {
    await requestJson(ctx, 'okta', `${ctx.config.org_url.replace(/\/+$/, '')}/api/v1/logs?limit=1`, { headers: { authorization: `SSWS ${ctx.secret.token}` } });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const origin = new URL(ctx.config.org_url).origin;
    const org = new URL(ctx.config.org_url).hostname;
    const filter = OKTA_EVENTS.map((t) => `eventType eq "${t}"`).join(' or ');
    // Okta keeps 90 days of System Log.
    const since = new Date(Math.max(alertsFrom(ctx).getTime(), Date.now() - 89 * DAY_MS)).toISOString();
    let url: string | undefined = `${origin}/api/v1/logs?${new URLSearchParams({ since, filter, limit: '1000', sortOrder: 'ASCENDING' })}`;
    for (let guard = 0; url && guard < 2000; guard++) {
      const res: Response = await ctx.fetch(url, { headers: { authorization: `SSWS ${ctx.secret.token}`, accept: 'application/json' }, signal: AbortSignal.timeout(120_000) });
      if (res.status === 429) { await new Promise((r) => setTimeout(r, 30_000)); continue; }
      if (!res.ok) throw new Error(`okta logs returned ${res.status}`);
      const list = (await res.json()) as OktaEvent[];
      const records = list.map((e) => mapOktaEvent(e, org)).filter((x): x is NonNullable<typeof x> => !!x);
      if (records.length) yield { kind: 'detection', records };
      // Polling links keep returning "next"; stop on an empty page. Only follow links on the same org.
      const next: string | undefined = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') ?? '')?.[1];
      url = list.length && next?.startsWith(`${origin}/`) ? next : undefined;
    }
  },
};

// ---------- Proofpoint TAP ----------
interface TapThreat { threatID?: string; threatId?: string; classification?: string; threatStatus?: string; threatTime?: string }
interface TapMessage { GUID?: string; messageTime?: string; threatsInfoMap?: TapThreat[] }
interface TapClick extends TapThreat { GUID?: string; id?: string; clickTime?: string }

export function mapTap(body: { messagesDelivered?: TapMessage[]; clicksPermitted?: TapClick[] }, tenant: string) {
  const asset = { asset_ref: `email:${tenant}`, asset_name: `Email service (${tenant})`, asset_class: 'EXT_NET' as const };
  const out = [];
  for (const m of body.messagesDelivered ?? []) {
    const t = (m.threatsInfoMap ?? []).find((x) => x.threatStatus !== 'falsePositive');
    if (!m.GUID || !m.messageTime || !t) continue;
    // A delivered malicious message reached a mailbox: High. Clicks on a malicious URL that were let through: Critical.
    out.push({ ...asset, alert_id: `msg:${m.GUID}`, threat_signature: `${t.classification ?? 'threat'}:${t.threatID ?? t.threatId ?? ''}`.slice(0, 300), native_severity: 'High', detected_at: m.messageTime });
  }
  for (const c of body.clicksPermitted ?? []) {
    if (!(c.id ?? c.GUID) || !c.clickTime || c.threatStatus === 'falsePositive') continue;
    out.push({ ...asset, alert_id: `click:${c.id ?? c.GUID}`, threat_signature: `${c.classification ?? 'threat'}:${c.threatID ?? ''}`.slice(0, 300), native_severity: 'Critical', detected_at: c.clickTime });
  }
  return out;
}

export const proofpointTap: Adapter = {
  kind: 'proofpoint-tap',
  vendor: 'Proofpoint',
  product: 'Targeted Attack Protection',
  reads: ['malicious messages delivered to users', 'clicks on malicious URLs that were permitted'],
  permissions: ['TAP service credential (principal and secret); service credentials are read-only'],
  fields: [
    { name: 'tenant_label', label: 'Mail domain or tenant name', placeholder: 'example.org' },
    { name: 'principal', label: 'Service principal', secret: true },
    { name: 'secret', label: 'Service secret', secret: true },
  ],
  configSchema: z.object({ tenant_label: z.string().trim().regex(/^[\w.-]{2,100}$/) }) as unknown as z.ZodType<Record<string, string>>,
  secretSchema: z.object({ principal: z.string().trim().min(8), secret: z.string().min(8) }),

  async test(ctx) {
    await requestJson(ctx, 'proofpoint', 'https://tap-api-v2.proofpoint.com/v2/siem/all?format=json&sinceSeconds=60', { headers: tapAuth(ctx) });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const now = Date.now();
    // TAP allows 7 days of look-back in windows of at most 1 hour.
    let from = Math.max(ctx.since ? ctx.since.getTime() - 15 * 60_000 : now - DAY_MS, now - 7 * DAY_MS + 3600_000);
    while (from < now - 30_000) {
      const to = Math.min(from + 3600_000, now);
      const interval = `${new Date(from).toISOString().slice(0, 19)}Z/${new Date(to).toISOString().slice(0, 19)}Z`;
      const body = await requestJson<{ messagesDelivered?: TapMessage[]; clicksPermitted?: TapClick[] }>(ctx, 'proofpoint',
        `https://tap-api-v2.proofpoint.com/v2/siem/all?format=json&interval=${encodeURIComponent(interval)}`, { headers: tapAuth(ctx) });
      const records = mapTap(body ?? {}, ctx.config.tenant_label);
      if (records.length) yield { kind: 'detection', records };
      from = to;
    }
  },
};

function tapAuth(ctx: PullContext) {
  return { authorization: `Basic ${Buffer.from(`${ctx.secret.principal}:${ctx.secret.secret}`).toString('base64')}` };
}
