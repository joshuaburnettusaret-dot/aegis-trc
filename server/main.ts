/**
 * AEGIS-TRC API service.
 * Runs the FAIR and costing engines server-side and is the only writer of simulation_runs and cost_estimate_runs.
 * Authorisation: the caller's JWT is verified here, and reads go through PostgREST with that JWT so RLS applies.
 */
import express, { NextFunction, Request, Response } from 'express';
import { verifyUserToken, VerifiedUser } from './auth';
import { Postgrest, PostgrestError } from './postgrest';
import { latestRate, refreshEcbRates } from './fx';
import { FairInputsSchema, RunRequestSchema, buildRunRecord, Currency } from '../src/engine/scenario';
import { newSeed } from '../src/engine/random';
import { ENGINE_VERSION } from '../src/engine/fair';
import { ActualRow, buildCostRunRecord, COST_ENGINE_VERSION, CostLineRow, EstimateItemsSchema, FxQuoteApplied } from '../src/engine/costing';
import { z } from 'zod';
import { ingest, IngestRequest } from './ingest';
import { computeRisk, ensureDefaultParams, loadParams, recomputeRisk, RiskError } from './risk';
import { validateProposal } from '../src/engine/paramGovernance';
import { ModelParamsSchema } from '../src/engine/modelA';
import { refreshEpss, refreshKev } from './threatIntel';
import { ConnectorError, createConnector, describeAdapters, syncConnector, syncDue } from './connectors';
import { alreadyRegistered, GoTrueAdmin, GoTrueError } from './gotrue';
import { collectStatus } from './status';
import { timingSafeEqual } from 'node:crypto';

const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
};
const JWT_SECRET = env('JWT_SECRET');
/** Encrypts connector credentials at rest; connectors are unavailable without it. */
const CONNECTOR_KEY = process.env.CONNECTOR_KEY ?? '';
const db = new Postgrest(process.env.POSTGREST_URL ?? 'http://rest:3000', env('SERVICE_ROLE_KEY'));
const gotrue = new GoTrueAdmin(process.env.AUTH_URL ?? 'http://auth:9999', env('SERVICE_ROLE_KEY'));
/** Public URL of the app (links in invitations, SSO metadata for the customer's identity provider). */
const SITE_URL = (process.env.SITE_URL ?? 'http://localhost:8080').replace(/\/+$/, '');
const MAIL_ENABLED = !!process.env.SMTP_HOST;
const SAML_ENABLED = process.env.SAML_ENABLED === 'true';
const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);

const app = express();
app.disable('x-powered-by');
const smallJson = express.json({ limit: '256kb' });
// Telemetry batches are larger; that route has its own parser.
app.use((req, res, next) => (req.path === '/api/v1/ingest' ? next() : smallJson(req, res, next)));

type AuthedRequest = Request & { user?: VerifiedUser };

const requireUser = (req: AuthedRequest, res: Response, next: NextFunction) => {
  const user = verifyUserToken(req.header('authorization'), JWT_SECRET);
  if (!user) return res.status(401).json({ error: 'sign in required' });
  req.user = user;
  next();
};

