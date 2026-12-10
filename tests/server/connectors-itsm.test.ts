import { serviceNow, jiraAssets, toCriticality, mapCi, mapAssetsObject } from '../../server/connectors/itsm';
import { IngestRequest } from '../../src/engine/ingestSchema';
import type { Adapter, AdapterBatch, PullContext } from '../../server/connectors/types';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function ctxWith(route: (url: string, init?: RequestInit) => Response | undefined, config: Record<string, string>, secret: Record<string, string>) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const fetch = (async (url: string, init?: RequestInit) => { calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? String(init.body) : undefined }); return route(String(url), init) ?? json({}, 404); }) as unknown as typeof globalThis.fetch;
  return { ctx: { config, secret, since: null, fetch, log: () => {} } as PullContext, calls };
}
async function collect(a: Adapter, ctx: PullContext) { const out: AdapterBatch[] = []; for await (const b of a.pull(ctx)) out.push(b); return out; }

describe('CMDB connectors', () => {
  it('normalises criticality vocabularies', () => {
    expect(['1 - most critical', 'Tier 0', 'P1', 'Critical'].map(toCriticality)).toEqual(['critical', 'critical', 'critical', 'critical']);
    expect(['2 - somewhat critical', 'Tier 1', 'High'].map(toCriticality)).toEqual(['high', 'high', 'high']);
    expect(['3 - less critical', 'Medium'].map(toCriticality)).toEqual(['medium', 'medium']);
    expect(['4 - not critical', 'Low'].map(toCriticality)).toEqual(['low', 'low']);
    expect(toCriticality('')).toBeNull();
    expect(toCriticality('banana')).toBeNull();
  });
  it('maps ServiceNow CIs and pages the Table API read-only', async () => {
    expect(mapCi({ sys_id: 's1', name: 'DB01', fqdn: 'db01.corp.local', sys_class_name: 'cmdb_ci_db_mssql_instance', u_crit: '1 - most critical' }, 'u_crit'))
      .toMatchObject({ asset_ref: 'host:db01.corp.local', asset_class: 'DATA_STORE', criticality: 'critical' });
    const ci = (i: number) => ({ sys_id: `s${i}`, name: `srv${i}`, os: 'Windows 2019 Standard', sys_class_name: 'cmdb_ci_win_server', u_crit: '2 - somewhat critical' });
    const { ctx, calls } = ctxWith((url) => url.includes('/api/now/table/cmdb_ci_server') ? json({ result: url.includes('sysparm_offset=0') ? Array.from({ length: 1000 }, (_, i) => ci(i)) : [ci(1000)] }) : undefined,
      { instance_url: 'https://example.service-now.com', criticality_field: 'u_crit' }, { username: 'aegis_ro', password: 'secret12' });
    const batches = await collect(serviceNow, ctx);
    expect(batches.flatMap((b) => b.records)).toHaveLength(1001);
    expect(batches[0].records[0]).toMatchObject({ asset_class: 'INT_SERVER', criticality: 'high' });
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(new URL(calls[0].url).searchParams.get('sysparm_query')).toBe('install_status!=7');
    for (const b of batches) expect(IngestRequest.safeParse({ ...b, entity_id: '00000000-0000-4000-8000-000000000001', source_system: 'ServiceNow CMDB' }).success).toBe(true);
    expect(serviceNow.configSchema.safeParse({ instance_url: 'https://evil.example', table: 'cmdb_ci_server' }).success).toBe(false);
    expect(serviceNow.configSchema.safeParse({ instance_url: 'https://example.service-now.com', table: 'sys_user' }).success).toBe(false);
  });
  it('maps Jira Assets objects through AQL search', async () => {
    const obj = { id: '1', label: 'APP01', objectType: { name: 'Server' }, attributes: [
      { objectTypeAttribute: { name: 'Hostname' }, objectAttributeValues: [{ value: 'app01.corp.local' }] },
      { objectTypeAttribute: { name: 'Criticality' }, objectAttributeValues: [{ displayValue: 'High' }] }] };
    expect(mapAssetsObject(obj, 'Hostname', 'Criticality')).toMatchObject({ asset_ref: 'host:app01.corp.local', criticality: 'high', asset_class: 'INT_SERVER' });
    const { ctx, calls } = ctxWith((url) => url.includes('/v1/object/aql') ? json({ values: [obj], isLast: true }) : undefined,
      { workspace_id: '11111111-1111-1111-1111-111111111111' }, { email: 'reader@example.org', api_token: 't'.repeat(24) });
    const batches = await collect(jiraAssets, ctx);
    expect(batches).toHaveLength(1);
    expect(JSON.parse(calls[0].body!).qlQuery).toBe('objectType = "Server"');
  });
});
