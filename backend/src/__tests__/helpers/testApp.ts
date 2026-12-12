import { createApp } from "../../app.js";
import type { Clock } from "../../clock.js";
import { loadConfig } from "../../config.js";
import { createPool } from "../../db.js";
import { getTestDatabaseUrl } from "./testDb.js";

export const TEST_JWT_SECRET = "test-jwt-secret-with-plenty-of-length-0123456789";

export function createTestApp({ clock }: { clock?: Clock } = {}) {
  const databaseUrl = getTestDatabaseUrl();
  const pool = createPool(databaseUrl);
  const config = loadConfig({
    NODE_ENV: "test",
    PORT: "3000",
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: "http://localhost:5173",
    JWT_SECRET: TEST_JWT_SECRET,
  });
  const app = createApp({ config, pool, clock });
  return { app, pool };
}
