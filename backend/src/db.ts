import { Pool } from "pg";

export interface CreatePoolOptions {
  connectionTimeoutMillis?: number;
}

/**
 * Runtime pool for the single-instance deployment: at most 5 connections
 * against the Neon pooled endpoint. Connection and query timeouts are
 * bounded so an unreachable database fails promptly (e.g. /health can
 * report degraded) instead of hanging until OS TCP timeouts.
 * Migrations use a direct connection via drizzle-kit instead (see
 * drizzle.config.ts).
 */
export function createPool(
  databaseUrl: string,
  options: CreatePoolOptions = {},
): Pool {
  return new Pool({
    connectionString: databaseUrl,
    max: 5,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
    query_timeout: 10_000,
  });
}