// Simple per-user limits over a 10-minute window: 20 runs, 120 telemetry imports.
const recent = new Map<string, number[]>();
const rateLimited = (userId: string, bucket = 'runs', max = 20) => {
  const now = Date.now();
  const key = `${bucket}:${userId}`;
  const list = (recent.get(key) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  if (list.length >= max) return true;
  list.push(now);
  recent.set(key, list);
  return false;
};
setInterval(() => {
  const now = Date.now();
  for (const [k, list] of recent) if (!list.some((t) => now - t < 10 * 60 * 1000)) recent.delete(k);
}, 10 * 60 * 1000).unref();

app.get('/api/health', (_req, res) => res.json({ ok: true, engine: ENGINE_VERSION, costEngine: COST_ENGINE_VERSION }));

// Monitoring: every dependency's state. Needs STATUS_TOKEN (a long random value) as a bearer token.
const STATUS_TOKEN = process.env.STATUS_TOKEN ?? '';
app.get('/api/health/status', async (req, res) => {
  const given = Buffer.from(req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? '');
  const want = Buffer.from(STATUS_TOKEN);
  if (STATUS_TOKEN.length < 16 || given.length !== want.length || !timingSafeEqual(given, want)) {
    return res.status(404).json({ error: 'not found' });
  }
  const report = await collectStatus({
    db, authUrl: process.env.AUTH_URL ?? 'http://auth:9999', threatIntel: process.env.THREAT_INTEL !== 'off',
    backupDir: process.env.BACKUP_STATUS_DIR || undefined,
  });
  res.status(report.status === 'fail' ? 503 : 200).json(report);
});

app.post('/api/v1/simulations', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const parsed = RunRequestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid request', details: parsed.error.issues });
  if (rateLimited(user.id)) return res.status(429).json({ error: 'too many runs; try again in a few minutes' });

  try {
    // Read with the user's token: RLS decides whether they can see this scenario.
    const scenarios = await db.request<Array<{ id: string; tenant_id: string; fair_inputs: unknown }>>(
      `/scenarios?id=eq.${parsed.data.scenario_id}&select=id,tenant_id,fair_inputs`, { token: user.token });
    const scenario = scenarios[0];
    if (!scenario) return res.status(404).json({ error: 'scenario not found' });

    const memberships = await db.request<Array<{ tenant_id: string; role: string; base_currency: Currency; is_demo: boolean }>>(
      '/rpc/my_tenants', { token: user.token, method: 'POST', body: {} });
    const m = memberships.find((t) => t.tenant_id === scenario.tenant_id);
    if (!m || !['owner', 'admin', 'analyst'].includes(m.role)) {
      return res.status(403).json({ error: 'analyst role required to run simulations' });
    }

    const inputs = FairInputsSchema.safeParse(scenario.fair_inputs);
    if (!inputs.success) {
      return res.status(422).json({ error: 'scenario inputs are incomplete', details: inputs.error.issues });
    }

    const reporting = m.base_currency;
    const quote = await latestRate(db, inputs.data.currency, reporting);
    if (!quote) return res.status(503).json({ error: `no ${inputs.data.currency}/${reporting} exchange rate available yet` });

    const seed = parsed.data.seed ?? newSeed();
    const { row, result } = buildRunRecord({
      tenantId: scenario.tenant_id, scenarioId: scenario.id, userId: user.id, inputs: inputs.data,
      fx: { from: inputs.data.currency, to: reporting, rate: quote.rate, date: quote.date, source: quote.source },
      iterations: parsed.data.iterations, seed, isDemo: m.is_demo,
    });

    const [saved] = await db.request<Array<{ id: string; created_at: string }>>('/simulation_runs?select=id,created_at', {
      method: 'POST', prefer: 'return=representation', body: row,
    });
    log(`run ${saved.id} tenant=${scenario.tenant_id} scenario=${scenario.id} iterations=${result.iterations} ms=${result.durationMs}`);
    res.status(201).json({ id: saved.id, created_at: saved.created_at, ...row });
  } catch (e) {
    if (e instanceof PostgrestError) {
      log(`postgrest ${e.status}: ${e.message}`);
      return res.status(e.status === 401 ? 401 : 502).json({ error: 'database request failed' });
    }
    log(`error: ${(e as Error).stack}`);
    res.status(500).json({ error: 'simulation failed' });
  }
});

type Membership = { tenant_id: string; role: string; base_currency: Currency; is_demo: boolean };
async function membership(user: VerifiedUser, tenantId: string): Promise<Membership | undefined> {
  const rows = await db.request<Membership[]>('/rpc/my_tenants', { token: user.token, method: 'POST', body: {} });
  return rows.find((t) => t.tenant_id === tenantId);
}
const canAnalyse = (m?: Membership) => !!m && ['owner', 'admin', 'analyst'].includes(m.role);

function fail(res: Response, e: unknown, what: string) {
  if (e instanceof RiskError || e instanceof ConnectorError) return res.status(e.status).json({ error: e.message });
  if (e instanceof PostgrestError) {
    log(`postgrest ${e.status}: ${e.message}`);
    return res.status(e.status === 401 ? 401 : 502).json({ error: 'database request failed' });
  }
  log(`error: ${(e as Error).stack}`);
  return res.status(500).json({ error: `${what} failed` });
}

