import aws4 from 'aws4';
import { awsSecurityHub, signV4, mapAsff } from '../../server/connectors/awsSecurityHub';
import { wiz, mapWiz, WIZ_QUERY } from '../../server/connectors/wiz';
import { defenderForCloud, mapSubAssessment, mapCloudAlert } from '../../server/connectors/defenderForCloud';
import { prismaCloud, mapPrismaHost } from '../../server/connectors/prismaCloud';
import { IngestRequest } from '../../src/engine/ingestSchema';
import type { Adapter, AdapterBatch, PullContext } from '../../server/connectors/types';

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

describe('AWS Security Hub', () => {
  it('signs requests exactly like the reference aws4 library (SigV4)', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    jest.useFakeTimers({ now }); // aws4 reads the clock for its string-to-sign
    const body = JSON.stringify({ MaxResults: 1 });
    const creds = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
    const mine = signV4({ host: 'securityhub.eu-central-1.amazonaws.com', path: '/findings', body, region: 'eu-central-1', service: 'securityhub', ...creds, now });
    const ref = aws4.sign({ host: 'securityhub.eu-central-1.amazonaws.com', path: '/findings', method: 'POST', service: 'securityhub', region: 'eu-central-1', body,
      headers: { Host: 'securityhub.eu-central-1.amazonaws.com', 'Content-Type': 'application/json', 'X-Amz-Date': '20261210T120000Z' }, doNotModifyHeaders: true } as aws4.Request, creds);
    expect(mine.authorization).toBe(ref.headers!.Authorization);
    const withToken = signV4({ host: 'securityhub.eu-central-1.amazonaws.com', path: '/findings', body, region: 'eu-central-1', service: 'securityhub', ...creds, sessionToken: 'tok', now });
    const refToken = aws4.sign({ host: 'securityhub.eu-central-1.amazonaws.com', path: '/findings', method: 'POST', service: 'securityhub', region: 'eu-central-1', body,
      headers: { Host: 'securityhub.eu-central-1.amazonaws.com', 'Content-Type': 'application/json', 'X-Amz-Date': '20261210T120000Z', 'X-Amz-Security-Token': 'tok' }, doNotModifyHeaders: true } as aws4.Request, { ...creds, sessionToken: 'tok' });
    expect(withToken.authorization).toBe(refToken.headers!.Authorization);
    jest.useRealTimers();
  });
  it('maps Inspector vulnerabilities and GuardDuty threats per resource', () => {
    const v = mapAsff({ Id: 'arn:f1', ProductName: 'Inspector', Severity: { Label: 'CRITICAL' }, UpdatedAt: '2026-12-10T00:00:00Z', RecordState: 'ACTIVE',
      Resources: [{ Type: 'AwsEc2Instance', Id: 'arn:aws:ec2:eu-central-1:111:instance/i-0abc' }],
      Vulnerabilities: [{ Id: 'CVE-2024-6387', Cvss: [{ BaseScore: 8.1, Version: '3.1' }], ExploitAvailable: 'YES', VulnerablePackages: [{ Name: 'openssh', Version: '9.6' }] }] });
    expect(v.vulns[0]).toMatchObject({ asset_name: 'i-0abc', asset_class: 'CLOUD_WORKLOAD', cve: 'CVE-2024-6387', cvss: 8.1, exploit_available: true, status: 'open' });
    const g = mapAsff({ Id: 'arn:g1', ProductName: 'GuardDuty', Types: ['TTPs/Command and Control/Backdoor:EC2-C&CActivity.B'], Severity: { Label: 'HIGH' }, CreatedAt: '2026-12-10T01:00:00Z',
      Resources: [{ Type: 'AwsEc2Instance', Id: 'arn:aws:ec2:eu-central-1:111:instance/i-0abc' }] });
    expect(g.detections[0]).toMatchObject({ native_severity: 'HIGH', threat_signature: 'TTPs/Command and Control/Backdoor:EC2-C&CActivity.B' });
  });
  it('pages GetFindings with a signed POST and snapshots ACTIVE findings', async () => {
    const { ctx, calls } = ctxWith((url, init) => {
      const b = JSON.parse(String(init?.body));
      if (url === 'https://securityhub.eu-central-1.amazonaws.com/findings') return json(b.NextToken ? { Findings: [] } : { Findings: [{ Id: 'f', Resources: [{ Id: 'arn:x:instance/i-1', Type: 'AwsEc2Instance' }], Vulnerabilities: [{ Id: 'CVE-2020-0001' }], RecordState: 'ACTIVE' }], NextToken: 'n' });
      return undefined;
    }, { region: 'eu-central-1' }, { access_key_id: 'AKIAIOSFODNN7EXAMPLE', secret_access_key: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' });
    const batches = await collect(awsSecurityHub, ctx);
    expect(batches[0]).toMatchObject({ kind: 'vulnerability', snapshot: true });
    expect(JSON.parse(calls[0].body!).Filters).toEqual({ RecordState: [{ Value: 'ACTIVE', Comparison: 'EQUALS' }] });
    expect(calls[0].headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/\d{8}\/eu-central-1\/securityhub\/aws4_request/);
    valid(batches);
  });
});

describe('Wiz', () => {
  it('maps findings and uses the tenant endpoint only', async () => {
    expect(mapWiz({ id: 'w1', name: 'CVE-2023-4863', status: 'OPEN', score: 8.8, hasExploit: true, vendorSeverity: 'HIGH', lastDetectedAt: '2026-12-10T00:00:00Z',
      vulnerableAsset: { id: 'vm-1', type: 'VIRTUAL_MACHINE', name: 'web-vm' } })).toMatchObject({ asset_ref: 'vm-1', cve: 'CVE-2023-4863', exploit_available: true, status: 'open' });
    expect(wiz.configSchema.safeParse({ api_endpoint: 'https://api.eu1.app.wiz.io/graphql' }).success).toBe(true);
    expect(wiz.configSchema.safeParse({ api_endpoint: 'https://wiz.attacker.example/graphql' }).success).toBe(false);
    const { ctx, calls } = ctxWith((url, init) => {
      if (url === 'https://auth.app.wiz.io/oauth/token') return json({ access_token: 'w' });
      if (url === 'https://api.eu1.app.wiz.io/graphql') {
        const after = JSON.parse(String(init?.body)).variables.after;
        return json({ data: { vulnerabilityFindings: after ? { nodes: [], pageInfo: { hasNextPage: false } }
          : { nodes: [{ id: 'w1', name: 'CVE-2023-4863', status: 'OPEN', score: 8.8, vulnerableAsset: { id: 'vm-1', type: 'VIRTUAL_MACHINE', name: 'web-vm' } }], pageInfo: { hasNextPage: true, endCursor: 'c' } } } });
      }
      return undefined;
    }, { api_endpoint: 'https://api.eu1.app.wiz.io/graphql' }, { client_id: 'client-id-1', client_secret: 'client-secret' });
    const batches = await collect(wiz, ctx);
    expect(batches).toHaveLength(1);
    expect(JSON.parse(calls[1].body!).query).toBe(WIZ_QUERY);
    expect(new URLSearchParams(calls[0].body).get('audience')).toBe('wiz-api');
    valid(batches);
  });
});

describe('Defender for Cloud', () => {
  it('maps sub-assessments (one per CVE) and alerts to Azure resources', () => {
    const r = mapSubAssessment({ id: '/subscriptions/s/.../subAssessments/abc', resourceId: '/subscriptions/s/resourcegroups/rg/providers/microsoft.compute/virtualmachines/vm1',
      sev: 'High', vulnId: '376157', title: 'Log4j', cves: [{ title: 'CVE-2021-44228' }, { title: 'CVE-2021-45046' }], cvss: { '3.0': { base: 10 } }, ts: '2026-12-10T00:00:00Z' });
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ asset_name: 'vm1', asset_class: 'CLOUD_WORKLOAD', cve: 'CVE-2021-44228', cvss: 10, native_severity: 'High' });
    expect(mapCloudAlert({ id: '/x/alerts/a1', alertType: 'VM_SuspiciousActivity', severity: 'High', generated: '2026-12-10T01:00:00Z',
      resourceIds: [{ Type: 'AzureResource', AzureResourceId: '/SUBSCRIPTIONS/S/RESOURCEGROUPS/RG/PROVIDERS/MICROSOFT.COMPUTE/VIRTUALMACHINES/VM1' }] }))
      .toMatchObject({ asset_ref: '/subscriptions/s/resourcegroups/rg/providers/microsoft.compute/virtualmachines/vm1', native_severity: 'High' });
  });
  it('queries Resource Graph with skip tokens', async () => {
    const { ctx, calls } = ctxWith((url, init) => {
      if (url.includes('/oauth2/v2.0/token')) return json({ access_token: 'a' });
      if (url.startsWith('https://management.azure.com/providers/Microsoft.ResourceGraph/resources')) {
        const b = JSON.parse(String(init?.body));
        if (b.query.includes('subassessments')) return json(b.options.$skipToken ? { data: [] } : { data: [{ id: 'sa1', resourceId: '/subscriptions/s/x/virtualmachines/vm1', vulnId: 'CVE-2020-0001', sev: 'Medium' }], $skipToken: 't2' });
        return json({ data: [{ id: 'al1', alertType: 'X', severity: 'High', generated: '2026-12-10T01:00:00Z', resourceIds: [{ AzureResourceId: '/subscriptions/s/x/virtualmachines/vm1' }] }] });
      }
      return undefined;
    }, { tenant_id: '11111111-1111-1111-1111-111111111111' }, { client_id: 'clientid1', client_secret: 'secret123' });
    const batches = await collect(defenderForCloud, ctx);
    expect(batches.map((b) => b.kind)).toEqual(['vulnerability', 'vulnerability', 'detection']);
    expect(calls.filter((c) => c.url.includes('ResourceGraph'))).toHaveLength(3);
    valid(batches);
  });
});

