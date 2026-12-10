/**
 * Seeded random number generation for the FAIR engine.
 * A fixed seed reproduces a run exactly, which the audit trail relies on.
 */

/** xoshiro128** PRNG seeded through splitmix32. Returns floats in [0, 1). */
export class Rng {
  private s: Uint32Array;

  constructor(seed: number) {
    let x = seed >>> 0;
    const next = () => {
      x = (x + 0x9e3779b9) >>> 0;
      let z = x;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.s = new Uint32Array([next(), next(), next(), next()]);
  }

  private nextU32(): number {
    const s = this.s;
    const result = Math.imul(rotl(Math.imul(s[1], 5) >>> 0, 7), 9) >>> 0;
    const t = (s[1] << 9) >>> 0;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = rotl(s[3], 11);
    return result;
  }

  /** Uniform in [0, 1) with 53 bits of precision. */
  uniform(): number {
    const hi = this.nextU32() >>> 5; // 27 bits
    const lo = this.nextU32() >>> 6; // 26 bits
    return (hi * 67108864 + lo) / 9007199254740992;
  }

  /** Uniform in (0, 1), never exactly 0 (safe for logs). */
  open(): number {
    let u = 0;
    while (u === 0) u = this.uniform();
    return u;
  }

  private spare: number | null = null;

  /** Standard normal via the polar Box-Muller method. */
  normal(): number {
    if (this.spare !== null) {
      const v = this.spare;
      this.spare = null;
      return v;
    }
    let u: number, v: number, s: number;
    do {
      u = this.uniform() * 2 - 1;
      v = this.uniform() * 2 - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    const m = Math.sqrt((-2 * Math.log(s)) / s);
    this.spare = v * m;
    return u * m;
  }

  /** Gamma(shape, rate) via Marsaglia-Tsang; shape < 1 handled by boosting. */
  gamma(shape: number, rate: number): number {
    if (!(shape > 0) || !(rate > 0)) throw new RangeError('gamma: shape and rate must be > 0');
    if (shape < 1) {
      const g = this.gamma(shape + 1, 1);
      return (g * Math.pow(this.open(), 1 / shape)) / rate;
    }
    const d = shape - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x: number, v: number;
      do {
        x = this.normal();
        v = 1 + c * x;
      } while (v <= 0);
      v = v * v * v;
      const u = this.open();
      if (u < 1 - 0.0331 * x * x * x * x) return (d * v) / rate;
      if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return (d * v) / rate;
    }
  }

  /** Beta(a, b) from two gammas. */
  beta(a: number, b: number): number {
    const x = this.gamma(a, 1);
    const y = this.gamma(b, 1);
    return x / (x + y);
  }

  /** Poisson(lambda): Knuth for small lambda, PTRS (Hörmann 1993) otherwise. */
  poisson(lambda: number): number {
    if (!(lambda >= 0)) throw new RangeError('poisson: lambda must be >= 0');
    if (lambda === 0) return 0;
    if (lambda < 30) {
      const L = Math.exp(-lambda);
      let k = 0;
      let p = 1;
      do {
        k++;
        p *= this.uniform();
      } while (p > L);
      return k - 1;
    }
    const slam = Math.sqrt(lambda);
    const loglam = Math.log(lambda);
    const b = 0.931 + 2.53 * slam;
    const a = -0.059 + 0.02483 * b;
    const invalpha = 1.1239 + 1.1328 / (b - 3.4);
    const vr = 0.9277 - 3.6224 / (b - 2);
    for (;;) {
      const U = this.uniform() - 0.5;
      const V = this.open();
      const us = 0.5 - Math.abs(U);
      const k = Math.floor(((2 * a) / us + b) * U + lambda + 0.43);
      if (us >= 0.07 && V <= vr) return k;
      if (k < 0 || (us < 0.013 && V > us)) continue;
      if (Math.log(V) + Math.log(invalpha) - Math.log(a / (us * us) + b) <= -lambda + k * loglam - logFactorial(k)) return k;
    }
  }

  /** Binomial(n, p) by direct trials for small n, normal-corrected inversion otherwise. */
  binomial(n: number, p: number): number {
    if (n <= 0 || p <= 0) return 0;
    if (p >= 1) return n;
    if (n < 64) {
      let k = 0;
      for (let i = 0; i < n; i++) if (this.uniform() < p) k++;
      return k;
    }
    const mean = n * p;
    const v = mean * (1 - p);
    if (v > 50) {
      // Normal approximation with continuity correction; error is negligible at this variance.
      const k = Math.round(mean + Math.sqrt(v) * this.normal());
      return Math.min(n, Math.max(0, k));
    }
    // Waiting-time method on geometric gaps: exact, cost proportional to n*p.
    const lq = Math.log(1 - p);
    let x = 0;
    let sum = 0;
    for (;;) {
      sum += Math.floor(Math.log(this.open()) / lq) + 1;
      if (sum > n) return x;
      x++;
    }
  }

  /** Lognormal with log-mean mu and log-sd sigma. */
  lognormal(mu: number, sigma: number): number {
    return Math.exp(mu + sigma * this.normal());
  }
}

function rotl(x: number, k: number) {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

const LF_CACHE: number[] = [0, 0];
export function logFactorial(k: number): number {
  if (k < LF_CACHE.length) return LF_CACHE[k];
  if (k < 256) {
    for (let i = LF_CACHE.length; i <= k; i++) LF_CACHE[i] = LF_CACHE[i - 1] + Math.log(i);
    return LF_CACHE[k];
  }
  // Stirling series
  const x = k + 1;
  return (x - 0.5) * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI) + 1 / (12 * x) - 1 / (360 * x * x * x);
}

/** Random 32-bit seed for a new run (the seed is stored with the run). */
export function newSeed(): number {
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    return crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Math.floor(Math.random() * 2 ** 32) >>> 0;
}
