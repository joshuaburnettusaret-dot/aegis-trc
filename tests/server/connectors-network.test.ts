import { paloAltoFirewall, fortigate, mapPanEntry, panTime, mapFgtLog, fgtTime } from '../../server/connectors/firewalls';
import { entraIdProtection, okta, proofpointTap, mapRiskDetection, mapOktaEvent, mapTap } from '../../server/connectors/identityEmail';
import { IngestRequest } from '../../src/engine/ingestSchema';
import type { Adapter, AdapterBatch, PullContext } from '../../server/connectors/types';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const ENTITY = '00000000-0000-4000-8000-000000000001';
function ctxWith(route: (url: string, init?: RequestInit) => Response | undefined, config: Record<string, string>, secret: Record<string, string>) {
  const calls: Array<{ url: string; method: string; body?: string; headers: Record<string, string> }> = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? String(init.body) : undefined, headers: (init?.headers ?? {}) as Record<string, string> });
    return route(String(url), init) ?? json({}, 404);
  }) as unknown as typeof globalThis.fetch;
  return { ctx: { config, secret, since: null, fetch, log: () => {}, checkHost: async () => {} } as PullContext, calls };
}
async function collect(a: Adapter, ctx: PullContext) { const out: AdapterBatch[] = []; for await (const b of a.pull(ctx)) out.push(b); return out; }
const valid = (bs: AdapterBatch[]) => bs.forEach((b) => {
  const r = IngestRequest.safeParse({ ...b, entity_id: ENTITY, source_system: 'x x' });
  if (!r.success) throw new Error(JSON.stringify(r.error.issues.slice(0, 2)));
});

describe('Palo Alto Networks firewall', () => {
  it('maps threat log entries to the targeted host', () => {
    expect(panTime('2026/12/10 13:00:00', 60)).toBe('2026-12-10T12:00:00.000Z');
    const base = { seqno: '42', serial: '0123', time_generated: '2026/12/10 10:00:00', src: '10.0.0.7', dst: '203.0.113.9', threatid: 'Log4j RCE(91991)', severity: 'critical' };
    expect(mapPanEntry({ ...base, subtype: 'vulnerability', direction: 'client-to-server', src: '198.51.100.1', dst: '10.0.0.5' }))
      .toMatchObject({ asset_ref: 'ip:10.0.0.5', alert_id: '0123:42', native_severity: 'critical' });
    expect(mapPanEntry({ ...base, subtype: 'spyware', direction: 'server-to-client' })).toMatchObject({ asset_ref: 'ip:10.0.0.7' });
    expect(mapPanEntry({ ...base, subtype: 'url' })).toBeNull();
  });
  it('creates a log job, waits for FIN and reads entries (API key in header only)', async () => {
    let polls = 0;
    const { ctx, calls } = ctxWith((url, init) => {
      const p = new URLSearchParams(String(init?.body));
      if (!url.endsWith('/api/')) return undefined;
      if (!p.get('action')) return new Response('<response status="success"><result><msg><line>Query job enqueued with jobid 7</line></msg><job>7</job></result></response>');
      return new Response(++polls < 2 ? '<response status="success"><result><job><status>ACT</status></job></result></response>'
        : `<response status="success"><result><job><status>FIN</status></job><log><logs count="1" progress="100"><entry logid="1"><seqno>42</seqno><serial>01</serial>
           <time_generated>2026/12/10 10:00:00</time_generated><src>198.51.100.1</src><dst>10.0.0.5</dst><subtype>vulnerability</subtype><direction>client-to-server</direction>
           <threatid>Log4j(91991)</threatid><severity>critical</severity></entry></logs></log></result></response>`);
    }, { base_url: 'https://fw.example.org' }, { api_key: 'k'.repeat(40) });
    const batches = await collect(paloAltoFirewall, ctx);
    expect(batches).toHaveLength(1);
    expect(calls.every((c) => c.headers['x-pan-key'] === 'k'.repeat(40) && !c.url.includes('key='))).toBe(true);
    const created = new URLSearchParams(calls[0].body);
    expect(created.get('type')).toBe('log');
    expect(created.get('query')).toMatch(/^\(receive_time geq '\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}'\)$/);
    valid(batches);
  });
});

describe('FortiGate', () => {
  it('maps IPS logs and normalises event time units', () => {
    expect(fgtTime({ eventtime: 1765360800 })).toBe('2025-12-10T10:00:00.000Z');
    expect(fgtTime({ eventtime: '1765360800000000000' })).toBe('2025-12-10T10:00:00.000Z');
    expect(mapFgtLog({ dstip: '10.0.0.5', attackid: 51006, attack: 'Apache.Log4j', severity: 'critical', _metadata: { timestamp: 1765360800000 }, logid: '0419016384', sessionid: 9 }))
      .toMatchObject({ asset_ref: 'ip:10.0.0.5', threat_signature: '51006', native_severity: 'critical' });
  });
  it('pages log rows with a bearer token', async () => {
    const row = (i: number) => ({ dstip: '10.0.0.5', attackid: i, severity: 'high', _metadata: { timestamp: 1765360800000 + i }, sessionid: i, logid: 'x' });
    const { ctx, calls } = ctxWith((url) => url.includes('/api/v2/log/disk/utm/ips') ? json({ results: url.includes('start=0') ? Array.from({ length: 1000 }, (_, i) => row(i)) : [row(1000)] }) : undefined,
      { base_url: 'https://fw.example.org', log_source: 'disk' }, { token: 't'.repeat(30) });
    const batches = await collect(fortigate, ctx);
    expect(batches.flatMap((b) => b.records)).toHaveLength(1001);
    expect(calls.every((c) => c.method === 'GET' && c.headers.authorization === `Bearer ${'t'.repeat(30)}`)).toBe(true);
    valid(batches);
  });
});

