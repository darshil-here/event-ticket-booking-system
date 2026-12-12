import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

export interface CreatePoolOptions {
  connectionTimeoutMillis?: number;
}

/**
 * Runtime pool for the single-instance deployment: at most 5 connections
 * against the Neon pooled endpoint. Migrations use a direct connection
 * via drizzle-kit instead (see drizzle.config.ts).
 */
export function createPool(
  databaseUrl: string,
  options: CreatePoolOptions = {},
): Pool {
  return new Pool({
    connectionString: databaseUrl,
    max: 5,
    connectionTimeoutMillis: options.connectionTimeoutMillis,
  });
}

export function createDb(pool: Pool): NodePgDatabase {
  return drizzle(pool);
}
