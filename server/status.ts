/**
 * Operational status for monitoring (Uptime Kuma, Prometheus blackbox, Zabbix, ...): one JSON
 * document with a check per dependency. Overall "fail" answers 503 so a plain HTTP monitor alerts.
 * Counts and ages only, never customer data.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Postgrest } from './postgrest';

export type Level = 'ok' | 'warn' | 'fail';
export interface Check { name: string; status: Level; detail: string }

const hoursSince = (iso: string | null | undefined, now: number) => (iso ? (now - new Date(iso).getTime()) / 3_600_000 : Infinity);
const worst = (levels: Level[]): Level => (levels.includes('fail') ? 'fail' : levels.includes('warn') ? 'warn' : 'ok');

export interface StatusOptions {
  db: Postgrest;
  authUrl: string;
  threatIntel: boolean;
  backupDir?: string;
  now?: number;
  fetchImpl?: typeof fetch;
}

export async function collectStatus(o: StatusOptions): Promise<{ status: Level; checked_at: string; checks: Check[] }> {
  const now = o.now ?? Date.now();
  const f = o.fetchImpl ?? fetch;
  const checks: Check[] = [];
  const safe = async (name: string, fn: () => Promise<Check>) => {
    try { checks.push(await fn()); } catch (e) { checks.push({ name, status: 'fail', detail: (e as Error).message.slice(0, 200) }); }
  };

  await safe('database', async () => {
    await o.db.request('/tenants?select=id&limit=1');
    return { name: 'database', status: 'ok', detail: 'reachable' };
  });

  await safe('sign-in service', async () => {
    const r = await f(`${o.authUrl}/health`, { signal: AbortSignal.timeout(5000) });
    return { name: 'sign-in service', status: r.ok ? 'ok' : 'fail', detail: r.ok ? 'reachable' : `HTTP ${r.status}` };
  });

  await safe('exchange rates', async () => {
    const rows = await o.db.request<Array<{ rate_date: string; source: string }>>('/fx_rates?select=rate_date,source&order=rate_date.desc&limit=1');
    const age = hoursSince(rows[0]?.rate_date, now) / 24;
    // ECB publishes on TARGET working days: up to 4 days old is normal over a long weekend.
    const status: Level = !rows[0] ? 'warn' : age > 7 ? 'fail' : age > 4 ? 'warn' : 'ok';
    return { name: 'exchange rates', status, detail: rows[0] ? `latest ${rows[0].rate_date} (${rows[0].source})` : 'no rates loaded yet' };
  });

  if (o.threatIntel) {
    for (const source of ['cisa_kev', 'first_epss'] as const) {
      const label = source === 'cisa_kev' ? 'known-exploited list (CISA KEV)' : 'exploit scores (FIRST EPSS)';
      await safe(label, async () => {
        const rows = await o.db.request<Array<{ loaded_at: string; version: string | null }>>(
          `/reference_data_loads?source=eq.${source}&select=loaded_at,version&order=loaded_at.desc&limit=1`);
        const h = hoursSince(rows[0]?.loaded_at, now);
        const status: Level = !rows[0] ? 'warn' : h > 72 ? 'fail' : h > 36 ? 'warn' : 'ok';
        return { name: label, status, detail: rows[0] ? `loaded ${rows[0].loaded_at}${rows[0].version ? ` (version ${rows[0].version})` : ''}` : 'never loaded' };
      });
    }
  }

  await safe('connectors', async () => {
    const rows = await o.db.request<Array<{ last_status: string | null; last_sync_at: string | null }>>(
      '/connectors?enabled=is.true&select=last_status,last_sync_at');
    const failing = rows.filter((r) => r.last_status === 'error').length;
    const stale = rows.filter((r) => r.last_status !== 'error' && hoursSince(r.last_sync_at, now) > 2).length;
    const status: Level = failing > 0 || stale > 0 ? 'warn' : 'ok';
    return { name: 'connectors', status, detail: `${rows.length} enabled, ${failing} failing, ${stale} not synced in 2 hours` };
  });

  if (o.backupDir) {
    const dir = o.backupDir;
    await safe('backups', async () => {
      const names = (await readdir(dir)).filter((n) => /^aegis-trc-.*\.dump$/.test(n)).sort();
      const newest = names.at(-1);
      if (!newest) return { name: 'backups', status: 'fail', detail: 'no backup found' };
      const s = await stat(join(dir, newest));
      const h = (now - s.mtimeMs) / 3_600_000;
      const status: Level = s.size === 0 || h > 50 ? 'fail' : h > 26 ? 'warn' : 'ok';
      return { name: 'backups', status, detail: `newest ${newest}, ${Math.round(h)} h old, ${Math.round(s.size / 1024)} KB` };
    });
    await safe('restore check', async () => {
      const raw = await readFile(join(dir, 'restore-check.json'), 'utf8').catch(() => null);
      if (!raw) return { name: 'restore check', status: 'warn', detail: 'no restore check yet' };
      const r = JSON.parse(raw) as { ok: boolean; checked_at: string; dump: string; reason?: string };
      const d = hoursSince(r.checked_at, now) / 24;
      const status: Level = !r.ok ? 'fail' : d > 9 ? 'warn' : 'ok';
      return { name: 'restore check', status, detail: r.ok ? `${r.dump} restored ${r.checked_at}` : `failed ${r.checked_at}: ${r.reason ?? ''}` };
    });
  }

  return { status: worst(checks.map((c) => c.status)), checked_at: new Date(now).toISOString(), checks };
}
