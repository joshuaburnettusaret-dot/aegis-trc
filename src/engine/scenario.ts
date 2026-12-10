/**
 * What a scenario stores (scenarios.fair_inputs) and how it becomes an engine input.
 * Loss ranges are kept in the currency they were entered in; a run converts them to the
 * tenant's reporting currency with a recorded FX rate.
 */
import { z } from 'zod';
import { BucketInputSchema, ScenarioInput, simulate, SimulationResult, ENGINE_VERSION } from './fair';

export const CurrencySchema = z.enum(['USD', 'EUR']);
export type Currency = z.infer<typeof CurrencySchema>;

export const FairInputsSchema = z.object({
  currency: CurrencySchema,
  years: z.number().positive().max(10).default(1),
  buckets: z.array(BucketInputSchema).min(1).max(48),
});
export type FairInputs = z.infer<typeof FairInputsSchema>;

export const RunRequestSchema = z.object({
  scenario_id: z.string().guid(),
  iterations: z.number().int().min(1000).max(100000).default(10000),
  seed: z.number().int().min(0).max(0xffffffff).optional(),
});

export interface FxApplied { from: Currency; to: Currency; rate: number; date: string; source: string }

/** Converts stored inputs into engine input in the reporting currency. */
export function toEngineInput(inputs: FairInputs, fx: FxApplied, iterations: number, seed: number): ScenarioInput {
  const k = fx.rate;
  return {
    iterations,
    seed,
    years: inputs.years,
    buckets: inputs.buckets.map((b) => ({
      ...b,
      primaryLoss: { low: b.primaryLoss.low * k, high: b.primaryLoss.high * k },
      secondaryLoss: b.secondaryLoss ? { low: b.secondaryLoss.low * k, high: b.secondaryLoss.high * k } : undefined,
    })),
  };
}

/** Everything a simulation_runs row stores, so that a run can be reproduced and audited. */
export function buildRunRecord(args: {
  tenantId: string; scenarioId: string; userId: string; inputs: FairInputs; fx: FxApplied;
  iterations: number; seed: number; isDemo?: boolean;
}) {
  const engineInput = toEngineInput(args.inputs, args.fx, args.iterations, args.seed);
  const result: SimulationResult = simulate(engineInput);
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    result,
    row: {
      tenant_id: args.tenantId,
      scenario_id: args.scenarioId,
      engine_version: ENGINE_VERSION,
      iterations: result.iterations,
      seed: result.seed,
      inputs_snapshot: { stored: args.inputs, engine: engineInput, fx: args.fx },
      currency: args.fx.to,
      reporting_currency_at_run: args.fx.to,
      fx_rate: args.fx.rate,
      fx_source: `${args.fx.source} (${args.fx.date})`,
      p10: round(result.p10),
      p50: round(result.p50),
      p90: round(result.p90),
      mean: round(result.mean),
      tier_source: 'analyst_prior',
      is_demo: args.isDemo ?? false,
      created_by: args.userId,
      results: {
        p95: result.p95, p99: result.p99, probNoLoss: result.probNoLoss, years: result.years,
        exceedance: result.exceedance, histogram: result.histogram, buckets: result.buckets, durationMs: result.durationMs,
      },
    },
  };
}
