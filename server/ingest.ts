/**
 * Stage 1-2 ingestion (design package section 3.6): adapter output -> severity crosswalk -> canonical events + findings.
 * Every connector (Defender, CrowdStrike, Cortex XDR, scanners ...) produces these two record shapes; this module is
 * shared, so adding a product means adding one adapter, not changing the model.
 */
import { z } from 'zod';
import { AssetHint, IngestRequest } from '../src/engine/ingestSchema';
import type { Postgrest } from './postgrest';
import { controlOutcome, CROSSWALK_VERSION, toCanonicalTier } from '../src/engine/crosswalk';
import { dedupDetections, DEFAULT_MODEL_PARAMS } from '../src/engine/modelA';

export { IngestRequest };



interface AssetRow { id: string; external_ref: string | null; asset_class: string; primary_control: string }

const chunks = <T>(xs: T[], n = 200) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
/** Same rule as assets.host_key (migration 106): IPv4 kept whole, otherwise the short host name, lower case. */
export const hostKeyOf = (name: string) => { const n = name.trim(); return /^\d{1,3}(\.\d{1,3}){3}$/.test(n) ? n : n.split('.')[0].toLowerCase(); };
const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

type Hint = Pick<z.infer<z.ZodObject<typeof AssetHint>>, 'asset_ref' | 'asset_name'>;

/** Matches refs to existing assets: exact reference, a known alias, or a unique short-host-name match (recorded as an alias). */
async function matchAssets(db: Postgrest, tenantId: string, entityId: string, hints: Hint[], sourceSystem: string) {
  const existing = new Map<string, AssetRow>();
  const refs = [...new Set(hints.map((h) => h.asset_ref))];
  for (const part of chunks(refs)) {
    const rows = await db.request<AssetRow[]>(
      `/assets?entity_id=eq.${entityId}&external_ref=in.(${part.map(quote).map(encodeURIComponent).join(',')})&select=id,external_ref,asset_class,primary_control`);
    for (const r of rows) existing.set(r.external_ref!, r);
  }
  // Known aliases: references another tool used for an asset already on the platform.
  let missing = refs.filter((r) => !existing.has(r));
  for (const part of chunks(missing)) {
    const rows = await db.request<Array<{ external_ref: string; asset: AssetRow | null }>>(
      `/asset_aliases?entity_id=eq.${entityId}&external_ref=in.(${part.map(quote).map(encodeURIComponent).join(',')})&select=external_ref,asset:assets(id,external_ref,asset_class,primary_control)`);
    for (const r of rows) if (r.asset) existing.set(r.external_ref, r.asset);
  }
  // New reference: match an existing asset of this entity by short host name, only when exactly one asset matches.
  missing = refs.filter((r) => !existing.has(r));
  const keyOf = (r: string) => {
    const h = hints.find((x) => x.asset_ref === r)!;
    return hostKeyOf(h.asset_name ?? r.replace(/^(host|dns|ip):/, ''));
  };
  const wanted = [...new Set(missing.map(keyOf).filter((k) => k.length >= 2))];
  const byKey = new Map<string, AssetRow[]>();
  for (const part of chunks(wanted)) {
    const rows = await db.request<Array<AssetRow & { host_key: string }>>(
      `/assets?entity_id=eq.${entityId}&host_key=in.(${part.map(quote).map(encodeURIComponent).join(',')})&select=id,external_ref,asset_class,primary_control,host_key`);
    for (const r of rows) byKey.set(r.host_key, [...(byKey.get(r.host_key) ?? []), r]);
  }
  const aliases = [];
  for (const r of missing) {
    const match = byKey.get(keyOf(r));
    if (match?.length === 1) { existing.set(r, match[0]); aliases.push({ tenant_id: tenantId, entity_id: entityId, asset_id: match[0].id, external_ref: r, source_system: sourceSystem }); }
  }
  if (aliases.length) await db.request('/asset_aliases?on_conflict=entity_id,external_ref', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: aliases });
  return existing;
}

