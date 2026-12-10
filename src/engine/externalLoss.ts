/**
 * Public breach-loss evidence for Model A loss magnitude.
 *
 * Source: reference/vcdb/losses.json, built by scripts/build-vcdb-losses.py from the VERIS Community Database
 * (CC BY-SA 4.0; attribution travels with every result that uses it). Amounts are 2025 US dollars.
 *
 * Public records rarely tie a cost to a specific CVE, so evidence is matched on similar breaches: the same asset class,
 * then the organisation's industry (NAICS sector) and size, widening step by step until enough incidents are found.
 * Only external attack patterns (hacking, malware, social engineering) are used, because Model A values exploitation
 * of vulnerabilities and detected attacks; insider misuse, errors and physical theft are excluded.
 *
 * Blending: the asset-value range and the public range are combined in log space with credibility weight
 * Z = min(maxWeight, n / (n + k)). Public breaches skew to large, newsworthy incidents, so maxWeight keeps
 * the organisation's own asset values in charge (governed parameters, working defaults pending review).
 */
export interface ExternalLossEvent {
  id: string; year: number; classes: string[]; actions: string[]; ransomware: boolean;
  industry: string | null; size: 'small' | 'large' | null; country: string | null;
  total_usd: number; primary_usd: number | null; secondary_usd: number | null; reference: string | null;
}
export interface ExternalLossLibrary {
  source: string; source_url: string; source_commit: string | null; source_date: string | null;
  license: string; license_url: string; attribution: string; currency: 'USD'; price_year: number; events: ExternalLossEvent[];
}
export interface OrgProfile { industry: string | null; size: 'small' | 'large' | null }
export interface ExternalSettings { credibilityK: number; maxWeight: number; minEvents: number }

export type MatchLevel = 'class+industry+size' | 'class+industry' | 'class+size' | 'class' | 'industry+size' | 'all';
export interface RangeEvidence { low: number; high: number; n: number; level: MatchLevel; sample: string[] }

const ATTACKS = new Set(['hacking', 'malware', 'social']);
const Z90 = 1.6448536269514722;

/** NAICS sectors that span several 2-digit codes. */
export function naicsSector(code: string | null | undefined): string | null {
  const two = (code ?? '').slice(0, 2);
  if (!/^\d{2}$/.test(two)) return null;
  if (two === '32' || two === '33') return '31';
  if (two === '45') return '44';
  if (two === '49') return '48';
  return two;
}

/** Employee-count band (VERIS) to the small / large split used for matching. */
export function sizeGroup(band: string | null | undefined): 'small' | 'large' | null {
  if (!band) return null;
  if (['1-10', '11-100', '101-1000'].includes(band)) return 'small';
  if (['1001-10000', '10001-25000', '25001-50000', '50001-100000', '100000+'].includes(band)) return 'large';
  return null;
}
export const EMPLOYEE_BANDS = ['1-10', '11-100', '101-1000', '1001-10000', '10001-25000', '25001-50000', '50001-100000', '100000+'] as const;

/** 90% range of a lognormal fitted to positive amounts (log-space mean and sd; sd floored so a few points stay wide). */
export function fitRange(amounts: number[]): { low: number; high: number } | null {
  const logs = amounts.filter((a) => a > 0).map(Math.log);
  if (logs.length < 2) return null;
  const mu = logs.reduce((s, x) => s + x, 0) / logs.length;
  const sd = Math.max(0.5, Math.sqrt(logs.reduce((s, x) => s + (x - mu) ** 2, 0) / (logs.length - 1)));
  return { low: Math.exp(mu - Z90 * sd), high: Math.exp(mu + Z90 * sd) };
}

function match(lib: ExternalLossLibrary, cls: string, profile: OrgProfile, minEvents: number, metric: (e: ExternalLossEvent) => number | null):
  RangeEvidence | null {
  const pool = lib.events.filter((e) => e.actions.some((a) => ATTACKS.has(a)) && (metric(e) ?? 0) > 0);
  const ind = naicsSector(profile.industry);
  const levels: Array<[MatchLevel, (e: ExternalLossEvent) => boolean]> = [
    ['class+industry+size', (e) => e.classes.includes(cls) && !!ind && naicsSector(e.industry) === ind && !!profile.size && e.size === profile.size],
    ['class+industry', (e) => e.classes.includes(cls) && !!ind && naicsSector(e.industry) === ind],
    ['class+size', (e) => e.classes.includes(cls) && !!profile.size && e.size === profile.size],
    ['class', (e) => e.classes.includes(cls)],
    ['industry+size', (e) => !!ind && naicsSector(e.industry) === ind && !!profile.size && e.size === profile.size],
    ['all', () => true],
  ];
  for (const [level, test] of levels) {
    const hits = pool.filter(test);
    if (hits.length < Math.max(2, minEvents)) continue;
    const r = fitRange(hits.map((e) => metric(e)!));
    if (r) return { ...r, n: hits.length, level, sample: hits.slice(0, 5).map((e) => e.id) };
  }
  return null;
}

/** Evidence for one asset class: primary loss (itemised primary, else total) and secondary loss (itemised only). */
export function externalEvidence(lib: ExternalLossLibrary, cls: string, profile: OrgProfile, s: ExternalSettings) {
  return {
    primary: match(lib, cls, profile, s.minEvents, (e) => e.primary_usd ?? (e.secondary_usd == null ? e.total_usd : null)),
    secondary: match(lib, cls, profile, s.minEvents, (e) => e.secondary_usd),
  };
}

export const credibility = (n: number, s: ExternalSettings) => Math.min(s.maxWeight, n / (n + s.credibilityK));

/** Log-space blend of the value-based range with the public range (converted to the reporting currency). */
export function blendRange(value: { low: number; high: number }, ext: { low: number; high: number }, z: number) {
  const mix = (a: number, b: number) => Math.exp((1 - z) * Math.log(a) + z * Math.log(b));
  return { low: mix(value.low, ext.low), high: mix(value.high, ext.high) };
}
