import type { Clock } from "../clock.js";

export interface AuthRateLimits {
  loginMaxAttempts: number;
  loginWindowMs: number;
  registerMaxAttempts: number;
  registerWindowMs: number;
}

/** Production per-IP limits; the app factory accepts smaller values for tests. */
export const DEFAULT_AUTH_RATE_LIMITS: AuthRateLimits = {
  loginMaxAttempts: 10,
  loginWindowMs: 15 * 60_000,
  registerMaxAttempts: 25,
  registerWindowMs: 60 * 60_000,
};

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  windowStartMs: number;
}

/**
 * In-memory per-IP auth rate limiter for the single-instance deployment;
 * state resets on restart. Login counts failed attempts only (the router
 * records a failure after a bad credential check); registration counts
 * every attempt. Windows are fixed per key.
 */
export class AuthRateLimiter {
  readonly #limits: AuthRateLimits;
  readonly #clock: Clock;
  readonly #loginAttempts = new Map<string, Bucket>();
  readonly #registerAttempts = new Map<string, Bucket>();

  constructor(limits: AuthRateLimits, clock: Clock) {
    this.#limits = limits;
    this.#clock = clock;
  }

  checkLogin(ip: string): RateLimitDecision {
    return this.#check(
      this.#loginAttempts,
      ip,
      this.#limits.loginMaxAttempts,
      this.#limits.loginWindowMs,
    );
  }

  recordLoginFailure(ip: string): void {
    this.#record(
      this.#loginAttempts,
      ip,
      this.#limits.loginWindowMs,
    );
  }

  /** Registration gate: allowed attempts are counted immediately. */
  checkAndRecordRegister(ip: string): RateLimitDecision {
    const decision = this.#check(
      this.#registerAttempts,
      ip,
      this.#limits.registerMaxAttempts,
      this.#limits.registerWindowMs,
    );
    if (decision.allowed) {
      this.#record(this.#registerAttempts, ip, this.#limits.registerWindowMs);
    }
    return decision;
  }

  #check(
    buckets: Map<string, Bucket>,
    key: string,
    maxAttempts: number,
    windowMs: number,
  ): RateLimitDecision {
    const now = this.#clock.now().getTime();
    const bucket = buckets.get(key);
    if (!bucket || now - bucket.windowStartMs >= windowMs) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (bucket.count < maxAttempts) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((bucket.windowStartMs + windowMs - now) / 1000),
    );
    return { allowed: false, retryAfterSeconds };
  }

  #record(
    buckets: Map<string, Bucket>,
    key: string,
    windowMs: number,
  ): void {
    const now = this.#clock.now().getTime();
    const bucket = buckets.get(key);
    if (!bucket || now - bucket.windowStartMs >= windowMs) {
      buckets.set(key, { count: 1, windowStartMs: now });
      return;
    }
    bucket.count += 1;
  }
}
