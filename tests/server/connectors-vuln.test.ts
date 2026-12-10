import { tenable, mapTenable } from '../../server/connectors/tenable';
import { qualys, parseKb, parseDetections, mapQualysHost } from '../../server/connectors/qualys';
import { rapid7, mapR7Asset, r7Severity } from '../../server/connectors/rapid7';
import { IngestRequest } from '../../src/engine/ingestSchema';
import type { Adapter, AdapterBatch, PullContext } from '../../server/connectors/types';
import { XMLParser } from 'fast-xml-parser';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ENTITY = '00000000-0000-4000-8000-000000000001';
function ctxWith(route: (url: string, init?: RequestInit) => Response | undefined, config: Record<string, string>, secret: Record<string, string>) {
  const calls: Array<{ url: string; method: string; body?: string; headers: Record<string, string> }> = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? String(init.body) : undefined, headers: (init?.headers ?? {}) as Record<string, string> });
    return route(String(url), init) ?? json({}, 404);
  }) as unknown as typeof globalThis.fetch;
  return { ctx: { config, secret, since: null, fetch, log: () => {} } as PullContext, calls };
}
async function collect(a: Adapter, ctx: PullContext) { const out: AdapterBatch[] = []; for await (const b of a.pull(ctx)) out.push(b); return out; }
const valid = (bs: AdapterBatch[]) => bs.forEach((b) => {
  const r = IngestRequest.safeParse({ ...b, entity_id: ENTITY, source_system: 'x x' });
  if (!r.success) throw new Error(JSON.stringify(r.error.issues.slice(0, 2)));
});
const KEY = 'a'.repeat(64);

describe('Tenable', () => {
  const v = { asset: { uuid: 'as-1', hostname: 'web01', operating_system: ['Ubuntu Linux 22.04'], tags: [{ key: 'aegis', value: 'EXT_WEB' }] },
    plugin: { id: 156032, name: 'Apache Log4j RCE', cve: ['CVE-2021-44228', 'CVE-2021-45046'], cvss3_base_score: 10, exploit_available: true },
    port: { port: 443, protocol: 'tcp' }, severity: 'critical', state: 'OPEN', last_found: '2026-12-09T00:00:00Z' };
  it('maps one record per CVE and honours aegis tags', () => {
    const r = mapTenable(v);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ asset_ref: 'as-1', asset_class: 'EXT_WEB', cve: 'CVE-2021-44228', cvss: 10, exploit_available: true, finding_id: 'as-1|156032:443/tcp|CVE-2021-44228' });
    expect(mapTenable({ ...v, state: 'FIXED', last_fixed: '2026-12-10T00:00:00Z', plugin: { id: 1, name: 'x' } })[0]).toMatchObject({ status: 'resolved', cve: null, observed_at: '2026-12-10T00:00:00Z' });
  });
  it('creates an export, reads chunks as they arrive, and marks the first full pull as a snapshot', async () => {
    let polls = 0;
    const { ctx, calls } = ctxWith((url) => {
      if (url.endsWith('/vulns/export')) return json({ export_uuid: '0f1e2d3c-aaaa-bbbb-cccc-1234567890ab' });
      if (url.endsWith('/status')) return json(++polls === 1 ? { status: 'PROCESSING', chunks_available: [1] } : { status: 'FINISHED', chunks_available: [1, 2] });
      if (url.endsWith('/chunks/1')) return json([v]);
      if (url.endsWith('/chunks/2')) return json([{ ...v, asset: { uuid: 'as-2', ipv4: ['10.0.0.9'] } }]);
      return undefined;
    }, { poll_seconds: '0' }, { access_key: KEY, secret_key: KEY });
    const batches = await collect(tenable, ctx);
    expect(batches).toHaveLength(2);
    expect(batches.every((b) => b.kind === 'vulnerability' && b.snapshot)).toBe(true);
    expect(calls.filter((c) => c.url.includes('/chunks/1'))).toHaveLength(1);
    expect(JSON.parse(calls[0].body!).filters.state).toEqual(['OPEN', 'REOPENED']);
    expect(calls[0].headers['x-apikeys']).toBe(`accessKey=${KEY};secretKey=${KEY}`);
    expect(calls.filter((c) => c.method !== 'GET').map((c) => c.url)).toEqual(['https://cloud.tenable.com/vulns/export']);
    valid(batches);
  });
  it('refuses to treat an unfinished export as a snapshot', async () => {
    const { ctx } = ctxWith((url) => url.endsWith('/vulns/export') ? json({ export_uuid: '0f1e2d3c-aaaa' }) : url.endsWith('/status') ? json({ status: 'ERROR' }) : undefined,
      { poll_seconds: '0' }, { access_key: KEY, secret_key: KEY });
    await expect(collect(tenable, ctx)).rejects.toThrow(/error/);
  });
  it('asks only for changes after a recent sync', async () => {
    const { ctx, calls } = ctxWith((url) => url.endsWith('/vulns/export') ? json({ export_uuid: '0f1e2d3c-aaaa' }) : url.endsWith('/status') ? json({ status: 'FINISHED', chunks_available: [] }) : undefined,
      { poll_seconds: '0' }, { access_key: KEY, secret_key: KEY });
    ctx.since = new Date(Date.now() - 3600_000);
    const batches = await collect(tenable, ctx);
    expect(JSON.parse(calls[0].body!).filters).toMatchObject({ state: ['OPEN', 'REOPENED', 'FIXED'] });
    expect(batches[0]).not.toHaveProperty('snapshot');
  });
});

