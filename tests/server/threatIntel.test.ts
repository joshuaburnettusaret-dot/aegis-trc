import kevFixture from '../engine/fixtures-kev.json';
import { refreshEpss, refreshKev } from '../../server/threatIntel';
import type { Postgrest } from '../../server/postgrest';

type Call = { path: string; method?: string; body?: unknown };
const recordingDb = (responses: Record<string, unknown> = {}) => {
  const calls: Call[] = [];
  const db = { request: async (path: string, o: { method?: string; body?: unknown } = {}) => {
    calls.push({ path, method: o.method, body: o.body });
    const key = Object.keys(responses).find((k) => path.startsWith(k));
    return key ? responses[key] : null;
  } } as unknown as Postgrest;
  return { db, calls };
};
const okJson = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

describe('threat intel refresh', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; delete process.env.THREAT_INTEL; });

  it('loads KEV, clears entries that left the catalogue, records the version', async () => {
    const big = { ...kevFixture, vulnerabilities: Array.from({ length: 120 }, (_, i) => ({ ...kevFixture.vulnerabilities[i % 3], cveID: `CVE-2024-${20000 + i}` })) };
    global.fetch = jest.fn(async () => okJson(big)) as unknown as typeof fetch;
    const { db, calls } = recordingDb();
    await refreshKev(db, () => {});
    const upsert = calls.find((c) => c.path.startsWith('/cve_intel?on_conflict=cve'));
    expect((upsert?.body as Array<{ kev: boolean }>).length).toBe(120);
    expect((upsert?.body as Array<{ kev: boolean }>)[0].kev).toBe(true);
    expect(calls.some((c) => c.method === 'PATCH' && c.path.startsWith('/cve_intel?kev=is.true&kev_seen_at=lt.'))).toBe(true);
    expect(calls.find((c) => c.path === '/reference_data_loads')?.body).toMatchObject({ source: 'cisa_kev', version: kevFixture.catalogVersion, rows: 120 });
  });

  it('falls back to the GitHub mirror and refuses a suspiciously small catalogue', async () => {
    const fetchMock = jest.fn()
      .mockRejectedValueOnce(new Error('blocked'))
      .mockResolvedValueOnce(okJson(kevFixture)); // only 3 entries
    global.fetch = fetchMock as unknown as typeof fetch;
    const { db, calls } = recordingDb();
    const logs: string[] = [];
    await refreshKev(db, (m) => logs.push(m));
    expect(fetchMock.mock.calls[1][0]).toMatch(/raw\.githubusercontent\.com\/cisagov\/kev-data/);
    expect(calls).toHaveLength(0);
    expect(logs.join('\n')).toMatch(/refusing a partial catalogue/);
  });

  it('scores open-finding CVEs with EPSS', async () => {
    global.fetch = jest.fn(async () => okJson({ data: [{ cve: 'CVE-2024-6387', epss: '0.5', percentile: '0.99', date: '2026-12-09' }] })) as unknown as typeof fetch;
    const { db, calls } = recordingDb({ '/findings': [{ cve: 'CVE-2024-6387' }, { cve: 'junk' }] });
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const p = refreshEpss(db, () => {});
    await jest.runAllTimersAsync();
    await p;
    jest.useRealTimers();
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe('https://api.first.org/data/v1/epss?cve=CVE-2024-6387');
    expect(calls.find((c) => c.path.startsWith('/cve_intel'))?.body).toEqual([expect.objectContaining({ cve: 'CVE-2024-6387', epss: 0.5 })]);
  });

  it('does nothing when switched off', async () => {
    process.env.THREAT_INTEL = 'off';
    global.fetch = jest.fn() as unknown as typeof fetch;
    const { db, calls } = recordingDb();
    await refreshKev(db, () => {}); await refreshEpss(db, () => {});
    expect(global.fetch).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });
});