// Telemetry ingestion (adapter output). Used by connectors and by analysts importing exports.
// Sign-in is checked before the (large) body is parsed.
app.post('/api/v1/ingest', requireUser, express.json({ limit: '10mb' }), async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (rateLimited(user.id, 'ingest', 120)) return res.status(429).json({ error: 'too many imports; try again in a few minutes' });
  const parsed = IngestRequest.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid records', details: parsed.error.issues.slice(0, 20) });
  try {
    const ents = await db.request<Array<{ id: string; tenant_id: string }>>(
      `/entities?id=eq.${parsed.data.entity_id}&select=id,tenant_id`, { token: user.token });
    if (!ents[0]) return res.status(404).json({ error: 'entity not found' });
    const m = await membership(user, ents[0].tenant_id);
    if (!canAnalyse(m)) return res.status(403).json({ error: 'analyst role required to import telemetry' });
    const summary = await ingest(db, ents[0].tenant_id, parsed.data, user.id, m!.is_demo);
    let risk = null;
    try {
      const run = await recomputeRisk(db, ents[0].tenant_id, 'ingest', user.id);
      risk = run && { id: run.id, p50: run.p50, p90: run.p90, mean: run.mean, currency: run.currency };
    } catch (e) {
      log(`risk recompute after ingest failed: ${(e as Error).message}`);
    }
    log(`ingest tenant=${ents[0].tenant_id} ${JSON.stringify(summary)}`);
    res.status(201).json({ ...summary, risk });
  } catch (e) { fail(res, e, 'ingest'); }
});

// Recompute the organisation's risk register on demand.
app.post('/api/v1/risk-runs', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const parsed = z.object({ tenant_id: z.string().guid() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid request' });
  if (rateLimited(user.id)) return res.status(429).json({ error: 'too many runs; try again in a few minutes' });
  try {
    const m = await membership(user, parsed.data.tenant_id);
    if (!m) return res.status(404).json({ error: 'organisation not found' });
    if (!canAnalyse(m)) return res.status(403).json({ error: 'analyst role required to recompute risk' });
    const run = await recomputeRisk(db, parsed.data.tenant_id, 'manual', user.id);
    if (!run) return res.status(422).json({ error: 'no assets yet: connect a data source or add assets first' });
    res.status(201).json(run);
  } catch (e) { fail(res, e, 'risk run'); }
});

// ---- Model parameter governance (four-eyes) ------------------------------------------------
// Owners/admins propose a full parameter set; the API validates it against the engine schema and stores it as 'proposed'.
// The decision is made by the database function decide_model_parameters with the decider's own token (another owner, or an
// Aegis platform admin), so the rules hold however it is called. Approval triggers a risk recompute.
const dbMessage = (e: unknown) => (e instanceof PostgrestError && e.status === 400 ? e.message : null);

app.post('/api/v1/model-parameters', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const body = z.object({
    tenant_id: z.string().guid(), params: z.record(z.string(), z.unknown()), reason: z.string().trim().min(10).max(2000),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid request: a reason of at least 10 characters is required' });
  try {
    const m = await membership(user, body.data.tenant_id);
    if (!m) return res.status(404).json({ error: 'organisation not found' });
    if (!['owner', 'admin'].includes(m.role)) return res.status(403).json({ error: 'admin role required to propose parameter changes' });
    const current = await loadParams(db, body.data.tenant_id);
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const count = await db.request<Array<{ id: string }>>(`/model_parameters?tenant_id=eq.${body.data.tenant_id}&select=id`);
    const version = `params-${day}-${count.length + 1}`;
    const checked = validateProposal({ ...body.data.params, version }, current);
    if (!checked.params) return res.status(400).json({ error: 'parameter set is not valid', details: checked.problems });
    const [row] = await db.request<Array<Record<string, unknown>>>('/model_parameters?select=*', {
      method: 'POST', prefer: 'return=representation',
      body: { tenant_id: body.data.tenant_id, version, params: checked.params, status: 'proposed', notes: body.data.reason,
        based_on: current.version, created_by: user.id },
    });
    log(`model parameters ${version} proposed tenant=${body.data.tenant_id}`);
    res.status(201).json(row);
  } catch (e) {
    if (e instanceof PostgrestError && e.status === 409) return res.status(409).json({ error: 'a proposal is already waiting for a decision' });
    fail(res, e, 'proposal');
  }
});

/** Risk with a proposal's parameters, computed but not stored, so the approver sees the effect before deciding. */
app.post('/api/v1/model-parameters/:id/preview', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (!z.string().guid().safeParse(req.params.id).success) return res.status(400).json({ error: 'invalid id' });
  if (rateLimited(user.id)) return res.status(429).json({ error: 'too many runs; try again in a few minutes' });
  try {
    // Read with the caller's token: RLS decides whether they may see the proposal.
    const rows = await db.request<Array<{ tenant_id: string | null; params: unknown }>>(
      `/model_parameters?id=eq.${req.params.id}&select=tenant_id,params`, { token: user.token });
    if (!rows[0]?.tenant_id) return res.status(404).json({ error: 'proposal not found' });
    const tenantId = rows[0].tenant_id;
    if (!user.platformAdmin && !canAnalyse(await membership(user, tenantId))) {
      return res.status(403).json({ error: 'analyst role required to preview' });
    }
    const params = ModelParamsSchema.safeParse(rows[0].params);
    if (!params.success) return res.status(422).json({ error: 'stored parameter set is not valid' });
    // Same seed for both, so the difference comes from the parameters and not from sampling noise.
    const seed = newSeed();
    const current = await computeRisk(db, tenantId, 'manual', user.id, await loadParams(db, tenantId), seed);
    const proposed = await computeRisk(db, tenantId, 'manual', user.id, params.data, seed);
    if (!current || !proposed) return res.status(422).json({ error: 'no assets yet: nothing to compare' });
    const pick = (r: NonNullable<typeof current>) => ({
      params_version: r.params_version, currency: r.currency, p10: r.p10, p50: r.p50, p90: r.p90, mean: r.mean, confidence: r.confidence,
    });
    res.json({ current: pick(current), proposed: pick(proposed) });
  } catch (e) { fail(res, e, 'preview'); }
});

app.post('/api/v1/model-parameters/:id/decide', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const body = z.object({ approve: z.boolean(), note: z.string().trim().max(2000).optional() }).safeParse(req.body);
  if (!z.string().guid().safeParse(req.params.id).success || !body.success) return res.status(400).json({ error: 'invalid request' });
  try {
    const tenantId = await db.request<string>('/rpc/decide_model_parameters', {
      method: 'POST', token: user.token,
      body: { p_id: req.params.id, p_approve: body.data.approve, p_note: body.data.note || null },
    });
    log(`model parameters ${req.params.id} ${body.data.approve ? 'approved' : 'rejected'} by ${user.id}`);
    let risk = null;
    if (body.data.approve) {
      try {
        const run = await recomputeRisk(db, tenantId, 'manual', user.id);
        risk = run && { id: run.id, p50: run.p50, p90: run.p90, mean: run.mean, currency: run.currency, params_version: run.params_version };
      } catch (e) { log(`risk recompute after parameter approval failed: ${(e as Error).message}`); }
    }
    res.json({ ok: true, risk });
  } catch (e) {
    const msg = dbMessage(e);
    if (msg) return res.status(409).json({ error: msg });
    fail(res, e, 'decision');
  }
});

