import { createHash } from 'node:crypto';
import { crowdstrike, hostHint, mapSpotlight, mapFalconAlert } from '../../server/connectors/crowdstrike';
import { sentinelOne, agentHint, mapThreat, mapS1Vuln } from '../../server/connectors/sentinelone';
import { cortexXdr, cortexHeaders, mapCortexAlert, mapCortexFinding } from '../../server/connectors/cortexXdr';
import { trendVisionOne, mapTrendAlert } from '../../server/connectors/trendVisionOne';
import { vendorUrl, classFromOs, aegisTagClass } from '../../server/connectors/http';
import { ADAPTERS } from '../../server/connectors';
import { IngestRequest } from '../../src/engine/ingestSchema';
import type { Adapter, AdapterBatch, PullContext } from '../../server/connectors/types';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const now = Date.parse('2026-12-10T12:00:00Z');
const ENTITY = '00000000-0000-4000-8000-000000000001';

type Route = (url: string, init?: RequestInit) => Response | undefined;
function ctxWith(route: Route, config: Record<string, string>, secret: Record<string, string>) {
  const calls: Array<{ url: string; method: string; body?: string; headers: Record<string, string> }> = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body as string | undefined, headers: (init?.headers ?? {}) as Record<string, string> });
    return route(String(url), init) ?? json({ error: 'not found' }, 404);
  }) as unknown as typeof globalThis.fetch;
  const ctx: PullContext = { config, secret, since: null, fetch, log: () => {} };
  return { ctx, calls };
}
async function collect(a: Adapter, ctx: PullContext) {
  const out: AdapterBatch[] = [];
  for await (const b of a.pull(ctx)) out.push(b);
  return out;
}
/** Every batch must pass the same validation as a manual import. */
function valid(batches: AdapterBatch[], source: string) {
  for (const b of batches) {
    const r = IngestRequest.safeParse({ ...b, entity_id: ENTITY, source_system: source });
    if (!r.success) throw new Error(JSON.stringify(r.error.issues.slice(0, 3)));
  }
}
/** No adapter may change data in the customer's tool: only GET, token requests and documented read-only searches. */
function readOnly(calls: Array<{ url: string; method: string }>, allowedPosts: RegExp) {
  for (const c of calls) if (c.method !== 'GET') expect(c.url).toMatch(allowedPosts);
}

