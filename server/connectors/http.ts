/** Shared helpers for vendor adapters: JSON requests with rate-limit back-off, and asset hints from vendor inventory. */
import type { PullContext } from './types';

const DAY = 86_400_000;
export const ASSET_CLASSES = ['EXT_WEB', 'EXT_NET', 'IDENTITY_INFRA', 'DATA_STORE', 'OT_ICS', 'CLOUD_WORKLOAD', 'INT_SERVER', 'INT_ENDPOINT'] as const;

export interface AssetHintOut { asset_ref: string; asset_name: string; asset_class: string; control_tags: string[] }

/**
 * Sends a request and returns parsed JSON. Retries 429/503 with Retry-After (max 4 tries). Errors never include
 * credentials, only the path and status. `label` names the product in log lines.
 */
export async function requestJson<T>(ctx: PullContext, label: string, url: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0;; attempt++) {
    const res = await ctx.fetch(url, { ...init, headers: { accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(120_000) });
    if ((res.status === 429 || res.status === 503) && attempt < 4) {
      const wait = Math.min(Number(res.headers.get('retry-after') ?? 15 * (attempt + 1)) * 1000, 120_000);
      ctx.log(`${label}: rate limited, waiting ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new HttpError(res.status, `${label} ${init.method ?? 'GET'} ${new URL(url).pathname} returned ${res.status}` +
        `${res.status === 401 ? ' (credentials rejected)' : res.status === 403 ? ' (permission not granted)' : ''} ${text.slice(0, 200)}`.trimEnd());
    }
    return (await res.json()) as T;
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** An `aegis:<CLASS>` tag set by the customer in their tool overrides inferred classification (GRL 5). */
export function aegisTagClass(tags: unknown): string | undefined {
  const list = Array.isArray(tags) ? tags : [];
  for (const t of list) {
    const v = typeof t === 'string' ? t : (t as { value?: string; name?: string })?.value ?? (t as { name?: string })?.name;
    const m = typeof v === 'string' ? /aegis:([A-Z_]+)$/i.exec(v) : null;
    if (m && (ASSET_CLASSES as readonly string[]).includes(m[1].toUpperCase())) return m[1].toUpperCase();
  }
  return undefined;
}

/** Server vs workstation from whatever the vendor reports (OS name, product type, machine type). */
export function classFromOs(...hints: Array<unknown>): string {
  const s = hints.filter((h) => typeof h === 'string').join(' ').toLowerCase();
  if (/server|linux|unix|domain controller|kubernetes/.test(s) && !/desktop|workstation|laptop/.test(s)) return 'INT_SERVER';
  return 'INT_ENDPOINT';
}

/** GRL 12: EDR protection counts only if the agent checked in within 7 days. */
export function edrControl(lastSeen: unknown, now = Date.now(), active = true): string[] {
  const t = typeof lastSeen === 'number' ? lastSeen : typeof lastSeen === 'string' ? Date.parse(lastSeen) : NaN;
  return [active && Number.isFinite(t) && now - t <= 7 * DAY ? 'EDR_COVERED' : 'UNMANAGED'];
}

export const hostKey = (name: string) => `host:${name.trim().toLowerCase()}`;
export const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
export const num = (v: unknown) => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : undefined; };
export const cvssOrNull = (v: unknown) => { const n = num(v); return n !== undefined && n >= 0 && n <= 10 ? n : null; };
export const cveOrNull = (v: unknown) => { const s = str(v); return s && /^CVE-\d{4}-\d{4,}$/i.test(s) ? s.toUpperCase() : null; };
export const DAY_MS = DAY;

/** https URL whose host is the vendor's domain: an admin-entered URL can never point the server at internal hosts. */
export function vendorUrl(u: string, domains: string[]) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && !url.port && !url.username && domains.some((d) => url.hostname === d || url.hostname.endsWith(`.${d}`));
  } catch { return false; }
}

/** First-sync look-back for alerts (config alert_days, default 30), or the last sync minus 15 minutes of overlap. */
export function alertsFrom(ctx: PullContext, now = Date.now()) {
  const days = Number(ctx.config.alert_days || 30);
  return ctx.since ? new Date(ctx.since.getTime() - 15 * 60_000) : new Date(now - days * DAY);
}

/**
 * URL of a product the customer hosts (Splunk, QRadar, Elasticsearch). https only; never this platform's own containers
 * (single-label names such as "rest" or "db"), localhost, or loopback / link-local / metadata addresses. LAN addresses
 * are allowed because on-premises SIEMs live there. `assertCustomerHost` re-checks the resolved address at sync time.
 */
export function customerUrl(u: string) {
  try {
    const url = new URL(u);
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    const h = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal')) return false;
    if (isBlockedIp(h)) return false;
    return h.includes('.') || h.includes(':');
  } catch { return false; }
}

export function isBlockedIp(ip: string) {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 127 || a === 0 || (a === 169 && b === 254);
  }
  const v6 = ip.toLowerCase();
  return v6 === '::1' || v6 === '::' || v6.startsWith('fe80:') || v6.startsWith('::ffff:127.') || v6.startsWith('::ffff:169.254.');
}

export async function assertCustomerHost(u: string) {
  const { lookup } = await import('node:dns/promises');
  const host = new URL(u).hostname.replace(/^\[|\]$/g, '');
  const addrs = await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error(`cannot resolve ${host}`);
  if (addrs.some((a) => isBlockedIp(a.address))) throw new Error(`${host} resolves to a loopback or link-local address`);
}