// ---- Read-only connectors to customer security tools --------------------------------------
const needKey = (res: Response) => {
  if (/^[0-9a-f]{64}$/i.test(CONNECTOR_KEY)) return false;
  res.status(503).json({ error: 'connectors are not configured on this server (CONNECTOR_KEY missing)' });
  return true;
};

app.get('/api/v1/connector-kinds', requireUser, (_req, res) => res.json(describeAdapters()));

app.post('/api/v1/connectors', requireUser, async (req: AuthedRequest, res: Response) => {
  if (needKey(res)) return;
  const user = req.user!;
  const body = z.object({
    entity_id: z.string().guid(), kind: z.string().min(1).max(60), display_name: z.string().trim().min(2).max(120),
    config: z.record(z.string(), z.string()), secret: z.record(z.string(), z.string()),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid request' });
  try {
    const ents = await db.request<Array<{ tenant_id: string }>>(`/entities?id=eq.${body.data.entity_id}&select=tenant_id`, { token: user.token });
    if (!ents[0]) return res.status(404).json({ error: 'entity not found' });
    const m = await membership(user, ents[0].tenant_id);
    if (!m || !['owner', 'admin'].includes(m.role)) return res.status(403).json({ error: 'admin role required to add connectors' });
    const row = await createConnector(db, CONNECTOR_KEY, {
      tenantId: ents[0].tenant_id, entityId: body.data.entity_id, kind: body.data.kind, displayName: body.data.display_name,
      config: body.data.config, secret: body.data.secret, userId: user.id, log,
    });
    log(`connector ${row.id} created kind=${row.kind} tenant=${row.tenant_id}`);
    res.status(201).json(row);
  } catch (e) { fail(res, e, 'connector'); }
});

app.post('/api/v1/connectors/:id/sync', requireUser, async (req: AuthedRequest, res: Response) => {
  if (needKey(res)) return;
  const user = req.user!;
  if (!z.string().guid().safeParse(req.params.id).success) return res.status(400).json({ error: 'invalid connector id' });
  if (rateLimited(user.id)) return res.status(429).json({ error: 'too many requests; try again in a few minutes' });
  try {
    const rows = await db.request<Array<{ tenant_id: string }>>(`/connectors?id=eq.${req.params.id}&select=tenant_id`, { token: user.token });
    if (!rows[0]) return res.status(404).json({ error: 'connector not found' });
    if (!canAnalyse(await membership(user, rows[0].tenant_id))) return res.status(403).json({ error: 'analyst role required to sync' });
    res.json(await syncConnector(db, CONNECTOR_KEY, String(req.params.id), user.id, log));
  } catch (e) { fail(res, e, 'sync'); }
});

const CostRunRequestSchema = z.object({
  estimate_id: z.string().guid(),
  iterations: z.number().int().min(1000).max(100000).default(10000),
  seed: z.number().int().min(0).max(0xffffffff).optional(),
});

app.post('/api/v1/cost-runs', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const parsed = CostRunRequestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid request', details: parsed.error.issues });
  if (rateLimited(user.id)) return res.status(429).json({ error: 'too many runs; try again in a few minutes' });

  try {
    const estimates = await db.request<Array<{ id: string; tenant_id: string; items: unknown }>>(
      `/cost_estimates?id=eq.${parsed.data.estimate_id}&select=id,tenant_id,items`, { token: user.token });
    const estimate = estimates[0];
    if (!estimate) return res.status(404).json({ error: 'estimate not found' });

    const memberships = await db.request<Array<{ tenant_id: string; role: string; base_currency: Currency; is_demo: boolean }>>(
      '/rpc/my_tenants', { token: user.token, method: 'POST', body: {} });
    const m = memberships.find((t) => t.tenant_id === estimate.tenant_id);
    if (!m || !['owner', 'admin', 'analyst'].includes(m.role)) {
      return res.status(403).json({ error: 'analyst role required to run estimates' });
    }

    const items = EstimateItemsSchema.safeParse(estimate.items);
    if (!items.success) return res.status(422).json({ error: 'estimate items are incomplete', details: items.error.issues });

    const ids = [...new Set(items.data.map((i) => i.cost_line_id))];
    const inList = `(${ids.join(',')})`;
    const lines = await db.request<CostLineRow[]>(
      `/cost_lines?id=in.${inList}&tenant_id=eq.${estimate.tenant_id}&select=id,name,component,unit,currency,quote_low,quote_high,quote_source`,
      { token: user.token });
    if (lines.length !== ids.length) return res.status(422).json({ error: 'estimate refers to cost lines that no longer exist' });
    // Model B: recorded actuals (invoices, SOWs, contracts) calibrate each line's unit-cost range.
    const actuals = await db.request<ActualRow[]>(
      `/cost_actuals?cost_line_id=in.${inList}&tenant_id=eq.${estimate.tenant_id}&select=cost_line_id,unit_cost,currency&limit=50000`, { token: user.token });

    const reporting = m.base_currency;
    const fx: FxQuoteApplied[] = [];
    for (const cur of new Set([...lines.map((l) => l.currency), ...actuals.map((a) => a.currency)])) {
      if (cur === reporting) continue;
      const quote = await latestRate(db, cur, reporting);
      if (!quote) return res.status(503).json({ error: `no ${cur}/${reporting} exchange rate available yet` });
      fx.push({ from: cur, to: reporting, rate: quote.rate, date: quote.date, source: quote.source });
    }

    const { row, result } = buildCostRunRecord({
      tenantId: estimate.tenant_id, estimateId: estimate.id, userId: user.id, items: items.data, lines,
      reporting, fx, actuals, iterations: parsed.data.iterations, seed: parsed.data.seed ?? newSeed(), isDemo: m.is_demo,
    });
    const [saved] = await db.request<Array<{ id: string; created_at: string }>>('/cost_estimate_runs?select=id,created_at', {
      method: 'POST', prefer: 'return=representation', body: row,
    });
    log(`cost run ${saved.id} tenant=${estimate.tenant_id} estimate=${estimate.id} items=${items.data.length} ms=${result.durationMs}`);
    res.status(201).json({ id: saved.id, created_at: saved.created_at, ...row });
  } catch (e) {
    if (e instanceof PostgrestError) {
      log(`postgrest ${e.status}: ${e.message}`);
      return res.status(e.status === 401 ? 401 : 502).json({ error: 'database request failed' });
    }
    log(`error: ${(e as Error).stack}`);
    res.status(500).json({ error: 'cost estimate failed' });
  }
});


// ---------------------------------------------------------------------------
// Invitations: admins invite people by email. Without a mail server the admin gets the link to pass on.
// ---------------------------------------------------------------------------
const InviteBody = z.object({
  tenant_id: z.string().guid(),
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(['owner', 'admin', 'analyst', 'viewer']),
});
app.post('/api/v1/invitations', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const body = InviteBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'enter a valid email address and role' });
  if (rateLimited(user.id, 'invite', 50)) return res.status(429).json({ error: 'too many invitations; try again in a few minutes' });
  const { tenant_id, email, role } = body.data;
  try {
    const m = await membership(user, tenant_id);
    if (!m || !['owner', 'admin'].includes(m.role)) return res.status(403).json({ error: 'admin role required to invite' });
    if (role === 'owner' && m.role !== 'owner') return res.status(403).json({ error: 'only owners can invite owners' });

    let outcome: 'added' | 'emailed' | 'link' = 'added';
    let link: string | undefined;
    try {
      const redirect = `${SITE_URL}/welcome`;
      if (MAIL_ENABLED) {
        await gotrue.invite(email, redirect);
        outcome = 'emailed';
      } else {
        link = await gotrue.inviteLink(email, redirect);
        outcome = 'link';
      }
    } catch (e) {
      if (!alreadyRegistered(e)) throw e; // existing account: just add the membership
    }
    // The membership is added with the inviter's own session: same checks and audit as adding by hand.
    await db.request('/rpc/add_member_by_email', {
      token: user.token, method: 'POST', body: { p_tenant: tenant_id, p_email: email, p_role: role },
    });
    log(`invitation ${outcome} for tenant ${tenant_id} by ${user.id}`);
    res.json({ outcome, ...(link ? { link } : {}) });
  } catch (e) {
    if (e instanceof GoTrueError) {
      log(`gotrue ${e.status} ${e.code}: ${e.message}`);
      return res.status(502).json({ error: 'the sign-in service could not create the invitation' });
    }
    if (e instanceof PostgrestError && e.status === 400) return res.status(409).json({ error: e.message });
    fail(res, e, 'invitation');
  }
});

