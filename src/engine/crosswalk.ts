/**
 * Severity crosswalk v1 (design package section 3.6; Governance Log items 1-3).
 * Outcome-based canonical tiers, mapped independently from each vendor's native scale.
 * This table is a governance artifact: a change needs a new version, and stored events keep the version they were mapped under (GRL 25).
 */
export const CROSSWALK_VERSION = 'xwalk-1.0';
export type CanonicalTier = 'Critical' | 'High' | 'Medium' | 'Low';

const NATIVE: Array<[RegExp, CanonicalTier]> = [
  [/^(critical|crit|sev(erity)?[ _-]?1|p1|urgent|very high|5)$/i, 'Critical'],
  [/^(high|sev(erity)?[ _-]?2|p2|important|4)$/i, 'High'],
  [/^(medium|med|moderate|sev(erity)?[ _-]?3|p3|3)$/i, 'Medium'],
  [/^(low|informational|info|none|sev(erity)?[ _-]?[45]|p[45]|[012])$/i, 'Low'],
];

export interface SeverityInput { cvss?: number | null; native_severity?: string | null; exploit_available?: boolean | null }

/** Canonical tier, and whether it came from a recognised value (else 'Medium' with low confidence). */
export function toCanonicalTier(f: SeverityInput): { tier: CanonicalTier; recognised: boolean } {
  if (typeof f.cvss === 'number' && Number.isFinite(f.cvss)) {
    const c = f.cvss;
    // CVSS 9.0-10.0 with exploit available = Critical; without a known exploit it is a credible path (High).
    if (c >= 9) return { tier: f.exploit_available ? 'Critical' : 'High', recognised: true };
    if (c >= 7) return { tier: 'High', recognised: true };
    if (c >= 4) return { tier: 'Medium', recognised: true };
    return { tier: 'Low', recognised: true };
  }
  const n = (f.native_severity ?? '').trim();
  for (const [re, tier] of NATIVE) if (re.test(n)) return { tier, recognised: true };
  return { tier: 'Medium', recognised: false };
}

/** GRL 1: a control "failed" when the tier is Critical or High and an exploit is confirmed; otherwise it "held". */
export function controlOutcome(tier: CanonicalTier, exploitAvailable: boolean): 'failed' | 'held' {
  return (tier === 'Critical' || tier === 'High') && exploitAvailable ? 'failed' : 'held';
}

/** GRL 2: only Critical/High detections count toward TEF; Medium/Low go to the monitoring stream. */
export function countsTowardTef(tier: CanonicalTier) {
  return tier === 'Critical' || tier === 'High';
}
