/** Connector registry and sync service. */
import type { Postgrest } from '../postgrest';
import { ingest } from '../ingest';
import { recomputeRisk } from '../risk';
import { IngestRequest } from '../../src/engine/ingestSchema';
import { open, seal } from './crypto';
import type { Adapter } from './types';
import { assertCustomerHost } from './http';

import { microsoftDefender } from './microsoftDefender';
import { microsoftSentinel } from './microsoftSentinel';
import { crowdstrike } from './crowdstrike';
import { sentinelOne } from './sentinelone';
import { cortexXdr } from './cortexXdr';
import { trendVisionOne } from './trendVisionOne';
import { splunk } from './splunk';
import { qradar } from './qradar';
import { elastic } from './elastic';
import { googleSecOps } from './googleSecOps';
import { tenable } from './tenable';
import { qualys } from './qualys';
import { rapid7 } from './rapid7';
import { defenderForCloud } from './defenderForCloud';
import { wiz } from './wiz';
import { prismaCloud } from './prismaCloud';
import { awsSecurityHub } from './awsSecurityHub';
import { paloAltoFirewall, fortigate } from './firewalls';
import { entraIdProtection, okta, proofpointTap } from './identityEmail';
import { serviceNow, serviceNowLosses, jiraAssets } from './itsm';

export const ADAPTERS: Adapter[] = [microsoftSentinel, microsoftDefender, crowdstrike, sentinelOne, cortexXdr, trendVisionOne,
  splunk, qradar, googleSecOps, elastic,
  tenable, qualys, rapid7,
  defenderForCloud, wiz, prismaCloud, awsSecurityHub,
  paloAltoFirewall, fortigate, entraIdProtection, okta, proofpointTap,
  serviceNow, serviceNowLosses, jiraAssets];
export const adapterFor = (kind: string) => ADAPTERS.find((a) => a.kind === kind);

export function describeAdapters() {
  return ADAPTERS.map(({ kind, vendor, product, reads, permissions, fields }) => ({ kind, vendor, product, reads, permissions, fields }));
}

export class ConnectorError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

interface ConnectorRow {
  id: string; tenant_id: string; entity_id: string; kind: string; display_name: string; config: Record<string, string>;
  enabled: boolean; last_sync_at: string | null;
}

export async function createConnector(db: Postgrest, key: string, args: {
  tenantId: string; entityId: string; kind: string; displayName: string; config: unknown; secret: unknown; userId: string; log: (m: string) => void;
}) {
  const adapter = adapterFor(args.kind);
  if (!adapter) throw new ConnectorError(400, 'unknown connector type');
  const config = adapter.configSchema.safeParse(args.config);
  const secret = adapter.secretSchema.safeParse(args.secret);
  if (!config.success || !secret.success) throw new ConnectorError(400, 'connection details are incomplete');
  try {
    await adapter.test({ config: config.data, secret: secret.data, since: null, fetch, log: args.log, checkHost: assertCustomerHost });
  } catch (e) {
    throw new ConnectorError(422, `could not connect with these credentials: ${(e as Error).message}`);
  }
  const [row] = await db.request<ConnectorRow[]>('/connectors?select=*', {
    method: 'POST', prefer: 'return=representation',
    body: { tenant_id: args.tenantId, entity_id: args.entityId, kind: args.kind, display_name: args.displayName, config: config.data,
      created_by: args.userId, last_status: 'connected', last_message: 'Credentials verified (read-only)' },
  });
  await db.request('/connector_secrets', { method: 'POST', prefer: 'return=minimal', body: { connector_id: row.id, secret: seal(secret.data, key) } });
  return row;
}

