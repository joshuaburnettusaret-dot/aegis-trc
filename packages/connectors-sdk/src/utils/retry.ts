import { backOff } from 'exponential-backoff';
import CircuitBreaker from 'opossum';

export interface RetryOptions {
  maxAttempts?: number;
  initialDelay?: number;
  maxDelay?: number;
  jitter?: boolean;
  backoffMultiplier?: number;
}

export class RetryHandler {
  private options: Required<RetryOptions>;

  constructor(options: RetryOptions = {}) {
    this.options = {
      maxAttempts: options.maxAttempts ?? 3,
      initialDelay: options.initialDelay ?? 1000,
      maxDelay: options.maxDelay ?? 30000,
      jitter: options.jitter ?? true,
      backoffMultiplier: options.backoffMultiplier ?? 2,
    };
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    return backOff(fn, {
      numOfAttempts: this.options.maxAttempts,
      startingDelay: this.options.initialDelay,
      maxDelay: this.options.maxDelay,
      jitter: this.options.jitter ? 'full' : 'none',
      delayFirstAttempt: false,
      retry: (error: any) => {
        // Retry on network errors, 5xx errors, and rate limits
        return (
          error.code === 'ECONNRESET' ||
          error.code === 'ETIMEDOUT' ||
          (error.response && error.response.status >= 500) ||
          (error.response && error.response.status === 429)
        );
      },
    });
  }
}

export interface CircuitBreakerOptions {
  timeout?: number;
  errorThresholdPercentage?: number;
  resetTimeout?: number;
  rollingCountTimeout?: number;
  rollingCountBuckets?: number;
}

export class ConnectorCircuitBreaker {
  private breaker: CircuitBreaker;

  constructor(options: CircuitBreakerOptions = {}) {
    const breakerOptions = {
      timeout: options.timeout ?? 30000,
      errorThresholdPercentage: options.errorThresholdPercentage ?? 50,
      resetTimeout: options.resetTimeout ?? 30000,
      rollingCountTimeout: options.rollingCountTimeout ?? 10000,
      rollingCountBuckets: options.rollingCountBuckets ?? 10,
    };

    this.breaker = new CircuitBreaker(this.executeFunction.bind(this), breakerOptions);
    
    this.breaker.fallback(() => {
      throw new Error('Circuit breaker is open - service unavailable');
    });
  }

  private async executeFunction<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    return this.breaker.fire(fn);
  }

  get stats() {
    return this.breaker.stats;
  }

  get isOpen() {
    return this.breaker.opened;
  }
}

export class RateLimiter {
  private tokens: number;
  private lastRefill: number;
  private readonly capacity: number;
  private readonly refillRate: number; // tokens per second

  constructor(capacity: number, refillRate: number) {
    this.capacity = capacity;
    this.refillRate = refillRate;
    this.tokens = capacity;
    this.lastRefill = Date.now();
  }

  async acquire(tokens: number = 1): Promise<void> {
    this.refill();
    
    if (this.tokens >= tokens) {
      this.tokens -= tokens;
      return;
    }

    // Calculate wait time
    const tokensNeeded = tokens - this.tokens;
    const waitTime = (tokensNeeded / this.refillRate) * 1000;
    
    await new Promise(resolve => setTimeout(resolve, waitTime));
    
    this.refill();
    this.tokens -= tokens;
  }

  private refill(): void {
    const now = Date.now();
    const timePassed = (now - this.lastRefill) / 1000;
    const tokensToAdd = Math.floor(timePassed * this.refillRate);
    
    if (tokensToAdd > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + tokensToAdd);
      this.lastRefill = now;
    }
  }
}