/**
 * Public exploitation evidence: CISA KEV (CC0) and FIRST EPSS, stored in cve_intel for Model A.
 * Outbound calls go only to the fixed public URLs below (or the operator's mirrors via env), never to tenant-supplied hosts.
 * Set THREAT_INTEL=off for air-gapped installs; the model then uses scanner exploit flags only.
 */
import type { Postgrest } from './postgrest';
import { epssBatches, isCve, parseEpss, parseKev } from '../src/engine/exploitIntel';

export const KEV_URLS = [
  process.env.KEV_URL || 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
  'https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json',
];
export const EPSS_URL = process.env.EPSS_URL || 'https://api.first.org/data/v1/epss';
export const intelEnabled = () => (process.env.THREAT_INTEL ?? 'on').toLowerCase() !== 'off';

type Log = (msg: string) => void;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function upsert(db: Postgrest, rows: object[]) {
  for (let i = 0; i < rows.length; i += 500) {
    await db.request('/cve_intel?on_conflict=cve', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: rows.slice(i, i + 500),
    });
  }
}

export async function refreshKev(db: Postgrest, log: Log) {
  if (!intelEnabled()) return;
  const started = new Date().toISOString();
  for (const url of KEV_URLS) {
    try {
      const feed = await getJson(url) as { catalogVersion?: string };
      const rows = parseKev(feed);
      if (rows.length < 100) throw new Error(`only ${rows.length} entries; refusing a partial catalogue`);
      await upsert(db, rows.map((r) => ({ ...r, kev: true, kev_seen_at: started, updated_at: started })));
      // CVEs that left the catalogue (CISA occasionally removes entries).
      await db.request(`/cve_intel?kev=is.true&kev_seen_at=lt.${encodeURIComponent(started)}`, {
        method: 'PATCH', prefer: 'return=minimal', body: { kev: false, kev_ransomware: false },
      });
      await db.request('/reference_data_loads', {
        method: 'POST', prefer: 'return=minimal',
        body: { source: 'cisa_kev', version: typeof feed.catalogVersion === 'string' ? feed.catalogVersion.slice(0, 40) : null, rows: rows.length },
      });
      log(`intel: KEV ${feed.catalogVersion ?? ''} loaded, ${rows.length} CVEs (${new URL(url).host})`);
      return;
    } catch (e) {
      log(`intel: KEV from ${new URL(url).host} failed: ${(e as Error).message}`);
    }
  }
}

/** Scores the given CVEs, or every CVE on an open finding when none are given. */
export async function refreshEpss(db: Postgrest, log: Log, only?: string[]) {
  if (!intelEnabled()) return;
  try {
    let cves = only?.filter(isCve);
    if (!cves) {
      const set = new Set<string>();
      for (let offset = 0; ; offset += 5000) {
        const rows = await db.request<Array<{ cve: string }>>(
          `/findings?status=eq.open&cve=not.is.null&select=cve&order=cve&limit=5000&offset=${offset}`);
        rows.forEach((r) => isCve(r.cve) && set.add(r.cve.toUpperCase()));
        if (rows.length < 5000) break;
      }
      cves = [...set];
    }
    if (cves.length === 0) return;
    let scored = 0; let date: string | null = null;
    for (const batch of epssBatches([...new Set(cves.map((c) => c.toUpperCase()))])) {
      const rows = parseEpss(await getJson(`${EPSS_URL}?cve=${batch.join(',')}`));
      if (rows.length) await upsert(db, rows.map((r) => ({ ...r, updated_at: new Date().toISOString() })));
      scored += rows.length; date = rows[0]?.epss_date ?? date;
      await sleep(1000); // stay well inside the public API's rate limit
    }
    await db.request('/reference_data_loads', { method: 'POST', prefer: 'return=minimal', body: { source: 'first_epss', version: date, rows: scored } });
    log(`intel: EPSS ${date ?? ''} scored ${scored}/${cves.length} CVEs`);
  } catch (e) {
    log(`intel: EPSS refresh failed: ${(e as Error).message}`);
  }
}

/** Evidence for a set of CVEs, read in batches that keep the URL short. */
export async function loadIntel(db: Postgrest, cves: string[]) {
  const out = new Map<string, { cve: string; kev: boolean; kev_ransomware: boolean; epss: number | null; epss_percentile: number | null }>();
  const list = [...new Set(cves.filter(isCve).map((c) => c.toUpperCase()))];
  const chunks: string[][] = [];
  for (let i = 0; i < list.length; i += 150) chunks.push(list.slice(i, i + 150));
  // A few lookups at a time: thousands of CVEs one request after another took most of a risk run.
  for (let i = 0; i < chunks.length; i += 6) {
    const pages = await Promise.all(chunks.slice(i, i + 6).map((chunk) =>
      db.request<Array<{ cve: string; kev: boolean; kev_ransomware: boolean; epss: string | null; epss_percentile: string | null }>>(
        `/cve_intel?cve=in.(${chunk.join(',')})&select=cve,kev,kev_ransomware,epss,epss_percentile`)));
    for (const r of pages.flat()) {
      out.set(r.cve, { ...r, epss: r.epss == null ? null : Number(r.epss), epss_percentile: r.epss_percentile == null ? null : Number(r.epss_percentile) });
    }
  }
  return out;
}

/** Latest catalogue versions, recorded on each risk run. */
export async function intelProvenance(db: Postgrest) {
  const [kev] = await db.request<Array<{ version: string | null; loaded_at: string }>>(
    '/reference_data_loads?source=eq.cisa_kev&order=loaded_at.desc&limit=1&select=version,loaded_at');
  const [epss] = await db.request<Array<{ version: string | null; loaded_at: string }>>(
    '/reference_data_loads?source=eq.first_epss&order=loaded_at.desc&limit=1&select=version,loaded_at');
  return { kevCatalog: kev?.version ?? null, epssDate: epss?.version ?? null };
}