// ---------------------------------------------------------------------------
// Enterprise SSO (SAML 2.0). Platform admins register a customer's identity provider after
// checking the customer owns the email domains; organisation admins can see the set-up.
// ---------------------------------------------------------------------------
app.get('/api/v1/sso/config', requireUser, (_req, res) => {
  res.json({
    enabled: SAML_ENABLED,
    entity_id: `${SITE_URL}/auth/v1/sso/saml/metadata`,
    metadata_url: `${SITE_URL}/auth/v1/sso/saml/metadata?download=true`,
    acs_url: `${SITE_URL}/auth/v1/sso/saml/acs`,
  });
});

const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const SsoBody = z.object({
  tenant_id: z.string().guid(),
  label: z.string().trim().min(1).max(80),
  domains: z.array(z.string().trim().toLowerCase().regex(DOMAIN)).min(1).max(20),
  metadata_url: z.string().url().startsWith('https://').max(2000).optional(),
  metadata_xml: z.string().min(100).max(200_000).optional(),
  default_role: z.enum(['admin', 'analyst', 'viewer']).default('viewer'),
}).refine((b) => !!b.metadata_url !== !!b.metadata_xml, { message: 'give either the metadata URL or the metadata XML' });

app.post('/api/v1/sso-connections', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (!user.platformAdmin) return res.status(403).json({ error: 'only Aegis platform admins set up SSO (after verifying the domains)' });
  if (!SAML_ENABLED) return res.status(503).json({ error: 'SSO is not enabled on this installation (SAML_ENABLED)' });
  const body = SsoBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.issues[0]?.message ?? 'invalid request' });
  const b = body.data;
  try {
    const tenants = await db.request<Array<{ id: string }>>(`/tenants?id=eq.${b.tenant_id}&select=id`);
    if (!tenants[0]) return res.status(404).json({ error: 'organisation not found' });
    const clash = await db.request<Array<{ id: string }>>(
      `/sso_connections?domains=ov.{${b.domains.join(',')}}&select=id`);
    if (clash.length) return res.status(409).json({ error: 'one of these domains already has SSO set up' });

    const provider = await gotrue.createSamlProvider({
      domains: b.domains,
      ...(b.metadata_url ? { metadata_url: b.metadata_url } : { metadata_xml: b.metadata_xml }),
    });
    try {
      const rows = await db.request<Array<Record<string, unknown>>>('/sso_connections', {
        method: 'POST', prefer: 'return=representation',
        body: { tenant_id: b.tenant_id, provider_id: provider.id, label: b.label, domains: b.domains,
                default_role: b.default_role, created_by: user.id },
      });
      log(`sso connection ${provider.id} for tenant ${b.tenant_id} by ${user.id}`);
      res.status(201).json(rows[0]);
    } catch (e) {
      await gotrue.deleteSsoProvider(provider.id).catch(() => undefined);
      throw e;
    }
  } catch (e) {
    if (e instanceof GoTrueError) {
      log(`gotrue ${e.status} ${e.code}: ${e.message}`);
      return res.status(e.status === 400 || e.status === 422 ? 400 : 502)
        .json({ error: `the identity provider could not be added: ${e.message}` });
    }
    fail(res, e, 'sso connection');
  }
});

