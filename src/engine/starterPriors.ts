/**
 * Starter inputs for a new scenario bucket.
 *
 * These are deliberately weak, uncalibrated placeholders so an analyst has something to edit. They are NOT
 * sector benchmarks: the UI labels them as starter values, and they carry low strength so that real evidence
 * (analyst calibration now, Bayesian updates in Phase 5) dominates quickly.
 */
import type { BucketInput } from './fair';

const TEF_BY_ASSET_CLASS: Record<string, number> = {
  EXT_WEB: 12, EXT_NET: 6, IDENTITY_INFRA: 4, DATA_STORE: 2,
  OT_ICS: 0.5, CLOUD_WORKLOAD: 4, INT_SERVER: 2, INT_ENDPOINT: 10,
};

const VULN_BY_CONTROL: Record<string, number> = {
  EDR_COVERED: 0.05, SEGMENTED: 0.04, PATCH_MANAGED: 0.08,
  COMPENSATING_CONTROL: 0.12, UNMANAGED: 0.25, LEGACY_UNSUPPORTED: 0.35,
};

export function starterBucketInput(bucket: string, bucketAssetValue: number): BucketInput {
  const [assetClass, control] = bucket.split(':');
  const value = Math.max(bucketAssetValue, 100000);
  const low = Math.max(Math.round(value * 0.01), 5000);
  const high = Math.max(Math.round(value * 0.25), low * 10);
  return {
    bucket,
    tefMean: TEF_BY_ASSET_CLASS[assetClass] ?? 2,
    tefStrength: 1,
    vulnMean: VULN_BY_CONTROL[control] ?? 0.2,
    vulnStrength: 10,
    primaryLoss: { low, high },
    secondaryProbability: assetClass === 'DATA_STORE' ? 0.3 : 0.1,
    secondaryLoss: { low: Math.round(low / 2), high: Math.round(high / 2) },
  };
}