/** Resolves asset refs to assets, creating unknown ones (GRL 5, 7: default class, UNMANAGED, low confidence). */
async function resolveAssets(db: Postgrest, tenantId: string, entityId: string, hints: Array<z.infer<z.ZodObject<typeof AssetHint>>>, isDemo: boolean, sourceSystem: string) {
  const existing = await matchAssets(db, tenantId, entityId, hints, sourceSystem);
  const refs = [...new Set(hints.map((h) => h.asset_ref))];
  const missing = refs.filter((r) => !existing.has(r));
  let created = 0;
  for (const part of chunks(missing)) {
    const body = part.map((r) => {
      const h = hints.find((x) => x.asset_ref === r)!;
      return {
        tenant_id: tenantId, entity_id: entityId, name: h.asset_name ?? r, external_ref: r,
        asset_class: h.asset_class ?? 'INT_SERVER', control_tags: h.control_tags ?? [],
        confidence_flag: h.asset_class ? 'medium' : 'low', assignment_source: h.asset_class || h.control_tags ? 'vendor_tag' : 'default',
      };
    });
    const rows = await db.request<AssetRow[]>('/assets?select=id,external_ref,asset_class,primary_control', {
      method: 'POST', prefer: 'return=representation', body,
    });
    for (const r of rows) existing.set(r.external_ref!, r);
    created += rows.length;
  }
  void isDemo;
  return { byRef: existing, created };
}

