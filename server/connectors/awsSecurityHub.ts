/**
 * AWS Security Hub (CSPM, ASFF findings) - read-only adapter.
 *
 * Reads: POST https://securityhub.{region}.amazonaws.com/findings   (GetFindings; a query, MaxResults <= 100, NextToken)
 *  - Findings with Vulnerabilities[] (Amazon Inspector and partner scanners) -> vulnerability records per resource and CVE.
 *  - Amazon GuardDuty findings on a resource -> detections.
 * Requests are signed with AWS Signature Version 4. IAM: an identity with only the AWS managed policy
 * AWSSecurityHubReadOnlyAccess (or securityhub:GetFindings). Docs: docs.aws.amazon.com/securityhub/1.0/APIReference/API_GetFindings.html
 */
import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';
import type { Adapter, AdapterBatch, PullContext } from './types';
import { cveOrNull, cvssOrNull, DAY_MS, requestJson, str } from './http';

const LABEL = 'aws-security-hub';
const configSchema = z.object({
  region: z.string().trim().regex(/^[a-z]{2}(-gov)?-[a-z]+-\d$/, 'AWS region, e.g. eu-central-1'),
});
const secretSchema = z.object({
  access_key_id: z.string().trim().regex(/^(AKIA|ASIA)[A-Z0-9]{12,}$/),
  secret_access_key: z.string().trim().min(30),
  session_token: z.string().trim().optional().or(z.literal('')),
});

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const hmac = (k: Buffer | string, s: string) => createHmac('sha256', k).update(s, 'utf8').digest();

/** AWS Signature Version 4 for a JSON POST to `https://{host}{path}` (no query string). */
export function signV4(args: { host: string; path: string; body: string; region: string; service: string; accessKeyId: string; secretAccessKey: string; sessionToken?: string; now?: Date; contentType?: string }) {
  const amzDate = (args.now ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const headers: Record<string, string> = {
    'content-type': args.contentType ?? 'application/json', host: args.host, 'x-amz-date': amzDate,
    ...(args.sessionToken ? { 'x-amz-security-token': args.sessionToken } : {}),
  };
  const names = Object.keys(headers).sort();
  const canonical = ['POST', args.path, '', ...names.map((n) => `${n}:${headers[n].trim()}`), '', names.join(';'), sha256(args.body)].join('\n');
  const scope = `${day}/${args.region}/${args.service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${args.secretAccessKey}`, day), args.region), args.service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign, 'utf8').digest('hex');
  const { host: _host, ...rest } = headers;
  return { ...rest, authorization: `AWS4-HMAC-SHA256 Credential=${args.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

interface Asff {
  Id?: string; Title?: string; ProductName?: string; UpdatedAt?: string; CreatedAt?: string; RecordState?: string;
  Severity?: { Label?: string }; Workflow?: { Status?: string }; Types?: string[];
  Resources?: Array<{ Type?: string; Id?: string; Details?: { AwsEc2Instance?: { PrivateDnsName?: string } } }>;
  Vulnerabilities?: Array<{ Id?: string; Cvss?: Array<{ BaseScore?: number; Version?: string }>; ExploitAvailable?: string; VulnerablePackages?: Array<{ Name?: string; Version?: string }> }>;
}

const resourceName = (id: string) => id.split(/[/:]/).pop() || id;
const classOf = (type?: string) => /Ec2Instance|EcsTask|EksCluster|Lambda|Container/i.test(type ?? '') ? 'CLOUD_WORKLOAD'
  : /S3|Rds|DynamoDb|Redshift/i.test(type ?? '') ? 'DATA_STORE' : /Iam|AccessKey/i.test(type ?? '') ? 'IDENTITY_INFRA' : 'CLOUD_WORKLOAD';

export function mapAsff(f: Asff) {
  const res = (f.Resources ?? []).find((r) => r.Id && r.Type !== 'AwsAccount');
  if (!f.Id || !res?.Id) return { vulns: [], detections: [] };
  const asset = { asset_ref: res.Id.slice(0, 300), asset_name: res.Details?.AwsEc2Instance?.PrivateDnsName ?? resourceName(res.Id), asset_class: classOf(res.Type) };
  const open = f.RecordState !== 'ARCHIVED' && f.Workflow?.Status !== 'RESOLVED' && f.Workflow?.Status !== 'SUPPRESSED';
  const vulns = (f.Vulnerabilities ?? []).map((v) => {
    const cve = cveOrNull(v.Id);
    const best = [...(v.Cvss ?? [])].sort((a, b) => String(b.Version ?? '').localeCompare(String(a.Version ?? '')))[0];
    const pkg = v.VulnerablePackages?.[0];
    return {
      ...asset, finding_id: `${f.Id}|${v.Id ?? ''}`.slice(0, 300), cve,
      title: (pkg ? `${pkg.Name ?? ''} ${pkg.Version ?? ''}`.trim() : f.Title ?? '').slice(0, 300) || null,
      cvss: cvssOrNull(best?.BaseScore), native_severity: str(f.Severity?.Label) ?? null,
      exploit_available: v.ExploitAvailable === 'YES',
      status: open ? 'open' : 'resolved',
      observed_at: f.UpdatedAt ?? f.CreatedAt ?? new Date().toISOString(),
    };
  });
  const isThreat = !vulns.length && /GuardDuty/i.test(f.ProductName ?? '') && open;
  const detections = isThreat ? [{
    ...asset, alert_id: f.Id.slice(0, 300), threat_signature: ((f.Types ?? [])[0] ?? f.Title ?? 'GuardDuty finding').slice(0, 300),
    native_severity: str(f.Severity?.Label) ?? null, detected_at: f.CreatedAt ?? f.UpdatedAt ?? new Date().toISOString(),
  }] : [];
  return { vulns, detections };
}

const host = (ctx: PullContext) => `securityhub.${ctx.config.region}.amazonaws.com`;

async function getFindings(ctx: PullContext, body: unknown) {
  const text = JSON.stringify(body);
  const headers = signV4({ host: host(ctx), path: '/findings', body: text, region: ctx.config.region, service: 'securityhub',
    accessKeyId: ctx.secret.access_key_id, secretAccessKey: ctx.secret.secret_access_key, sessionToken: ctx.secret.session_token || undefined });
  return requestJson<{ Findings?: Asff[]; NextToken?: string }>(ctx, LABEL, `https://${host(ctx)}/findings`, { method: 'POST', headers, body: text });
}

