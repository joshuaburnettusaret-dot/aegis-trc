import { generateKeyPairSync, createVerify } from 'node:crypto';
import { splunk, safeSearch, parseExport, mapSplunkRow, DEFAULT_SEARCH } from '../../server/connectors/splunk';
import { qradar, mapOffense, qradarSeverity } from '../../server/connectors/qradar';
import { elastic, mapElasticHit } from '../../server/connectors/elastic';
import { googleSecOps, mapDetection, serviceAccountAssertion } from '../../server/connectors/googleSecOps';
import { customerUrl, isBlockedIp } from '../../server/connectors/http';
import { hostKeyOf } from '../../server/ingest';
import { IngestRequest } from '../../src/engine/ingestSchema';
import type { Adapter, AdapterBatch, PullContext } from '../../server/connectors/types';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ENTITY = '00000000-0000-4000-8000-000000000001';

function ctxWith(route: (url: string, init?: RequestInit) => Response | undefined, config: Record<string, string>, secret: Record<string, string>) {
  const calls: Array<{ url: string; method: string; body?: string; headers: Record<string, string> }> = [];
  const checked: string[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? String(init.body) : undefined, headers: (init?.headers ?? {}) as Record<string, string> });
    return route(String(url), init) ?? json({}, 404);
  }) as unknown as typeof globalThis.fetch;
  const ctx: PullContext = { config, secret, since: null, fetch, log: () => {}, checkHost: async (u) => { checked.push(u); } };
  return { ctx, calls, checked };
}
async function collect(a: Adapter, ctx: PullContext) { const out: AdapterBatch[] = []; for await (const b of a.pull(ctx)) out.push(b); return out; }
const valid = (bs: AdapterBatch[]) => bs.forEach((b) => expect(IngestRequest.safeParse({ ...b, entity_id: ENTITY, source_system: 'x x' }).success).toBe(true));

describe('customer-hosted URL guard', () => {
  it('allows LAN SIEMs but never this platform or loopback/metadata', () => {
    expect(customerUrl('https://splunk.corp.example:8089')).toBe(true);
    expect(customerUrl('https://10.20.0.5:8089')).toBe(true);
    for (const u of ['http://splunk.corp.example', 'https://rest:3000', 'https://localhost:8089', 'https://127.0.0.1', 'https://169.254.169.254',
      'https://[::1]', 'https://user:pw@splunk.corp.example', 'https://metadata.google.internal']) expect(customerUrl(u)).toBe(false);
    expect(isBlockedIp('127.0.0.53')).toBe(true);
    expect(isBlockedIp('10.0.0.1')).toBe(false);
  });
  it('keys IP-named assets whole and host names by short name', () => {
    expect(hostKeyOf('10.0.0.5')).toBe('10.0.0.5');
    expect(hostKeyOf('SRV01.corp.local')).toBe('srv01');
  });
});

describe('Splunk', () => {
  it('refuses searches that write or send data', () => {
    expect(safeSearch(DEFAULT_SEARCH)).toBe(true);
    expect(safeSearch('search index=edr | stats count by host')).toBe(true);
    for (const s of ['search index=notable | outputlookup x.csv', 'search * | collect index=main', 'search * | delete', 'search * | sendemail to=a@b.c',
      'search * [| rest /services/authentication/users]', 'search `evil_macro`']) expect(safeSearch(s)).toBe(false);
    expect(splunk.configSchema.safeParse({ base_url: 'https://splunk.example.org:8089', search: 'search * | outputlookup x' }).success).toBe(false);
  });
  it('parses streamed export results and maps notables to hosts', async () => {
    const text = [JSON.stringify({ preview: false, offset: 0, result: { _time: '2026-12-10T10:00:00.000+00:00', aegis_id: 'n1', aegis_host: 'WEB01.corp', aegis_rule: 'Brute force', aegis_severity: 'high' } }),
      JSON.stringify({ preview: false, offset: 1, result: { _time: '2026-12-10T10:05:00.000+00:00', aegis_rule: 'no host' } }), '{"partial'].join('\n');
    expect(parseExport(text)).toHaveLength(2);
    expect(mapSplunkRow(parseExport(text)[0])).toMatchObject({ asset_ref: 'host:web01.corp', alert_id: 'n1', native_severity: 'high', detected_at: '2026-12-10T10:00:00.000Z' });
    const { ctx, calls, checked } = ctxWith((url) => url.endsWith('/services/search/jobs/export') ? new Response(text) : undefined,
      { base_url: 'https://splunk.example.org:8089' }, { token: 't'.repeat(30) });
    const batches = await collect(splunk, ctx);
    expect(batches).toHaveLength(1);
    expect(checked).toEqual(['https://splunk.example.org:8089']);
    const form = new URLSearchParams(calls[0].body);
    expect(form.get('output_mode')).toBe('json');
    expect(form.get('search')).toBe(DEFAULT_SEARCH);
    expect(calls[0].headers.authorization).toBe(`Bearer ${'t'.repeat(30)}`);
    valid(batches);
  });
});

