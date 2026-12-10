/**
 * Google Security Operations (SecOps / Chronicle SIEM) - read-only adapter. Least-verified adapter in this group:
 * request shapes follow the v1alpha REST reference; confirm against a live instance before customers rely on it.
 *
 * Reads, with a service account holding only roles/chronicle.viewer (Chronicle API Viewer):
 *  - Rules:       GET {base}/rules?pageSize=1000                                      (rule ids)
 *  - Detections:  GET {base}/legacy:legacySearchDetections?ruleId=<id>@-&alertState=ALERTING&startTime&endTime&pageSize
 *    base = https://{location}-chronicle.googleapis.com/v1alpha/projects/{project}/locations/{location}/instances/{instance}
 * Detections map to the host names in their UDM events (principal / target hostname or asset hostname).
 * Auth: service-account JWT exchanged at oauth2.googleapis.com for a cloud-platform token.
 */
import { createSign } from 'node:crypto';
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { alertsFrom, hostKey, requestJson, str } from './http';

const LABEL = 'google-secops';
export const SECOPS_LOCATIONS = ['us', 'europe', 'eu', 'europe-west2', 'europe-west3', 'europe-west6', 'europe-west9', 'asia-southeast1', 'asia-south1',
  'australia-southeast1', 'me-central2', 'me-west1', 'northamerica-northeast2', 'southamerica-east1', 'asia-northeast1'];

const configSchema = z.object({
  location: z.enum(SECOPS_LOCATIONS as [string, ...string[]]),
  project_id: z.string().trim().regex(/^[a-z][a-z0-9-]{4,29}$/),
  instance_id: z.string().trim().regex(/^[0-9a-f-]{36}$/i, 'SecOps customer ID (a GUID)'),
  alert_days: z.string().regex(/^\d{1,3}$/).optional().or(z.literal('')),
});
const secretSchema = z.object({
  service_account_json: z.string().trim().refine((s) => {
    try { const j = JSON.parse(s); return typeof j.client_email === 'string' && typeof j.private_key === 'string' && j.private_key.includes('PRIVATE KEY'); } catch { return false; }
  }, 'service account key JSON'),
});

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

export function serviceAccountAssertion(sa: { client_email: string; private_key: string }, now = Math.floor(Date.now() / 1000)) {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(sa.private_key);
  return `${header}.${claims}.${b64url(sig)}`;
}

async function token(ctx: PullContext) {
  const sa = JSON.parse(ctx.secret.service_account_json);
  const res = await ctx.fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: serviceAccountAssertion(sa) }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`Google sign-in failed (${body.error ?? res.status})`);
  return body.access_token as string;
}

const base = (c: Record<string, string>) =>
  `https://${c.location}-chronicle.googleapis.com/v1alpha/projects/${c.project_id}/locations/${c.location}/instances/${c.instance_id}`;

interface UdmNoun { hostname?: string; asset?: { hostname?: string } }
interface Detection {
  id?: string; detectionTime?: string; createdTime?: string;
  detection?: Array<{ ruleName?: string; ruleId?: string; severity?: string }>;
  collectionElements?: Array<{ references?: Array<{ event?: { principal?: UdmNoun; target?: UdmNoun } }> }>;
}

export function mapDetection(d: Detection) {
  const at = d.detectionTime ?? d.createdTime;
  if (!d.id || !at) return [];
  const hosts = new Set<string>();
  for (const el of d.collectionElements ?? []) for (const r of el.references ?? []) {
    for (const n of [r.event?.principal, r.event?.target]) {
      const h = str(n?.hostname) ?? str(n?.asset?.hostname);
      if (h) hosts.add(h);
    }
  }
  const sr = d.detection?.[0];
  return [...hosts].slice(0, 20).map((h) => ({
    asset_ref: hostKey(h), asset_name: h,
    alert_id: `${d.id}:${h.toLowerCase()}`.slice(0, 300),
    threat_signature: (sr?.ruleId ?? sr?.ruleName ?? 'unknown').slice(0, 300),
    native_severity: sr?.severity ?? null,
    detected_at: at,
  }));
}

export const googleSecOps: Adapter = {
  kind: 'google-secops',
  vendor: 'Google',
  product: 'Security Operations (SIEM)',
  reads: ['alerting rule detections with the host names in their events'],
  permissions: ['Service account with the Chronicle API Viewer role (roles/chronicle.viewer) only'],
  fields: [
    { name: 'location', label: 'SecOps region', options: SECOPS_LOCATIONS.map((l) => ({ value: l, label: l })) },
    { name: 'project_id', label: 'Google Cloud project ID', placeholder: 'my-secops-project' },
    { name: 'instance_id', label: 'SecOps customer ID', placeholder: '00000000-0000-0000-0000-000000000000', help: 'SIEM Settings > Profile.' },
    { name: 'service_account_json', label: 'Service account key (JSON)', secret: true },
    { name: 'alert_days', label: 'Days of detection history on first sync', optional: true, placeholder: '30' },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema,

  async test(ctx) {
    const t = await token(ctx);
    await requestJson(ctx, LABEL, `${base(ctx.config)}/rules?pageSize=1`, { headers: { authorization: `Bearer ${t}` } });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const h = { authorization: `Bearer ${await token(ctx)}` };
    const ruleIds: string[] = [];
    let pageToken: string | undefined;
    do {
      const body: { rules?: Array<{ name?: string }>; nextPageToken?: string } = await requestJson(ctx, LABEL,
        `${base(ctx.config)}/rules?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`, { headers: h });
      for (const r of body.rules ?? []) { const id = r.name?.split('/').pop(); if (id) ruleIds.push(id); }
      pageToken = body.nextPageToken || undefined;
    } while (pageToken);

    const start = alertsFrom(ctx).toISOString();
    const end = new Date().toISOString();
    for (const id of ruleIds) {
      pageToken = undefined;
      do {
        const q = new URLSearchParams({ ruleId: `${id}@-`, alertState: 'ALERTING', startTime: start, endTime: end, listBasis: 'DETECTION_TIME', pageSize: '1000',
          ...(pageToken ? { pageToken } : {}) });
        const body: { detections?: Detection[]; nextPageToken?: string } = await requestJson(ctx, LABEL, `${base(ctx.config)}/legacy:legacySearchDetections?${q}`, { headers: h });
        const records = (body.detections ?? []).flatMap(mapDetection);
        if (records.length) yield { kind: 'detection', records };
        pageToken = body.nextPageToken || undefined;
      } while (pageToken);
    }
  },
};