app.delete('/api/v1/sso-connections/:id', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (!user.platformAdmin) return res.status(403).json({ error: 'only Aegis platform admins change SSO' });
  const id = String(req.params.id);
  if (!z.string().guid().safeParse(id).success) return res.status(400).json({ error: 'invalid id' });
  try {
    const rows = await db.request<Array<{ id: string; provider_id: string }>>(`/sso_connections?id=eq.${id}&select=id,provider_id`);
    if (!rows[0]) return res.status(404).json({ error: 'not found' });
    await gotrue.deleteSsoProvider(rows[0].provider_id).catch((e) => {
      if (!(e instanceof GoTrueError && e.status === 404)) throw e;
    });
    await db.request(`/sso_connections?id=eq.${id}`, { method: 'DELETE' });
    log(`sso connection ${rows[0].provider_id} removed by ${user.id}`);
    res.status(204).end();
  } catch (e) {
    if (e instanceof GoTrueError) return res.status(502).json({ error: 'the sign-in service could not remove the provider' });
    fail(res, e, 'sso connection');
  }
});

// ---------------------------------------------------------------------------
// Data protection (GDPR art. 15/20 export, art. 17 erasure). Retention and organisation deletion
// are database functions (migration 114); the daily job below applies them.
// ---------------------------------------------------------------------------
/** Tenant tables in the export, read with the owner's own session so row-level security applies. */
const EXPORT_TABLES = [
  'entities', 'assets', 'asset_aliases', 'scenarios', 'simulation_runs', 'findings', 'canonical_events',
  'risk_runs', 'loss_events', 'cost_estimates', 'cost_lines', 'cost_actuals', 'cost_estimate_runs',
  'model_parameters', 'connectors', 'sso_connections', 'currency_change_requests', 'audit_events',
] as const;
const EXPORT_PAGE = 1000;