describe('Prisma Cloud Compute', () => {
  it('maps host scan reports and pages by offset', async () => {
    const host = (i: number) => ({ _id: `h${i}`, hostname: `ip-10-0-0-${i}`, osDistro: 'ubuntu', scanTime: '2026-12-10T00:00:00Z',
      vulnerabilities: [{ cve: 'CVE-2024-3094', cvss: 10, severity: 'critical', exploit: 'exploit-db', packageName: 'xz-utils', packageVersion: '5.6.0' }] });
    expect(mapPrismaHost(host(1))[0]).toMatchObject({ asset_ref: 'prisma:ip-10-0-0-1', cve: 'CVE-2024-3094', exploit_available: true });
    expect(mapPrismaHost({ hostname: 'h', vulnerabilities: [{ cve: '', exploit: '' }] })).toEqual([]);
    const { ctx, calls } = ctxWith((url) => {
      if (url.endsWith('/api/v1/authenticate')) return json({ token: 'p' });
      if (url.includes('/api/v1/hosts?offset=0')) return json(Array.from({ length: 50 }, (_, i) => host(i)));
      if (url.includes('/api/v1/hosts?offset=50')) return json([host(50)]);
      return undefined;
    }, { console_url: 'https://europe-west3.cloud.twistlock.com/eu-123' }, { access_key: 'access-key-1', secret_key: 'secret-key-1' });
    const batches = await collect(prismaCloud, ctx);
    expect(batches.flatMap((b) => b.records)).toHaveLength(51);
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['https://europe-west3.cloud.twistlock.com/eu-123/api/v1/authenticate']);
    valid(batches);
  });
});
