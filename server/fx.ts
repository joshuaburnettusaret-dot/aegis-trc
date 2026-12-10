import type { Postgrest } from './postgrest';

export const ECB_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
export const ECB_SOURCE = 'ECB euro foreign exchange reference rate';

/** Parses the ECB daily reference-rate XML for the EUR->USD rate. */
export function parseEcbUsd(xml: string): { date: string; rate: number } | null {
  const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  const rate = Number(/currency=['"]USD['"]\s+rate=['"]([0-9.]+)['"]/.exec(xml)?.[1]);
  return date && rate > 0 ? { date, rate } : null;
}

export async function refreshEcbRates(db: Postgrest, log: (msg: string) => void) {
  try {
    const res = await fetch(ECB_URL, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = parseEcbUsd(await res.text());
    if (!parsed) throw new Error('USD rate not found in ECB response');
    await db.request('/fx_rates?on_conflict=rate_date,base,quote', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: [{ rate_date: parsed.date, base: 'EUR', quote: 'USD', rate: parsed.rate, source: ECB_SOURCE }],
    });
    log(`fx: EUR/USD ${parsed.rate} for ${parsed.date}`);
  } catch (e) {
    log(`fx: ECB refresh failed: ${(e as Error).message}`);
  }
}

export interface FxQuote { rate: number; date: string; source: string }

/** Rate to convert an amount from `from` into `to`, using the latest stored EUR/USD rate. */
export async function latestRate(db: Postgrest, from: string, to: string): Promise<FxQuote | null> {
  if (from === to) return { rate: 1, date: new Date().toISOString().slice(0, 10), source: 'same currency' };
  const rows = await db.request<Array<{ rate: number; rate_date: string; source: string }>>(
    '/fx_rates?base=eq.EUR&quote=eq.USD&order=rate_date.desc&limit=1'
  );
  const row = rows[0];
  if (!row) return null;
  const eurUsd = Number(row.rate);
  const rate = from === 'EUR' && to === 'USD' ? eurUsd : 1 / eurUsd;
  return { rate, date: row.rate_date, source: row.source };
}
