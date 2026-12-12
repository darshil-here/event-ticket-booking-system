import { Writable } from "node:stream";
import pino from "pino";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import type { Clock } from "../clock.js";
import { loadConfig } from "../config.js";
import { createPool } from "../db.js";
import { createTestApp } from "./helpers/testApp.js";
import { applyMigrations, getTestDatabaseUrl } from "./helpers/testDb.js";

describe("GET /health", () => {
  let app: ReturnType<typeof createTestApp>["app"];
  let pool: ReturnType<typeof createTestApp>["pool"];

  beforeAll(async () => {
    const fixedClock: Clock = {
      now: () => new Date("2026-12-12T00:00:00.000Z"),
    };
    ({ app, pool } = createTestApp({ clock: fixedClock }));
    // Migrations must apply cleanly to an empty database (first slice).
    await applyMigrations(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("reports ok when SELECT 1 succeeds, using the injected clock", async () => {
    const res = await request(app).get("/health").expect(200);

    expect(res.body).toEqual({
      status: "ok",
      database: "ok",
      timestamp: "2026-12-12T00:00:00.000Z",
    });
  });

  it("reports degraded without leaking configuration when the database is unreachable", async () => {
    const databaseUrl = getTestDatabaseUrl();
    const logChunks: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        logChunks.push(chunk.toString());
        callback();
      },
    });
    const logger = pino({ level: "info" }, stream);
    const unreachablePool = createPool(
      "postgresql://user:unreachable-password@127.0.0.1:1/event_test",
      { connectionTimeoutMillis: 500 },
    );
    const degradedApp = createApp({
      config: loadConfig({
        NODE_ENV: "test",
        PORT: "3000",
        DATABASE_URL: databaseUrl,
        CORS_ORIGINS: "http://localhost:5173",
        JWT_SECRET: "health-test-jwt-secret-with-plenty-of-length-0123456789",
      }),
      pool: unreachablePool,
      logger,
    });

    try {
      const res = await request(degradedApp)
        .get("/health")
        .set("Authorization", "Bearer sentinel-token-value")
        .expect(503);

      expect(res.body.status).toBe("degraded");
      expect(res.body.database).toBe("error");
      expect(res.body.timestamp).toEqual(expect.any(String));
      // No configuration leakage in the response.
      expect(JSON.stringify(res.body)).not.toContain(databaseUrl);
      expect(JSON.stringify(res.body)).not.toContain("unreachable-password");
      expect(JSON.stringify(res.body)).not.toContain("127.0.0.1");

      // Errors are logged as structured JSON, without tokens or config.
      const logs = logChunks.join("");
      expect(logs).not.toContain("sentinel-token-value");
      expect(logs).not.toContain(databaseUrl);
      expect(logs).not.toContain("unreachable-password");
      for (const line of logs.trim().split("\n")) {
        if (line) expect(() => JSON.parse(line)).not.toThrow();
      }
    } finally {
      await unreachablePool.end();
    }
  });
});