describe('Identity and email', () => {
  it('maps Entra risk detections to the identity provider asset, skipping dismissed ones', async () => {
    expect(mapRiskDetection({ id: 'r1', riskEventType: 'passwordSpray', riskLevel: 'high', riskState: 'atRisk', detectedDateTime: '2026-12-10T00:00:00Z' }, 't1'))
      .toMatchObject({ asset_ref: 'entra:t1', asset_class: 'IDENTITY_INFRA', native_severity: 'high' });
    expect(mapRiskDetection({ id: 'r2', riskState: 'dismissed', detectedDateTime: '2026-12-10T00:00:00Z' }, 't1')).toBeNull();
    const { ctx } = ctxWith((url) => {
      if (url.includes('/oauth2/v2.0/token')) return json({ access_token: 'g' });
      if (url.includes('riskDetections') && !url.includes('skip')) return json({ value: [{ id: 'r1', riskEventType: 'leakedCredentials', riskLevel: 'high', riskState: 'atRisk', detectedDateTime: '2026-12-10T00:00:00Z' }],
        '@odata.nextLink': 'https://graph.microsoft.com/v1.0/identityProtection/riskDetections?$skiptoken=skip' });
      if (url.includes('skip')) return json({ value: [] });
      return undefined;
    }, { tenant_id: '11111111-1111-1111-1111-111111111111' }, { client_id: 'clientid1', client_secret: 'secret123' });
    const batches = await collect(entraIdProtection, ctx);
    expect(batches).toHaveLength(1);
    valid(batches);
  });
  it('reads Okta threat events and stops on an empty page', async () => {
    expect(mapOktaEvent({ uuid: 'u1', eventType: 'user.risk.detect', published: '2026-12-10T00:00:00Z', debugContext: { debugData: { risk: '{level=HIGH, reasons=...}' } } }, 'ex.okta.com'))
      .toMatchObject({ native_severity: 'HIGH', asset_ref: 'okta:ex.okta.com' });
    const { ctx, calls } = ctxWith((url) => {
      if (url.includes('after=2')) return json([], 200, { link: '<https://ex.okta.com/api/v1/logs?after=3>; rel="next"' });
      return json([{ uuid: 'u1', eventType: 'security.threat.detected', published: '2026-12-10T00:00:00Z' }], 200, { link: '<https://ex.okta.com/api/v1/logs?after=2>; rel="next"' });
    }, { org_url: 'https://ex.okta.com' }, { token: 'o'.repeat(40) });
    const batches = await collect(okta, ctx);
    expect(batches).toHaveLength(1);
    expect(calls).toHaveLength(2);
    expect(calls[0].headers.authorization).toBe(`SSWS ${'o'.repeat(40)}`);
    expect(new URL(calls[0].url).searchParams.get('filter')).toContain('eventType eq "security.threat.detected"');
    valid(batches);
  });
  it('maps Proofpoint delivered threats and permitted clicks; queries in 1-hour windows', async () => {
    const r = mapTap({ messagesDelivered: [{ GUID: 'g1', messageTime: '2026-12-10T00:00:00Z', threatsInfoMap: [{ threatID: 't', classification: 'phish', threatStatus: 'active' }] }],
      clicksPermitted: [{ id: 'c1', clickTime: '2026-12-10T00:05:00Z', classification: 'malware', threatID: 't2', threatStatus: 'active' }, { id: 'c2', clickTime: 'x', threatStatus: 'falsePositive' }] }, 'example.org');
    expect(r.map((x) => x.native_severity)).toEqual(['High', 'Critical']);
    const { ctx, calls } = ctxWith((url) => url.startsWith('https://tap-api-v2.proofpoint.com/v2/siem/all') ? json({ messagesDelivered: [], clicksPermitted: [] }) : undefined,
      { tenant_label: 'example.org' }, { principal: 'principal1', secret: 'secret123' });
    ctx.since = new Date(Date.now() - 2.5 * 3600_000);
    await collect(proofpointTap, ctx);
    expect(calls.length).toBe(3);
    for (const c of calls) {
      const [a, b] = decodeURIComponent(new URL(c.url).searchParams.get('interval')!).split('/');
      expect(Date.parse(b) - Date.parse(a)).toBeLessThanOrEqual(3600_000);
    }
  });
});