app.get('/api/v1/tenants/:id/export', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const tenantId = String(req.params.id);
  if (!z.string().guid().safeParse(tenantId).success) return res.status(400).json({ error: 'invalid organisation id' });
  if (rateLimited(user.id, 'export', 5)) return res.status(429).json({ error: 'too many exports; try again in a few minutes' });
  let started = false;
  try {
    const m = await membership(user, tenantId);
    if (!m || m.role !== 'owner') return res.status(403).json({ error: 'only owners can export the organisation' });
    const [tenant] = await db.request<unknown[]>(`/tenants?id=eq.${tenantId}`, { token: user.token });
    const members = await db.request<unknown[]>('/rpc/tenant_roster', { token: user.token, method: 'POST', body: { p_tenant: tenantId } });
    await db.request('/audit_events', {
      method: 'POST', prefer: 'return=minimal',
      body: { tenant_id: tenantId, actor_id: user.id, action: 'data_exported', target_type: 'tenants', target_id: tenantId, details: { tables: EXPORT_TABLES.length + 2 } },
    });
    log(`export of tenant ${tenantId} by ${user.id}`);

    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="aegis-trc-export-${day}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    started = true;
    res.write(`{"format":"aegis-trc-export/1","exported_at":${JSON.stringify(new Date().toISOString())},`);
    res.write(`"tenant":${JSON.stringify(tenant ?? null)},"members":${JSON.stringify(members)}`);
    for (const table of EXPORT_TABLES) {
      res.write(`,${JSON.stringify(table)}:[`);
      let after: string | number | undefined;
      let first = true;
      for (;;) {
        const cursor = after === undefined ? '' : `&id=gt.${encodeURIComponent(String(after))}`;
        const rows = await db.request<Array<{ id: string | number }>>(
          `/${table}?tenant_id=eq.${tenantId}${cursor}&order=id.asc&limit=${EXPORT_PAGE}`, { token: user.token });
        for (const row of rows) {
          res.write((first ? '' : ',') + JSON.stringify(row));
          first = false;
        }
        if (rows.length < EXPORT_PAGE) break;
        after = rows[rows.length - 1].id;
      }
      res.write(']');
    }
    res.end('}');
  } catch (e) {
    if (started) { log(`export ${tenantId} failed midway: ${(e as Error).message}`); return res.destroy(); }
    fail(res, e, 'export');
  }
});