describe('shared connector helpers', () => {
  it('only accepts https vendor URLs (no internal hosts)', () => {
    expect(vendorUrl('https://usea1-acme.sentinelone.net', ['sentinelone.net'])).toBe(true);
    expect(vendorUrl('http://usea1-acme.sentinelone.net', ['sentinelone.net'])).toBe(false);
    expect(vendorUrl('https://rest:3000', ['sentinelone.net'])).toBe(false);
    expect(vendorUrl('https://evil-sentinelone.net', ['sentinelone.net'])).toBe(false);
    expect(vendorUrl('https://x.sentinelone.net:8443', ['sentinelone.net'])).toBe(false);
    expect(cortexXdr.configSchema.safeParse({ api_url: 'https://api-acme.xdr.eu.paloaltonetworks.com', key_id: '12', key_type: 'standard' }).success).toBe(true);
    expect(cortexXdr.configSchema.safeParse({ api_url: 'https://169.254.169.254', key_id: '12', key_type: 'standard' }).success).toBe(false);
  });
  it('classifies hosts and honours aegis: tags', () => {
    expect(classFromOs('Server', 'Windows')).toBe('INT_SERVER');
    expect(classFromOs('Workstation', 'Windows')).toBe('INT_ENDPOINT');
    expect(classFromOs('linux')).toBe('INT_SERVER');
    expect(aegisTagClass(['FalconGroupingTags/aegis:EXT_WEB'])).toBe('EXT_WEB');
    expect(aegisTagClass([{ value: 'aegis:DATA_STORE' }])).toBe('DATA_STORE');
  });
  it('registers every adapter once, each with read-only permissions listed', () => {
    const kinds = ADAPTERS.map((a) => a.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(kinds).toEqual(expect.arrayContaining(['crowdstrike-falcon', 'sentinelone', 'cortex-xdr', 'trend-vision-one']));
    for (const a of ADAPTERS) expect(a.permissions.length).toBeGreaterThan(0);
  });
});

describe('CrowdStrike Falcon', () => {
  const host = { device_id: 'aid1', hostname: 'web01', platform_name: 'Linux', product_type_desc: 'Server', last_seen: '2026-12-09T00:00:00Z', tags: ['FalconGroupingTags/aegis:EXT_WEB'] };
  it('maps hosts, Spotlight findings and alerts', () => {
    const hints = new Map([['aid1', hostHint(host, now)]]);
    expect(hints.get('aid1')).toMatchObject({ asset_class: 'EXT_WEB', control_tags: ['EDR_COVERED'] });
    const v = mapSpotlight({ id: 'v1', aid: 'aid1', status: 'open', updated_timestamp: '2026-12-10T00:00:00Z',
      cve: { id: 'CVE-2021-44228', base_score: 10, severity: 'CRITICAL', exploit_status: 90 }, apps: [{ product_name_version: 'log4j 2.14' }] }, hints)!;
    expect(v).toMatchObject({ asset_ref: 'aid1', asset_name: 'web01', cve: 'CVE-2021-44228', exploit_available: true, status: 'open', title: 'log4j 2.14' });
    expect(mapSpotlight({ id: 'v2', aid: 'aid1', status: 'closed', cve: { id: 'CVE-2020-0001', exploit_status: 0 } }, hints)).toMatchObject({ status: 'resolved', exploit_available: false });
    expect(mapFalconAlert({ composite_id: 'c:1', severity_name: 'High', created_timestamp: '2026-12-10T01:00:00Z', pattern_id: 50102, device: { device_id: 'aid1' } }, hints))
      .toMatchObject({ alert_id: 'c:1', threat_signature: '50102', native_severity: 'High', asset_name: 'web01' });
  });
  it('pulls hosts, a vulnerability snapshot and alerts with paging, read-only', async () => {
    const { ctx, calls } = ctxWith((url, init) => {
      if (url.endsWith('/oauth2/token')) return json({ access_token: 'tok', expires_in: 1799 });
      if (url.includes('/devices/combined/devices/v1') && !url.includes('offset=')) return json({ resources: [host], meta: { pagination: { offset: 0, total: 2, limit: 5000 } } });
      if (url.includes('/devices/combined/devices/v1')) return json({ resources: [{ ...host, device_id: 'aid2', hostname: 'pc02', product_type_desc: 'Workstation', tags: [] }], meta: { pagination: { offset: 1, total: 2 } } });
      if (url.includes('/spotlight/combined/vulnerabilities/v1') && !url.includes('after=')) return json({ resources: [{ id: 'v1', aid: 'aid1', status: 'open', cve: { id: 'CVE-2021-44228', base_score: 10, exploit_status: 90 } }], meta: { pagination: { after: 'p2' } } });
      if (url.includes('/spotlight/combined/vulnerabilities/v1')) return json({ resources: [{ id: 'v3', aid: 'aid2', status: 'reopen', cve: { id: 'CVE-2023-1111', base_score: 6.5, exploit_status: 0 } }], meta: { pagination: {} } });
      if (url.includes('/alerts/combined/alerts/v1') && init?.method === 'POST') return json({ resources: [{ composite_id: 'a1', severity_name: 'Critical', created_timestamp: '2026-12-10T02:00:00Z', device: { device_id: 'aid2' } }], meta: { pagination: {} } });
      return undefined;
    }, { cloud: 'eu-1' }, { client_id: 'clientid1', client_secret: 'secret123' });
    const batches = await collect(crowdstrike, ctx);
    expect(calls.every((c) => c.url.startsWith('https://api.eu-1.crowdstrike.com/'))).toBe(true);
    expect(batches[0]).toMatchObject({ kind: 'vulnerability', snapshot: true, scanned_asset_refs: ['aid1', 'aid2'] });
    expect(batches.filter((b) => b.kind === 'vulnerability').flatMap((b) => b.records)).toHaveLength(2);
    expect(batches.at(-1)).toMatchObject({ kind: 'detection' });
    expect(decodeURIComponent(calls.find((c) => c.url.includes('spotlight'))!.url)).toContain("status:['open','reopen']");
    readOnly(calls, /\/oauth2\/token$|\/alerts\/combined\/alerts\/v1$/);
    valid(batches, 'CrowdStrike Falcon');
  });
  it('uses an incremental filter after a recent sync', async () => {
    const { ctx, calls } = ctxWith((url) => {
      if (url.endsWith('/oauth2/token')) return json({ access_token: 'tok' });
      return json({ resources: [], meta: { pagination: {} } });
    }, { cloud: 'us-1' }, { client_id: 'clientid1', client_secret: 'secret123' });
    ctx.since = new Date(Date.now() - 3600_000);
    const batches = await collect(crowdstrike, ctx);
    expect(decodeURIComponent(calls.find((c) => c.url.includes('spotlight'))!.url)).toContain('updated_timestamp:>');
    expect(batches[0]).not.toHaveProperty('snapshot');
  });
});

describe('SentinelOne', () => {
  const agent = { id: '1', computerName: 'DB01', osType: 'linux', machineType: 'server', lastActiveDate: '2026-12-10T00:00:00Z', isActive: true };
  it('maps agents, threats and vulnerabilities by host name', () => {
    const h = agentHint(agent, now)!;
    expect(h).toMatchObject({ asset_ref: 'host:db01', asset_class: 'INT_SERVER', control_tags: ['EDR_COVERED'] });
    expect(agentHint({ ...agent, isDecommissioned: true }, now)).toBeNull();
    const hints = new Map([[h.asset_ref, h]]);
    expect(mapThreat({ id: 't1', threatInfo: { threatName: 'Mimikatz', confidenceLevel: 'malicious', createdAt: '2026-12-10T01:00:00Z' }, agentRealtimeInfo: { agentComputerName: 'DB01' } }, hints))
      .toMatchObject({ asset_ref: 'host:db01', native_severity: 'High', threat_signature: 'Mimikatz' });
    expect(mapThreat({ id: 't2', threatInfo: { confidenceLevel: 'suspicious', createdAt: '2026-12-10T01:00:00Z' }, agentRealtimeInfo: { agentComputerName: 'x' } }, hints)!.native_severity).toBe('Medium');
    expect(mapS1Vuln({ id: 'f1', status: 'NEW', severity: 'CRITICAL', cve: { id: 'CVE-2024-3094', nvdBaseScore: 10, exploitedInTheWild: true }, asset: { name: 'DB01' }, software: { name: 'xz', version: '5.6.0' } }, hints))
      .toMatchObject({ asset_ref: 'host:db01', cve: 'CVE-2024-3094', exploit_available: true, status: 'open' });
  });
  it('pulls agents, vulnerabilities (GraphQL) and threats; skips vulnerabilities when not licensed', async () => {
    const route = (licensed: boolean): Route => (url) => {
      if (url.includes('/web/api/v2.1/agents') && !url.includes('cursor=')) return json({ data: [agent], pagination: { nextCursor: 'c2' } });
      if (url.includes('/web/api/v2.1/agents')) return json({ data: [{ ...agent, id: '2', computerName: 'PC9', machineType: 'laptop' }], pagination: { nextCursor: null } });
      if (url.includes('/xspm/findings/vulnerabilities/graphql')) return licensed
        ? json({ data: { vulnerabilities: { edges: [{ node: { id: 'f1', status: 'NEW', cve: { id: 'CVE-2024-3094', nvdBaseScore: 10 }, asset: { name: 'DB01' } } }], pageInfo: { hasNextPage: false } } } })
        : json({ errors: [{ message: 'missing permission' }] }, 403);
      if (url.includes('/web/api/v2.1/threats')) return json({ data: [{ id: 't1', threatInfo: { threatName: 'x', confidenceLevel: 'malicious', createdAt: '2026-12-10T01:00:00Z' }, agentRealtimeInfo: { agentComputerName: 'PC9' } }], pagination: { nextCursor: null } });
      return undefined;
    };
    const cfg = { console_url: 'https://usea1-acme.sentinelone.net' };
    const sec = { api_token: 'x'.repeat(40) };
    const a = ctxWith(route(true), cfg, sec);
    const batches = await collect(sentinelOne, a.ctx);
    expect(batches[0]).toMatchObject({ kind: 'vulnerability', snapshot: true, scanned_asset_refs: ['host:db01', 'host:pc9'] });
    expect(batches[1]).toMatchObject({ kind: 'detection' });
    expect(a.calls[0].headers.authorization).toBe(`ApiToken ${'x'.repeat(40)}`);
    readOnly(a.calls, /\/xspm\/findings\/vulnerabilities\/graphql$/);
    expect(a.calls.find((c) => c.method === 'POST')!.body).toMatch(/^\{"query":"query /);
    valid(batches, 'SentinelOne');
    const b = ctxWith(route(false), cfg, sec);
    const only = await collect(sentinelOne, b.ctx);
    expect(only.map((x) => x.kind)).toEqual(['detection']);
  });
});

describe('Cortex XDR', () => {
  it('builds standard and advanced auth headers', () => {
    expect(cortexHeaders({ key_type: 'standard', key_id: '7' }, 'KEY')).toEqual({ 'x-xdr-auth-id': '7', authorization: 'KEY' });
    const adv = cortexHeaders({ key_type: 'advanced', key_id: '7' }, 'KEY', 1700000000000, 'n'.repeat(64));
    expect(adv.authorization).toBe(createHash('sha256').update('KEY' + 'n'.repeat(64) + '1700000000000').digest('hex'));
    expect(adv['x-xdr-timestamp']).toBe('1700000000000');
  });
  it('maps alerts and vulnerability findings by host name', () => {
    expect(mapCortexAlert({ alert_id: 42, severity: 'high', name: 'Credential dumping', host_name: 'DC01', detection_timestamp: 1765360800000 }, new Map()))
      .toMatchObject({ asset_ref: 'host:dc01', alert_id: '42', native_severity: 'high', detected_at: '2025-12-10T10:00:00.000Z' });
    expect(mapCortexFinding({ asset_name: 'DC01', asset_id: 'h', cve_id: 'CVE-2020-1472', cvss_score: 10, cvss_severity: 'CRITICAL', has_kev: true, last_observed: 1765360800000 }, new Map()))
      .toMatchObject({ cve: 'CVE-2020-1472', exploit_available: true, status: 'open' });
  });
  it('pulls endpoints, findings and alerts through read-only searches', async () => {
    const { ctx, calls } = ctxWith((url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (url.endsWith('/public_api/v1/endpoints/get_endpoint')) return json({ reply: { total_count: 1, endpoints: [{ endpoint_id: 'e1', endpoint_name: 'DC01', endpoint_type: 'AGENT_TYPE_SERVER', os_type: 'AGENT_OS_WINDOWS', endpoint_status: 'CONNECTED', last_seen: now - 3600_000 }] } });
      if (url.endsWith('/vulnerability-finding/search')) return body.request_data.next_page_token
        ? json({ reply: { data: [] } })
        : json({ reply: { data: [{ asset_name: 'DC01', cve_id: 'CVE-2020-1472', cvss_score: 10, exploitable: true }], next_page_token: 'n2' } });
      if (url.endsWith('/public_api/v2/alerts/get_alerts_multi_events')) return json({ reply: { total_count: 1, alerts: [{ alert_id: 1, severity: 'critical', name: 'x', host_name: 'DC01', detection_timestamp: now }] } });
      return undefined;
    }, { api_url: 'https://api-acme.xdr.eu.paloaltonetworks.com', key_id: '12', key_type: 'standard' }, { api_key: 'k'.repeat(40) });
    const batches = await collect(cortexXdr, ctx);
    expect(batches[0]).toMatchObject({ kind: 'vulnerability', snapshot: true, scanned_asset_refs: ['host:dc01'] });
    expect((batches[0].records[0] as { control_tags: string[] }).control_tags).toEqual(['EDR_COVERED']);
    expect(batches.at(-1)).toMatchObject({ kind: 'detection' });
    readOnly(calls, /get_endpoint$|get_alerts_multi_events$|vulnerability-finding\/search$/);
    valid(batches, 'Cortex XDR');
  });
});

describe('Trend Vision One', () => {
  it('maps each host in an alert impact scope once', () => {
    const r = mapTrendAlert({ id: 'WB-1', model: 'Privilege Escalation via UAC Bypass', severity: 'high', createdDateTime: '2026-12-10T02:49:31Z',
      impactScope: { entities: [{ entityType: 'account', entityValue: 'bob' }, { entityType: 'host', entityValue: { guid: 'g1', name: 'PC01' } },
        { entityType: 'host', entityValue: { guid: 'g1', name: 'PC01' } }, { entityType: 'host', entityValue: { guid: 'g2', name: 'SRV02' } }] } });
    expect(r.map((x) => x.asset_ref)).toEqual(['host:pc01', 'host:srv02']);
    expect(r[0]).toMatchObject({ alert_id: 'WB-1:g1', native_severity: 'high' });
  });
  it('pages with nextLink only on the regional host', async () => {
    const { ctx, calls } = ctxWith((url) => {
      if (url.includes('skipToken=2')) return json({ items: [{ id: 'WB-2', model: 'm', severity: 'critical', createdDateTime: '2026-12-10T03:00:00Z', impactScope: { entities: [{ entityType: 'host', entityValue: { guid: 'g', name: 'pc' } }] } }],
        nextLink: 'https://attacker.example/steal' });
      if (url.includes('/v3.0/workbench/alerts')) return json({ items: [], nextLink: 'https://api.eu.xdr.trendmicro.com/v3.0/workbench/alerts?skipToken=2' });
      return undefined;
    }, { region: 'eu' }, { api_key: 'k'.repeat(40) });
    const batches = await collect(trendVisionOne, ctx);
    expect(batches).toHaveLength(1);
    expect(calls.every((c) => c.url.startsWith('https://api.eu.xdr.trendmicro.com/') && c.method === 'GET')).toBe(true);
    expect(calls[0].headers.authorization).toBe(`Bearer ${'k'.repeat(40)}`);
    valid(batches, 'Trend Vision One');
  });
});
