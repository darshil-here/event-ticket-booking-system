import { createApp } from "../../app.js";
import type { Clock } from "../../clock.js";
import { loadConfig } from "../../config.js";
import { createPool } from "../../db.js";
import { getTestDatabaseUrl } from "./testDb.js";

export const TEST_JWT_SECRET = "test-jwt-secret-with-plenty-of-length-0123456789";

export interface TestRateLimits {
  loginMaxAttempts: number;
  loginWindowMs: number;
  registerMaxAttempts: number;
  registerWindowMs: number;
}

export interface CreateTestAppOptions {
  clock?: Clock;
  /** bcrypt cost for tests; defaults to a fast 4. Ignored when productionHashCost is set. */
  hashCost?: number;
  /** Omit the hash-cost override so the app uses the production cost (12). */
  productionHashCost?: boolean;
  /** Auth rate limits; defaults high so unrelated suites never trip the limiter. */
  rateLimits?: TestRateLimits;
}

const HIGH_RATE_LIMITS: TestRateLimits = {
  loginMaxAttempts: 10_000,
  loginWindowMs: 15 * 60_000,
  registerMaxAttempts: 10_000,
  registerWindowMs: 60 * 60_000,
};

export function createTestApp({
  clock,
  hashCost,
  productionHashCost = false,
  rateLimits = HIGH_RATE_LIMITS,
}: CreateTestAppOptions = {}) {
  const databaseUrl = getTestDatabaseUrl();
  const pool = createPool(databaseUrl);
  const config = loadConfig({
    NODE_ENV: "test",
    PORT: "3000",
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: "http://localhost:5173",
    JWT_SECRET: TEST_JWT_SECRET,
  });
  const app = createApp({
    config,
    pool,
    clock,
    hashCost: productionHashCost ? undefined : (hashCost ?? 4),
    rateLimits,
  });
  return { app, pool };
}