export async function syncConnector(db: Postgrest, key: string, connectorId: string, userId: string | null, log: (m: string) => void) {
  const [c] = await db.request<ConnectorRow[]>(`/connectors?id=eq.${connectorId}&select=*`);
  if (!c) throw new ConnectorError(404, 'connector not found');
  const adapter = adapterFor(c.kind);
  if (!adapter) throw new ConnectorError(400, 'connector type no longer available');
  const [s] = await db.request<Array<{ secret: { iv: string; tag: string; data: string } }>>(`/connector_secrets?connector_id=eq.${c.id}&select=secret`);
  if (!s) throw new ConnectorError(409, 'connector has no stored credentials');
  const [tenant] = await db.request<Array<{ is_demo: boolean }>>(`/tenants?id=eq.${c.tenant_id}&select=is_demo`);
  const started = new Date();
  const totals = { batches: 0, records: 0, events: 0, duplicates: 0, assets_created: 0, assets_updated: 0, losses: 0 };
  try {
    const ctx = { config: c.config, secret: open<Record<string, string>>(s.secret, key), since: c.last_sync_at ? new Date(c.last_sync_at) : null, fetch, log, checkHost: assertCustomerHost };
    let snapshot = false;
    for await (const batch of adapter.pull(ctx)) {
      if (batch.kind === 'vulnerability' && batch.snapshot) snapshot = true;
      const parts = batch.records.length ? Array.from({ length: Math.ceil(batch.records.length / 5000) }, (_, i) => batch.records.slice(i * 5000, i * 5000 + 5000)) : [[]];
      for (const part of parts) {
        const req = IngestRequest.parse({ ...batch, records: part, entity_id: c.entity_id, source_system: `${adapter.vendor} ${adapter.product}` });
        const r = await ingest(db, c.tenant_id, req, userId, !!tenant?.is_demo, c.id);
        totals.batches++; totals.records += r.records; totals.events += r.events; totals.duplicates += r.duplicates; totals.assets_created += r.assets_created;
        totals.assets_updated += (r as { assets_updated?: number }).assets_updated ?? 0;
        totals.losses += (r as { losses?: number }).losses ?? 0;
      }
    }
    if (snapshot) {
      // Full export: anything from this source that the export no longer contains has been remediated.
      const gone = await db.request<unknown[]>(
        `/findings?tenant_id=eq.${c.tenant_id}&entity_id=eq.${c.entity_id}&source_system=eq.${encodeURIComponent(`${adapter.vendor} ${adapter.product}`)}&status=eq.open&last_seen_at=lt.${started.toISOString()}&select=id`,
        { method: 'PATCH', prefer: 'return=representation', body: { status: 'resolved', resolved_at: new Date().toISOString() } });
      if (gone.length) { totals.events += gone.length; log(`connector ${c.id}: ${gone.length} findings no longer reported, marked resolved`); }
    }
    const msg = `${totals.events} new events from ${totals.records} records (${totals.duplicates} duplicates, ${totals.assets_created} new assets${totals.assets_updated ? `, ${totals.assets_updated} assets updated from the CMDB` : ''}${totals.losses ? `, ${totals.losses} incident losses new or changed` : ''})`;
    await db.request(`/connectors?id=eq.${c.id}`, { method: 'PATCH', prefer: 'return=minimal',
      body: { last_sync_at: started.toISOString(), last_status: 'ok', last_message: msg } });
    if (totals.events > 0 || totals.assets_updated > 0 || totals.assets_created > 0 || totals.losses > 0) await recomputeRisk(db, c.tenant_id, 'ingest', userId).catch((e) => log(`risk after sync: ${(e as Error).message}`));
    return { ...totals, message: msg };
  } catch (e) {
    const message = (e as Error).message.slice(0, 500);
    await db.request(`/connectors?id=eq.${c.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { last_status: 'error', last_message: message } });
    throw new ConnectorError(502, `sync failed: ${message}`);
  }
}

export async function syncDue(db: Postgrest, key: string, everyMinutes: number, log: (m: string) => void) {
  const cutoff = new Date(Date.now() - everyMinutes * 60_000).toISOString();
  const due = await db.request<ConnectorRow[]>(`/connectors?enabled=is.true&or=(last_sync_at.is.null,last_sync_at.lt.${cutoff})&select=id`);
  for (const c of due) {
    try { await syncConnector(db, key, c.id, null, log); } catch (e) { log(`connector ${c.id}: ${(e as Error).message}`); }
  }
}