export const awsSecurityHub: Adapter = {
  kind: 'aws-security-hub',
  vendor: 'Amazon Web Services',
  product: 'Security Hub (Inspector, GuardDuty)',
  reads: ['vulnerability findings per cloud resource (Amazon Inspector and partner scanners)', 'GuardDuty threat findings per resource'],
  permissions: ['IAM user or role with only the AWS managed policy AWSSecurityHubReadOnlyAccess'],
  fields: [
    { name: 'region', label: 'Security Hub aggregation region', placeholder: 'eu-central-1' },
    { name: 'access_key_id', label: 'Access key ID', secret: true },
    { name: 'secret_access_key', label: 'Secret access key', secret: true },
    { name: 'session_token', label: 'Session token (temporary credentials only)', secret: true, optional: true },
  ],
  configSchema: configSchema as unknown as z.ZodType<Record<string, string>>,
  secretSchema: secretSchema as unknown as z.ZodType<Record<string, string>>,

  async test(ctx) {
    await getFindings(ctx, { MaxResults: 1 });
  },

  async *pull(ctx): AsyncGenerator<AdapterBatch> {
    const now = Date.now();
    const delta = ctx.since && now - ctx.since.getTime() < 7 * DAY_MS;
    // Full pull: every ACTIVE finding (a snapshot; anything missing has been archived). Delta: all changes since the last sync.
    const Filters = delta
      ? { UpdatedAt: [{ Start: new Date(ctx.since!.getTime() - 3600_000).toISOString(), End: new Date(now).toISOString() }] }
      : { RecordState: [{ Value: 'ACTIVE', Comparison: 'EQUALS' }] };
    let NextToken: string | undefined;
    for (let guard = 0; guard < 10_000; guard++) {
      const page = await getFindings(ctx, { Filters, MaxResults: 100, ...(NextToken ? { NextToken } : {}) });
      const mapped = (page.Findings ?? []).map(mapAsff);
      const vulns = mapped.flatMap((m) => m.vulns);
      const dets = mapped.flatMap((m) => m.detections);
      if (vulns.length || (!delta && guard === 0)) yield { kind: 'vulnerability', records: vulns, ...(delta ? {} : { snapshot: true }) };
      if (dets.length) yield { kind: 'detection', records: dets };
      NextToken = page.NextToken || undefined;
      if (!NextToken) break;
    }
  },
};
