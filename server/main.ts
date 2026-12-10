/**
 * AEGIS-TRC API service.
 * Runs the FAIR engine server-side and is the only writer of simulation_runs.
 * Authorisation: the caller's JWT is verified here, and reads go through PostgREST with that JWT so RLS applies.
 */
import express, { NextFunction, Request, Response } from 'express';
import { verifyUserToken, VerifiedUser } from './auth';
import { Postgrest, PostgrestError } from './postgrest';
import { latestRate, refreshEcbRates } from './fx';
import { FairInputsSchema, RunRequestSchema, buildRunRecord, Currency } from '../src/engine/scenario';
import { newSeed } from '../src/engine/random';
import { ENGINE_VERSION } from '../src/engine/fair';

const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
};
const JWT_SECRET = env('JWT_SECRET');
const db = new Postgrest(process.env.POSTGREST_URL ?? 'http://rest:3000', env('SERVICE_ROLE_KEY'));
const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

type AuthedRequest = Request & { user?: VerifiedUser };

const requireUser = (req: AuthedRequest, res: Response, next: NextFunction) => {
  const user = verifyUserToken(req.header('authorization'), JWT_SECRET);
  if (!user) return res.status(401).json({ error: 'sign in required' });
  req.user = user;
  next();
};

// Simple per-user limit: 20 runs per 10 minutes.
const recent = new Map<string, number[]>();
const rateLimited = (userId: string) => {
  const now = Date.now();
  const list = (recent.get(userId) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  if (list.length >= 20) return true;
  list.push(now);
  recent.set(userId, list);
  return false;
};

app.get('/api/health', (_req, res) => res.json({ ok: true, engine: ENGINE_VERSION }));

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

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => log(`aegis-trc api listening on ${port} (${ENGINE_VERSION})`));

// Exchange rates: at start, then every 6 hours.
void refreshEcbRates(db, log);
setInterval(() => void refreshEcbRates(db, log), 6 * 60 * 60 * 1000).unref();