describe('Qualys', () => {
  const kbXml = `<?xml version="1.0"?><KNOWLEDGE_BASE_VULN_LIST_OUTPUT><RESPONSE><VULN_LIST>
    <VULN><QID>376157</QID><TITLE>Apache Log4j RCE</TITLE><CVE_LIST><CVE><ID><![CDATA[CVE-2021-44228]]></ID></CVE></CVE_LIST>
      <CVSS_V3><BASE>10.0</BASE></CVSS_V3><THREAT_INTELLIGENCE><THREAT_INTEL id="1">Exploit_Public</THREAT_INTEL><THREAT_INTEL id="2">Active_Attacks</THREAT_INTEL></THREAT_INTELLIGENCE></VULN>
    <VULN><QID>90000</QID><TITLE>Info only</TITLE><CVSS><BASE>2.1</BASE></CVSS></VULN>
  </VULN_LIST></RESPONSE></KNOWLEDGE_BASE_VULN_LIST_OUTPUT>`;
  const detXml = (warning: boolean) => `<?xml version="1.0"?><HOST_LIST_VM_DETECTION_OUTPUT><RESPONSE><HOST_LIST>
    <HOST><ID>123</ID><IP>10.0.0.5</IP><DNS>srv01.corp.local</DNS><OS>Windows Server 2019</OS><DETECTION_LIST>
      <DETECTION><QID>376157</QID><TYPE>Confirmed</TYPE><SEVERITY>5</SEVERITY><STATUS>Active</STATUS><LAST_FOUND_DATETIME>2026-12-09T00:00:00Z</LAST_FOUND_DATETIME></DETECTION>
      <DETECTION><QID>90000</QID><TYPE>Potential</TYPE><SEVERITY>2</SEVERITY><STATUS>New</STATUS></DETECTION>
    </DETECTION_LIST></HOST></HOST_LIST>${warning ? '<WARNING><CODE>1980</CODE><URL><![CDATA[https://qualysapi.qg2.apps.qualys.eu/api/2.0/fo/asset/host/vm/detection/?action=list&id_min=124]]></URL></WARNING>' : ''}</RESPONSE></HOST_LIST_VM_DETECTION_OUTPUT>`;
  const p = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, isArray: (n) => ['HOST', 'DETECTION', 'VULN', 'CVE', 'THREAT_INTEL'].includes(n) });
  it('parses the knowledge base and maps confirmed detections only', () => {
    const kb = parseKb(p.parse(kbXml));
    expect(kb.get('376157')).toMatchObject({ cves: ['CVE-2021-44228'], cvss: 10, exploit: true });
    const { hosts, next } = parseDetections(p.parse(detXml(true)));
    expect(next).toContain('id_min=124');
    const r = mapQualysHost(hosts[0], kb);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ asset_ref: 'qualys:123', asset_name: 'srv01.corp.local', asset_class: 'INT_SERVER', cve: 'CVE-2021-44228', native_severity: '5', status: 'open' });
  });
  it('pages through truncated results with GET only and the required header', async () => {
    const { ctx, calls } = ctxWith((url) => {
      if (url.includes('knowledge_base')) return new Response(kbXml);
      if (url.includes('id_min=124')) return new Response(detXml(false));
      if (url.includes('/host/vm/detection/')) return new Response(detXml(true));
      return undefined;
    }, { api_url: 'https://qualysapi.qg2.apps.qualys.eu' }, { username: 'reader1', password: 'secret12' });
    const batches = await collect(qualys, ctx);
    expect(batches).toHaveLength(2);
    expect(calls.every((c) => c.method === 'GET' && c.headers['x-requested-with'] === 'aegis-trc')).toBe(true);
    expect(calls.filter((c) => c.url.includes('knowledge_base'))).toHaveLength(1);
    valid(batches);
  });
  it('accepts only Qualys API servers', () => {
    expect(qualys.configSchema.safeParse({ api_url: 'https://qualysapi.qualys.com' }).success).toBe(true);
    expect(qualys.configSchema.safeParse({ api_url: 'https://qualysapi.evil.example' }).success).toBe(false);
    expect(qualys.configSchema.safeParse({ api_url: 'https://qualysguard.qualys.com' }).success).toBe(false);
  });
});