export async function ingest(db: Postgrest, tenantId: string, req: IngestRequest, userId: string | null, isDemo: boolean, connectorId?: string) {
  if (req.kind === 'loss') return ingestLosses(db, tenantId, req, userId, isDemo, connectorId);
  const now = new Date().toISOString();
  const { byRef, created } = await resolveAssets(db, tenantId, req.entity_id, req.records, isDemo, req.source_system);
  let events = 0;
  let duplicates = 0;
  let monitoring = 0;
  let unrecognised = 0;
  let resolved = 0;

  if (req.kind === 'inventory') {
    // Apply the system of record's class and criticality; analysts' manual assignments are never overwritten.
    const groups = new Map<string, string[]>();
    for (const r of req.records) {
      const a = byRef.get(r.asset_ref);
      if (!a || (!r.asset_class && !r.criticality)) continue;
      const key = JSON.stringify([r.asset_class ?? null, r.criticality ?? null]);
      groups.set(key, [...(groups.get(key) ?? []), a.id]);
    }
    let updated = 0;
    for (const [key, ids] of groups) {
      const [cls, crit] = JSON.parse(key) as [string | null, string | null];
      for (const part of chunks([...new Set(ids)])) {
        // Only rows that actually change, so an unchanged CMDB does not trigger a recalculation every sync.
        const differs = [cls ? `asset_class.neq.${cls}` : '', crit ? `criticality.neq.${crit}` : '', 'assignment_source.neq.cmdb'].filter(Boolean).join(',');
        const rows = await db.request<unknown[]>(`/assets?id=in.(${part.join(',')})&assignment_source=neq.manual&or=(${differs})&select=id`, {
          method: 'PATCH', prefer: 'return=representation',
          body: { ...(cls ? { asset_class: cls } : {}), ...(crit ? { criticality: crit } : {}), assignment_source: 'cmdb', confidence_flag: 'high' } });
        updated += rows.length;
      }
    }
    const summary = { kind: req.kind, source_system: req.source_system, records: req.records.length, events: 0, duplicates: 0,
      assets_created: created, assets_updated: updated, monitoring_only: 0, unrecognised_severity: 0, resolved: 0, crosswalk_version: CROSSWALK_VERSION };
    await db.request('/audit_events', { method: 'POST', prefer: 'return=minimal', body: {
      tenant_id: tenantId, actor_id: userId, action: 'ingest', target_type: 'telemetry_batch', target_id: req.entity_id, details: { ...summary, connector_id: connectorId ?? null } } });
    return summary;
  }

  if (req.kind === 'vulnerability') {
    const refs = req.records.map((r) => r.finding_id);
    const prior = new Map<string, string>();
    for (const part of chunks(refs)) {
      const rows = await db.request<Array<{ finding_ref: string; first_seen_at: string }>>(
        `/findings?tenant_id=eq.${tenantId}&source_system=eq.${encodeURIComponent(req.source_system)}&finding_ref=in.(${part.map(quote).map(encodeURIComponent).join(',')})&select=finding_ref,first_seen_at`);
      for (const r of rows) prior.set(r.finding_ref, r.first_seen_at);
    }
    const findings = [];
    const evts = [];
    for (const r of req.records) {
      const a = byRef.get(r.asset_ref)!;
      const { tier, recognised } = toCanonicalTier(r);
      if (!recognised) unrecognised++;
      const exploit = !!r.exploit_available;
      const outcome = controlOutcome(tier, exploit);
      const closed = r.status !== 'open';
      if (closed) resolved++;
      findings.push({
        tenant_id: tenantId, entity_id: req.entity_id, asset_id: a.id, source_system: req.source_system, finding_ref: r.finding_id,
        cve: r.cve?.toUpperCase() ?? null, title: r.title ?? null, cvss: r.cvss ?? null, native_severity: r.native_severity ?? null,
        exploit_available: exploit, canonical_tier: tier, control_outcome: outcome, crosswalk_version: CROSSWALK_VERSION,
        status: closed ? 'resolved' : 'open', first_seen_at: prior.get(r.finding_id) ?? r.observed_at, last_seen_at: r.observed_at,
        resolved_at: closed ? r.observed_at : null, is_demo: isDemo,
      });
      evts.push({
        tenant_id: tenantId, entity_id: req.entity_id, asset_id: a.id, event_type: 'Vulnerability',
        bucket_key: `${a.asset_class}:${a.primary_control}`, canonical_tier: tier,
        payload: { finding_id: r.finding_id, cve: r.cve ?? null, cvss: r.cvss ?? null, native_severity: r.native_severity ?? null,
          exploit_available: exploit, control_outcome: outcome, status: closed ? 'resolved' : 'open', title: r.title ?? null,
          crosswalk_version: CROSSWALK_VERSION },
        confidence_flag: recognised ? 'high' : 'low', source_system: req.source_system,
        source_ref: `${r.finding_id}:${r.observed_at.slice(0, 10)}:${closed ? 'resolved' : 'open'}`, occurred_at: r.observed_at,
        schema_version: 1, is_demo: isDemo,
      });
    }
    for (const part of chunks(findings, 500)) {
      await db.request('/findings?on_conflict=tenant_id,source_system,finding_ref', {
        method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: part });
    }
    for (const part of chunks(evts, 500)) {
      const rows = await db.request<unknown[]>('/canonical_events?on_conflict=tenant_id,source_system,source_ref&select=id', {
        method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation', body: part });
      events += rows.length;
      duplicates += part.length - rows.length;
    }
    const scanned = [...new Set([...req.records.map((r) => r.asset_ref), ...(req.scanned_asset_refs ?? [])])]
      .map((r) => byRef.get(r)?.id).filter((x): x is string => !!x);
    for (const part of chunks(scanned)) {
      await db.request(`/assets?id=in.(${part.join(',')})`, { method: 'PATCH', prefer: 'return=minimal', body: { last_scanned_at: now, last_seen_at: now } });
    }
  } else {
    const window = DEFAULT_MODEL_PARAMS.dedupWindowMinutes;
    const mapped = req.records.map((r) => {
      const a = byRef.get(r.asset_ref)!;
      const { tier, recognised } = toCanonicalTier(r);
      if (!recognised) unrecognised++;
      return { r, a, tier, recognised, entity_id: req.entity_id, asset_class: a.asset_class, signature: r.threat_signature, occurred_at: r.detected_at };
    });
    // Collapse multi-source / repeated alerts for one real event (GRL 4), against this batch and recent stored events.
    const minT = new Date(Math.min(...mapped.map((m) => Date.parse(m.occurred_at))) - window * 60_000).toISOString();
    const recent = mapped.length ? await db.request<Array<{ bucket_key: string; occurred_at: string; payload: { threat_signature?: string } }>>(
      `/canonical_events?tenant_id=eq.${tenantId}&entity_id=eq.${req.entity_id}&event_type=eq.TEF&occurred_at=gte.${minT}&select=bucket_key,occurred_at,payload&limit=10000`) : [];
    const stored = recent.map((e) => ({ entity_id: req.entity_id, asset_class: e.bucket_key.split(':')[0], signature: e.payload?.threat_signature ?? '', occurred_at: e.occurred_at, stored: true }));
    const kept = dedupDetections([...stored, ...mapped.map((m) => ({ ...m, stored: false }))], window).filter((x) => !x.stored) as unknown as typeof mapped;
    duplicates += mapped.length - kept.length;
    const evts = kept.map((m) => {
      const counts = m.tier === 'Critical' || m.tier === 'High';
      if (!counts) monitoring++;
      return {
        tenant_id: tenantId, entity_id: req.entity_id, asset_id: m.a.id, event_type: 'TEF', bucket_key: `${m.a.asset_class}:${m.a.primary_control}`,
        canonical_tier: m.tier,
        payload: { alert_id: m.r.alert_id, threat_signature: m.r.threat_signature, native_severity: m.r.native_severity ?? null,
          monitoring_only: !counts, crosswalk_version: CROSSWALK_VERSION },
        confidence_flag: m.recognised ? 'high' : 'low', source_system: req.source_system, source_ref: m.r.alert_id,
        occurred_at: m.r.detected_at, schema_version: 1, is_demo: isDemo,
      };
    });
    for (const part of chunks(evts, 500)) {
      const rows = await db.request<unknown[]>('/canonical_events?on_conflict=tenant_id,source_system,source_ref&select=id', {
        method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation', body: part });
      events += rows.length;
      duplicates += part.length - rows.length;
    }
    const seen = [...new Set(kept.map((m) => m.a.id))];
    for (const part of chunks(seen)) {
      await db.request(`/assets?id=in.(${part.join(',')})`, { method: 'PATCH', prefer: 'return=minimal', body: { last_seen_at: now } });
    }
  }

  const summary = { kind: req.kind, source_system: req.source_system, records: req.records.length, events, duplicates,
    assets_created: created, monitoring_only: monitoring, unrecognised_severity: unrecognised, resolved, crosswalk_version: CROSSWALK_VERSION };
  await db.request('/audit_events', { method: 'POST', prefer: 'return=minimal', body: {
    tenant_id: tenantId, actor_id: userId, action: 'ingest', target_type: 'telemetry_batch', target_id: req.entity_id, details: { ...summary, connector_id: connectorId ?? null } } });
  return summary;
}

/**
 * Incident losses: upserted by (source, reference) so a cost that grows as the incident is worked is updated in place.
 * The asset is matched to an existing one (never created from a loss); otherwise the record's asset class is used.
 */
async function ingestLosses(db: Postgrest, tenantId: string, req: Extract<IngestRequest, { kind: 'loss' }>, userId: string | null,
  isDemo: boolean, connectorId?: string) {
  const hints = req.records.filter((r) => !!r.asset_ref).map((r) => ({ asset_ref: r.asset_ref! }));
  const byRef = await matchAssets(db, tenantId, req.entity_id, hints, req.source_system);
  let unmatched = 0;
  const rows = [];
  for (const r of req.records) {
    const a = r.asset_ref ? byRef.get(r.asset_ref) : undefined;
    const cls = a?.asset_class ?? r.asset_class;
    if (r.asset_ref && !a) unmatched++;
    if (!cls) continue;
    rows.push({
      tenant_id: tenantId, entity_id: req.entity_id, asset_id: a?.id ?? null, asset_class: cls, source_system: req.source_system,
      loss_ref: r.loss_id, title: r.title ?? null, occurred_at: r.occurred_at.slice(0, 10), primary_amount: r.primary_amount,
      secondary_amount: r.secondary_amount ?? 0, currency: r.currency, is_demo: isDemo, created_by: userId, updated_at: new Date().toISOString(),
    });
  }
  // Write only new or changed losses, so an unchanged ITSM export does not trigger a recalculation every sync.
  const changed: typeof rows = [];
  for (const part of chunks(rows)) {
    const list = part.map((r) => `"${r.loss_ref.replace(/["\\]/g, '')}"`).join(',');
    const existing = await db.request<Array<{ loss_ref: string; asset_id: string | null; asset_class: string; occurred_at: string;
      primary_amount: string; secondary_amount: string; currency: string; title: string | null }>>(
      `/loss_events?tenant_id=eq.${tenantId}&source_system=eq.${encodeURIComponent(req.source_system)}&loss_ref=in.(${encodeURIComponent(list)})`
      + '&select=loss_ref,asset_id,asset_class,occurred_at,primary_amount,secondary_amount,currency,title');
    const old = new Map(existing.map((e) => [e.loss_ref, e]));
    for (const r of part) {
      const e = old.get(r.loss_ref);
      if (e && e.asset_id === r.asset_id && e.asset_class === r.asset_class && e.occurred_at === r.occurred_at && e.currency === r.currency
        && Number(e.primary_amount) === r.primary_amount && Number(e.secondary_amount) === r.secondary_amount && e.title === r.title) continue;
      changed.push(r);
    }
  }
  for (const part of chunks(changed)) {
    await db.request('/loss_events?on_conflict=tenant_id,source_system,loss_ref', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: part });
  }
  const summary = { kind: req.kind, source_system: req.source_system, records: req.records.length, losses: changed.length,
    unmatched_assets: unmatched, skipped: req.records.length - rows.length, events: 0, duplicates: 0, assets_created: 0, monitoring_only: 0, unrecognised_severity: 0, resolved: 0,
    crosswalk_version: CROSSWALK_VERSION };
  await db.request('/audit_events', { method: 'POST', prefer: 'return=minimal', body: {
    tenant_id: tenantId, actor_id: userId, action: 'ingest', target_type: 'loss_batch', target_id: req.entity_id,
    details: { ...summary, connector_id: connectorId ?? null } } });
  return summary;
}