/** Deletes the caller's own account. Refused while they are the only owner of an organisation. */
app.post('/api/v1/me/delete', requireUser, async (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  if (req.body?.confirm !== 'DELETE') return res.status(400).json({ error: 'type DELETE to confirm' });
  if (rateLimited(user.id, 'account', 5)) return res.status(429).json({ error: 'too many attempts; try again later' });
  try {
    const sole = await db.request<Array<{ tenant_id: string; name: string }>>(
      '/rpc/sole_owned_tenants', { method: 'POST', body: { p_user: user.id } });
    if (sole.length) {
      return res.status(409).json({
        error: `you are the only owner of ${sole.map((t) => t.name).join(', ')}. Make another member an owner, or delete the organisation first.`,
        tenants: sole,
      });
    }
    const memberships = await db.request<Array<{ tenant_id: string }>>(
      `/tenant_members?user_id=eq.${user.id}&select=tenant_id`, { method: 'DELETE', prefer: 'return=representation' });
    if (memberships.length) {
      await db.request('/audit_events', {
        method: 'POST', prefer: 'return=minimal',
        body: memberships.map((r) => ({ tenant_id: r.tenant_id, actor_id: user.id, action: 'account_deleted', target_type: 'user', target_id: user.id, details: {} })),
      });
    }
    await gotrue.deleteUser(user.id);
    log(`account ${user.id} deleted (left ${memberships.length} organisations)`);
    res.status(204).end();
  } catch (e) {
    if (e instanceof GoTrueError) {
      log(`gotrue ${e.status} ${e.code}: ${e.message}`);
      return res.status(502).json({ error: 'the sign-in service could not delete the account' });
    }
    fail(res, e, 'account deletion');
  }
});

app.use('/api', (_req: Request, res: Response) => res.status(404).json({ error: 'not found' }));

// Errors never echo stack traces or file paths to the caller.
app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) log(`error: ${err.stack}`);
  const message = err.type === 'entity.too.large' ? 'request body too large'
    : err.type === 'entity.parse.failed' ? 'request body is not valid JSON'
    : status === 500 ? 'internal error' : 'invalid request';
  res.status(status).json({ error: message });
});

process.on('unhandledRejection', (e) => log(`error: unhandled rejection ${(e as Error)?.stack ?? e}`));

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => log(`aegis-trc api listening on ${port} (${ENGINE_VERSION})`));

// Exchange rates: at start, then every 6 hours.
void refreshEcbRates(db, log);
setInterval(() => void refreshEcbRates(db, log), 6 * 60 * 60 * 1000).unref();

// Public exploitation evidence: KEV and EPSS at start (then the scheduled risk run uses them), then every 12 hours.
const refreshIntel = async () => { await refreshKev(db, log); await refreshEpss(db, log); };
void refreshIntel();
setInterval(() => void refreshIntel(), 12 * 60 * 60 * 1000).unref();

// Model parameters: record the platform working defaults so runs cite a stored version.
ensureDefaultParams(db).catch((e) => log(`params: ${(e as Error).message}`));

// Scheduled re-simulation (design 3.8): every organisation with assets, every 6 hours.
async function scheduledRisk() {
  try {
    const tenants = await db.request<Array<{ id: string }>>('/tenants?select=id');
    for (const t of tenants) {
      try { await recomputeRisk(db, t.id, 'schedule', null); } catch (e) { log(`scheduled risk ${t.id}: ${(e as Error).message}`); }
    }
  } catch (e) { log(`scheduled risk: ${(e as Error).message}`); }
}
setInterval(() => void scheduledRisk(), 6 * 60 * 60 * 1000).unref();

// Data lifecycle: organisations past their deletion grace period, then retention. Daily, first run after 10 minutes.
const dataLifecycle = async () => {
  try {
    const r = await db.request<Record<string, number>>('/rpc/run_data_lifecycle', { method: 'POST', body: {} });
    log(`data lifecycle: ${JSON.stringify(r)}`);
  } catch (e) { log(`data lifecycle: ${(e as Error).message}`); }
};
setTimeout(() => void dataLifecycle(), 10 * 60 * 1000).unref();
setInterval(() => void dataLifecycle(), 24 * 60 * 60 * 1000).unref();

// Connector syncs: every 15 minutes for each enabled connector.
if (/^[0-9a-f]{64}$/i.test(CONNECTOR_KEY)) {
  setInterval(() => void syncDue(db, CONNECTOR_KEY, 15, log).catch((e) => log(`connectors: ${(e as Error).message}`)), 5 * 60 * 1000).unref();
} else {
  log('connectors disabled: CONNECTOR_KEY not set');
}