describe('Rapid7 InsightVM', () => {
  it('maps ongoing, new and remediated findings with definitions', () => {
    expect(r7Severity('Severe')).toBe('High');
    const defs = new Map([['apache-log4j-cve-2021-44228', { id: 'apache-log4j-cve-2021-44228', title: 'Log4Shell', severity: 'Critical', cvss_v3_score: 10, cves: ['CVE-2021-44228'], exploits: [{}] }]]);
    const r = mapR7Asset({ id: 'a1', host_name: 'app01', os_type: 'Linux', same: [{ vulnerability_id: 'apache-log4j-cve-2021-44228', last_found: '2026-12-09T00:00:00Z' }],
      remediated: [{ vulnerability_id: 'old-vuln' }] }, defs);
    expect(r[0]).toMatchObject({ asset_ref: 'a1', cve: 'CVE-2021-44228', exploit_available: true, status: 'open', native_severity: 'Critical' });
    expect(r[1]).toMatchObject({ status: 'resolved', cve: null });
  });
  it('pages assets by cursor and looks up definitions in batches', async () => {
    const { ctx, calls } = ctxWith((url, init) => {
      if (url.includes('/integration/assets') && !url.includes('cursor=')) return json({ data: [{ id: 'a1', host_name: 'app01', new: [{ vulnerability_id: 'v1' }] }], metadata: { cursor: 'c2' } });
      if (url.includes('/integration/assets')) return json({ data: [], metadata: {} });
      if (url.includes('/integration/vulnerabilities')) {
        expect(JSON.parse(String(init?.body)).vulnerability).toBe("vulnerability.id IN ['v1']");
        return json({ data: [{ id: 'v1', severity: 'Severe', cvss_v3_score: 7.5, cves: ['CVE-2024-1234'] }] });
      }
      return undefined;
    }, { region: 'eu' }, { api_key: 'k'.repeat(36) });
    const batches = await collect(rapid7, ctx);
    expect(batches[0].records[0]).toMatchObject({ cve: 'CVE-2024-1234', cvss: 7.5 });
    expect(calls.every((c) => c.url.startsWith('https://eu.api.insight.rapid7.com/vm/v4/integration/') && c.headers['x-api-key'] === 'k'.repeat(36))).toBe(true);
    valid(batches);
  });
});
