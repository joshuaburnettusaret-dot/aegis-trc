import { mkdtempSync, writeFileSync, utimesSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectStatus } from '../../server/status';
import type { Postgrest } from '../../server/postgrest';

const NOW = Date.parse('2026-12-10T12:00:00Z');
function fakeDb(rows: Record<string, unknown[]>, failOn?: string): Postgrest {
  return { request: async (path: string) => {
    if (failOn && path.startsWith(failOn)) throw new Error('connection refused');
    const key = Object.keys(rows).find((k) => path.startsWith(k));
    return key ? rows[key] : [];
  } } as unknown as Postgrest;
}
const okFetch = (async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;

describe('monitoring status', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'status-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const healthyRows = {
    '/tenants': [{ id: 't' }],
    '/fx_rates': [{ rate_date: '2026-12-09', source: 'ECB' }],
    '/reference_data_loads?source=eq.cisa_kev': [{ loaded_at: '2026-12-10T06:00:00Z', version: '2026.12.09' }],
    '/reference_data_loads?source=eq.first_epss': [{ loaded_at: '2026-12-10T06:00:00Z', version: null }],
    '/connectors': [{ last_status: 'ok', last_sync_at: '2026-12-10T11:50:00Z' }],
  };
  const backup = (hoursOld: number, restoreOk = true) => {
    const f = join(dir, 'aegis-trc-20261210T000000Z.dump');
    writeFileSync(f, 'x'.repeat(100));
    const t = (NOW - hoursOld * 3_600_000) / 1000;
    utimesSync(f, t, t);
    writeFileSync(join(dir, 'restore-check.json'), JSON.stringify({ ok: restoreOk, checked_at: '2026-12-08T00:00:00Z', dump: 'x.dump', reason: 'boom' }));
  };

  it('is ok when every dependency is fresh', async () => {
    backup(3);
    const s = await collectStatus({ db: fakeDb(healthyRows), authUrl: 'http://auth', threatIntel: true, backupDir: dir, now: NOW, fetchImpl: okFetch });
    expect(s.status).toBe('ok');
    expect(s.checks.map((c) => c.name)).toEqual(expect.arrayContaining(['database', 'sign-in service', 'exchange rates', 'backups', 'restore check']));
  });

  it('fails when the database is down or a restore check failed', async () => {
    backup(3, false);
    const s = await collectStatus({ db: fakeDb(healthyRows, '/tenants'), authUrl: 'http://auth', threatIntel: true, backupDir: dir, now: NOW, fetchImpl: okFetch });
    expect(s.status).toBe('fail');
    expect(s.checks.find((c) => c.name === 'database')?.status).toBe('fail');
    expect(s.checks.find((c) => c.name === 'restore check')?.status).toBe('fail');
  });

  it('warns on stale feeds, failing connectors and a late backup', async () => {
    backup(30);
    const s = await collectStatus({
      db: fakeDb({ ...healthyRows, '/fx_rates': [{ rate_date: '2026-12-05', source: 'ECB' }], '/connectors': [{ last_status: 'error', last_sync_at: null }] }),
      authUrl: 'http://auth', threatIntel: false, backupDir: dir, now: NOW, fetchImpl: okFetch,
    });
    expect(s.status).toBe('warn');
    expect(s.checks.find((c) => c.name === 'exchange rates')?.status).toBe('warn');
    expect(s.checks.find((c) => c.name === 'connectors')?.detail).toMatch(/1 failing/);
    expect(s.checks.find((c) => c.name === 'backups')?.status).toBe('warn');
    expect(s.checks.some((c) => /KEV/.test(c.name))).toBe(false);
  });
});
