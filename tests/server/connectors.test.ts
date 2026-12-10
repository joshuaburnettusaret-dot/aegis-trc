import { machineHint, mapVulnerability, mapAlert, microsoftDefender } from '../../server/connectors/microsoftDefender';
import { hostRef, mapSentinelAlert, microsoftSentinel } from '../../server/connectors/microsoftSentinel';
import { seal, open } from '../../server/connectors/crypto';
import { IngestRequest } from '../../src/engine/ingestSchema';
import type { PullContext, AdapterBatch } from '../../server/connectors/types';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const now = Date.parse('2026-12-10T12:00:00Z');

describe('connector credential encryption', () => {
  const key = 'a'.repeat(64);
  it('round-trips and detects tampering', () => {
    const box = seal({ client_secret: 's3cret' }, key);
    expect(JSON.stringify(box)).not.toContain('s3cret');
    expect(open(box, key)).toEqual({ client_secret: 's3cret' });
    expect(() => open({ ...box, data: Buffer.from('x').toString('base64') }, key)).toThrow();
    expect(() => open(box, 'b'.repeat(64))).toThrow();
  });
});

describe('Microsoft Defender mapping', () => {
  const m = { id: 'dev1', computerDnsName: 'srv01.contoso.local', osPlatform: 'WindowsServer2019', onboardingStatus: 'Onboarded', healthStatus: 'Active', lastSeen: '2026-12-09T00:00:00Z' };
  it('infers class and EDR coverage (GRL 12: 7-day check-in)', () => {
    expect(machineHint(m, now)).toMatchObject({ asset_class: 'INT_SERVER', control_tags: ['EDR_COVERED'] });
    expect(machineHint({ ...m, lastSeen: '2026-11-01T00:00:00Z' }, now).control_tags).toEqual(['UNMANAGED']);
    expect(machineHint({ ...m, osPlatform: 'Windows11' }, now).asset_class).toBe('INT_ENDPOINT');
    expect(machineHint({ ...m, machineTags: ['aegis:EXT_WEB'] }, now).asset_class).toBe('EXT_WEB');
  });
  it('maps vulnerability export records (PascalCase or camelCase) to the adapter contract', () => {
    const hints = new Map([['dev1', machineHint(m, now)]]);
    const v = mapVulnerability({ DeviceId: 'dev1', CveId: 'CVE-2024-6387', CvssScore: 8.1, ExploitabilityLevel: 'ExploitIsPublic', VulnerabilitySeverityLevel: 'High',
      SoftwareVendor: 'openbsd', SoftwareName: 'openssh', SoftwareVersion: '9.6' }, '2026-12-10T12:00:00Z', hints)!;
    expect(v).toMatchObject({ asset_ref: 'dev1', asset_name: 'srv01.contoso.local', cve: 'CVE-2024-6387', cvss: 8.1, exploit_available: true, status: 'open' });
    const fixed = mapVulnerability({ deviceId: 'dev1', cveId: 'CVE-2024-6387', exploitabilityLevel: 'NoExploit', status: 'Fixed', eventTimestamp: '2026-12-10T06:00:00Z' }, 'x', hints)!;
    expect(fixed).toMatchObject({ status: 'resolved', exploit_available: false, observed_at: '2026-12-10T06:00:00Z' });
    expect(IngestRequest.safeParse({ kind: 'vulnerability', entity_id: '00000000-0000-4000-8000-000000000001', source_system: 'Microsoft Defender', records: [v, fixed] }).success).toBe(true);
  });
  it('maps Graph alerts through device evidence and skips alerts without a device', () => {
    const a = mapAlert({ id: 'da1', title: 'Suspicious execution', severity: 'high', createdDateTime: '2026-12-10T10:00:00Z', detectorId: 'det-1',
      evidence: [{ '@odata.type': '#microsoft.graph.security.deviceEvidence', mdeDeviceId: 'dev1', deviceDnsName: 'srv01' }] }, new Map())!;
    expect(a).toMatchObject({ asset_ref: 'dev1', alert_id: 'da1', threat_signature: 'det-1', native_severity: 'high' });
    expect(mapAlert({ id: 'x', createdDateTime: '2026-12-10T10:00:00Z', evidence: [] }, new Map())).toBeNull();
  });
  it('pulls devices, a full vulnerability snapshot and alerts with paging', async () => {
    const calls: string[] = [];
    const fetch = (async (url: string) => {
      calls.push(String(url));
      const u = String(url);
      if (u.includes('/oauth2/v2.0/token')) return json({ access_token: 't' });
      if (u.endsWith('/api/machines')) return json({ value: [m], '@odata.nextLink': 'https://api.security.microsoft.com/api/machines?page=2' });
      if (u.includes('/api/machines?page=2')) return json({ value: [{ ...m, id: 'dev2', osPlatform: 'Windows11' }] });
      if (u.includes('SoftwareVulnerabilitiesByMachine')) return json({ value: [{ DeviceId: 'dev1', CveId: 'CVE-2024-6387', CvssScore: 8.1, ExploitabilityLevel: 'ExploitIsVerified' }] });
      if (u.includes('alerts_v2')) return json({ value: [{ id: 'a1', severity: 'high', createdDateTime: '2026-12-10T10:00:00Z', evidence: [{ '@odata.type': '#microsoft.graph.security.deviceEvidence', mdeDeviceId: 'dev2' }] }] });
      return json({}, 404);
    }) as unknown as typeof globalThis.fetch;
    const ctx: PullContext = { config: { tenant_id: '11111111-1111-1111-1111-111111111111' }, secret: { client_id: 'clientid1', client_secret: 'secret123' }, since: null, fetch, log: () => {} };
    const batches: AdapterBatch[] = [];
    for await (const b of microsoftDefender.pull(ctx)) batches.push(b);
    expect(batches[0]).toMatchObject({ kind: 'vulnerability', snapshot: true, scanned_asset_refs: ['dev1', 'dev2'] });
    expect(batches[1]).toMatchObject({ kind: 'detection' });
    expect((batches[1].records[0] as { asset_class: string }).asset_class).toBe('INT_ENDPOINT');
    expect(calls.every((c) => !c.includes('/api/') || !c.match(/POST/))).toBe(true);
  });
  it('uses the delta export when the last sync is recent', async () => {
    const urls: string[] = [];
    const fetch = (async (url: string) => { urls.push(String(url)); return String(url).includes('token') ? json({ access_token: 't' }) : json({ value: [] }); }) as unknown as typeof globalThis.fetch;
    const ctx: PullContext = { config: { tenant_id: '11111111-1111-1111-1111-111111111111' }, secret: { client_id: 'clientid1', client_secret: 'secret123' }, since: new Date(Date.now() - 3600_000), fetch, log: () => {} };
    const out: AdapterBatch[] = [];
    for await (const b of microsoftDefender.pull(ctx)) out.push(b);
    expect(urls.some((u) => u.includes('SoftwareVulnerabilityChangesByMachine') && u.includes('sinceTime='))).toBe(true);
    expect(out[0]).not.toHaveProperty('snapshot');
  });
});

