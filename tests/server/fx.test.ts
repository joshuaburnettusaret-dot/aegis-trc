import { parseEcbUsd, latestRate } from '../../server/fx';
import type { Postgrest } from '../../server/postgrest';

const sample = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
  <Cube><Cube time='2026-12-09'><Cube currency='USD' rate='1.0842'/><Cube currency='JPY' rate='162.31'/></Cube></Cube>
</gesmes:Envelope>`;

const fakeDb = (rows: unknown[]) => ({ request: async () => rows }) as unknown as Postgrest;

describe('ECB FX', () => {
  it('parses the EUR/USD reference rate and date', () => {
    expect(parseEcbUsd(sample)).toEqual({ date: '2026-12-09', rate: 1.0842 });
  });
  it('returns null when USD is missing', () => {
    expect(parseEcbUsd(sample.replace("currency='USD'", "currency='GBP'"))).toBeNull();
  });
  it('converts in both directions from the stored EUR/USD rate', async () => {
    const db = fakeDb([{ rate: 1.25, rate_date: '2026-12-09', source: 'ECB' }]);
    expect((await latestRate(db, 'EUR', 'USD'))?.rate).toBe(1.25);
    expect((await latestRate(db, 'USD', 'EUR'))?.rate).toBeCloseTo(0.8);
  });
  it('needs no rate for the same currency, and reports a missing rate', async () => {
    expect((await latestRate(fakeDb([]), 'EUR', 'EUR'))?.rate).toBe(1);
    expect(await latestRate(fakeDb([]), 'USD', 'EUR')).toBeNull();
  });
});
