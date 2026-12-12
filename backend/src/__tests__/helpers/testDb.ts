import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";

/**
 * Load backend/.env when present (local Neon branches) without overriding
 * variables already set by the environment (CI provides TEST_DATABASE_URL).
 */
export function loadLocalEnv(): void {
  if (process.env.TEST_DATABASE_URL) return;
  const envPath = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

export function getTestDatabaseUrl(): string {
  loadLocalEnv();
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Point it at the Neon test branch locally (backend/.env) or at the Postgres service container in CI.",
    );
  }
  return url;
}

export async function applyMigrations(pool: Pool): Promise<void> {
  const db = drizzle(pool);
  const migrationsFolder = fileURLToPath(new URL("../../../drizzle", import.meta.url));
  await migrate(db, { migrationsFolder });
}