describe('Microsoft Sentinel mapping', () => {
  it('maps host entities, preferring the Defender device id', () => {
    expect(hostRef(JSON.stringify([{ Type: 'host', HostName: 'SRV01', DnsDomain: 'contoso.local', MdatpDeviceId: 'dev1' }]))).toEqual({ ref: 'dev1', name: 'srv01.contoso.local' });
    expect(hostRef(JSON.stringify([{ Type: 'account', Name: 'bob' }, { Type: 'host', HostName: 'WS7' }]))).toEqual({ ref: 'dns:ws7', name: 'ws7' });
    expect(hostRef('[]', 'user@contoso.com')).toBeNull();
    expect(hostRef('not json', 'fw01')).toEqual({ ref: 'dns:fw01', name: 'fw01' });
  });
  it('pulls SecurityAlert rows through the query API', async () => {
    const bodies: string[] = [];
    const fetch = (async (url: string, init?: RequestInit) => {
      if (String(url).includes('token')) return json({ access_token: 't' });
      bodies.push(String(init?.body));
      return json({ tables: [{ name: 'PrimaryResult', columns: ['TimeGenerated', 'SystemAlertId', 'AlertName', 'AlertType', 'AlertSeverity', 'ProductName', 'Entities', 'CompromisedEntity'].map((n) => ({ name: n })),
        rows: [['2026-12-10T09:00:00Z', 'sa1', 'Brute force', 'BF', 'High', 'Azure Sentinel', JSON.stringify([{ Type: 'host', HostName: 'vpn01' }]), ''],
               ['2026-12-10T09:05:00Z', 'sa2', 'Mail rule', 'MR', 'Low', 'Office 365', '[]', 'user@contoso.com']] }] });
    }) as unknown as typeof globalThis.fetch;
    const ctx: PullContext = { config: { tenant_id: '11111111-1111-1111-1111-111111111111', workspace_id: '22222222-2222-2222-2222-222222222222' }, secret: { client_id: 'clientid1', client_secret: 'secret123' }, since: null, fetch, log: () => {} };
    const out: AdapterBatch[] = [];
    for await (const b of microsoftSentinel.pull(ctx)) out.push(b);
    expect(out).toHaveLength(1);
    expect(out[0].records).toEqual([mapSentinelAlert({ TimeGenerated: '2026-12-10T09:00:00Z', SystemAlertId: 'sa1', AlertType: 'BF', AlertSeverity: 'High', Entities: JSON.stringify([{ Type: 'host', HostName: 'vpn01' }]) })]);
    expect(bodies[0]).toContain('SecurityAlert');
    expect(IngestRequest.safeParse({ kind: 'detection', entity_id: '00000000-0000-4000-8000-000000000001', source_system: 'Microsoft Sentinel', records: out[0].records }).success).toBe(true);
  });
});