describe('QRadar', () => {
  it('maps offenses by IP or host and severity bands', () => {
    expect(qradarSeverity(9)).toBe('Critical'); expect(qradarSeverity(6)).toBe('High'); expect(qradarSeverity(4)).toBe('Medium'); expect(qradarSeverity(1)).toBe('Low');
    expect(mapOffense({ id: 7, description: 'Multiple Login Failures\nfrom remote', severity: 7, start_time: 1765360800000, offense_source: '10.1.2.3' }))
      .toMatchObject({ asset_ref: 'ip:10.1.2.3', asset_name: '10.1.2.3', alert_id: '7', threat_signature: 'Multiple Login Failures', native_severity: 'High' });
  });
  it('pages with the Range header, GET only', async () => {
    const page = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ id: from + i, severity: 5, start_time: 1765360800000, offense_source: `host${from + i}` }));
    const { ctx, calls } = ctxWith((url, init) => {
      const range = (init?.headers as Record<string, string>).Range;
      return url.includes('/api/siem/offenses') ? json(range === 'items=0-499' ? page(500, 0) : page(3, 500)) : undefined;
    }, { base_url: 'https://qradar.example.org' }, { token: 'q'.repeat(36) });
    const batches = await collect(qradar, ctx);
    expect(batches.flatMap((b) => b.records)).toHaveLength(503);
    expect(calls.every((c) => c.method === 'GET' && c.headers.SEC === 'q'.repeat(36))).toBe(true);
    expect(decodeURIComponent(calls[0].url)).toContain('filter=start_time > ');
    valid(batches);
  });
});

describe('Elastic Security', () => {
  it('maps alerts from the fields API and pages with search_after', async () => {
    const hit = (i: number) => ({ fields: { 'kibana.alert.uuid': [`u${i}`], 'kibana.alert.rule.rule_id': ['r1'], 'kibana.alert.severity': ['critical'], 'host.name': ['db01'], '@timestamp': ['2026-12-10T10:00:00Z'] }, sort: [i, `u${i}`] });
    expect(mapElasticHit(hit(1).fields)).toMatchObject({ asset_ref: 'host:db01', alert_id: 'u1', native_severity: 'critical', threat_signature: 'r1' });
    const { ctx, calls } = ctxWith((url, init) => {
      const body = JSON.parse(String(init?.body));
      return url.endsWith('/.alerts-security.alerts-*/_search') ? json({ hits: { hits: body.search_after ? [hit(1000)] : Array.from({ length: 1000 }, (_, i) => hit(i)) } }) : undefined;
    }, { es_url: 'https://es.example.org:9243' }, { api_key: 'k'.repeat(40) });
    const batches = await collect(elastic, ctx);
    expect(batches.flatMap((b) => b.records)).toHaveLength(1001);
    expect(JSON.parse(calls[1].body!).search_after).toEqual([999, 'u999']);
    expect(calls[0].headers.authorization).toBe(`ApiKey ${'k'.repeat(40)}`);
    valid(batches);
  });
});

describe('Google SecOps', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = { client_email: 'aegis-reader@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
  it('signs a valid service-account assertion', () => {
    const jwt = serviceAccountAssertion(sa, 1765360800);
    const [h, c, s] = jwt.split('.');
    expect(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(c, 'base64url').toString())).toMatchObject({ iss: sa.client_email, aud: 'https://oauth2.googleapis.com/token', exp: 1765364400 });
  });
  it('maps detections to each host in their events', () => {
    const r = mapDetection({ id: 'de_1', detectionTime: '2026-12-10T10:00:00Z', detection: [{ ruleId: 'ru_1', severity: 'HIGH' }],
      collectionElements: [{ references: [{ event: { principal: { hostname: 'PC1' }, target: { asset: { hostname: 'DC01' } } } }, { event: { principal: { hostname: 'PC1' } } }] }] });
    expect(r.map((x) => x.asset_ref)).toEqual(['host:pc1', 'host:dc01']);
    expect(r[0]).toMatchObject({ native_severity: 'HIGH', threat_signature: 'ru_1' });
  });
  it('lists rules then reads alerting detections per rule', async () => {
    const { ctx, calls } = ctxWith((url) => {
      if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 'g' });
      if (url.includes('/rules?')) return json({ rules: [{ name: 'projects/p/locations/eu/instances/i/rules/ru_1' }] });
      if (url.includes('legacy:legacySearchDetections')) return json({ detections: [{ id: 'de_1', detectionTime: '2026-12-10T10:00:00Z', detection: [{ ruleId: 'ru_1', severity: 'HIGH' }],
        collectionElements: [{ references: [{ event: { principal: { hostname: 'PC1' } } }] }] }] });
      return undefined;
    }, { location: 'eu', project_id: 'my-secops-1', instance_id: '11111111-1111-1111-1111-111111111111' }, { service_account_json: JSON.stringify(sa) });
    const batches = await collect(googleSecOps, ctx);
    expect(batches).toHaveLength(1);
    const det = calls.find((c) => c.url.includes('legacySearchDetections'))!.url;
    expect(det.startsWith('https://eu-chronicle.googleapis.com/v1alpha/projects/my-secops-1/locations/eu/instances/11111111-1111-1111-1111-111111111111/')).toBe(true);
    expect(new URL(det).searchParams.get('ruleId')).toBe('ru_1@-');
    expect(calls.filter((c) => c.method !== 'GET').map((c) => c.url)).toEqual(['https://oauth2.googleapis.com/token']);
    valid(batches);
  });
});
