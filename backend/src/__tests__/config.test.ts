import { describe, expect, it } from "vitest";
import { loadConfig } from "../config.js";
import { createPool } from "../db.js";
import { getTestDatabaseUrl } from "./helpers/testDb.js";

const SENTRY_DB =
  "postgresql://configuser:sentinel-db-password@db.example.invalid:5432/event_test";

function validEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    DATABASE_URL: SENTRY_DB,
    PORT: "3000",
    NODE_ENV: "test",
    CORS_ORIGINS: "http://localhost:5173, https://app.example.com",
    ...overrides,
  };
}

describe("loadConfig", () => {
  it("parses valid core configuration", () => {
    const config = loadConfig(validEnv());
    expect(config.databaseUrl).toBe(SENTRY_DB);
    expect(config.port).toBe(3000);
    expect(config.nodeEnv).toBe("test");
    expect(config.corsOrigins).toEqual([
      "http://localhost:5173",
      "https://app.example.com",
    ]);
  });

  it.each(["DATABASE_URL", "PORT", "NODE_ENV", "CORS_ORIGINS"])(
    "fails fast when %s is missing",
    (name) => {
      expect(() => loadConfig(validEnv({ [name]: undefined }))).toThrow(name);
      expect(() => loadConfig(validEnv({ [name]: "" }))).toThrow(name);
    },
  );

  it.each(["abc", "0", "-1", "65536", "3000.5"])(
    "fails fast on invalid PORT %s",
    (port) => {
      expect(() => loadConfig(validEnv({ PORT: port }))).toThrow("PORT");
    },
  );

  it("fails fast on an unsupported NODE_ENV", () => {
    expect(() => loadConfig(validEnv({ NODE_ENV: "staging" }))).toThrow("NODE_ENV");
  });

  it.each([
    "mysql://user:pass@host/db",
    "postgresql://",
    "postgresql://host-without-db",
    "not-a-url",
  ])("fails fast on invalid DATABASE_URL %s", (databaseUrl) => {
    expect(() => loadConfig(validEnv({ DATABASE_URL: databaseUrl }))).toThrow(
      "DATABASE_URL",
    );
  });

  it.each([
    "*",
    "http://localhost:5173/path",
    "localhost:5173",
    "http://localhost:5173,",
    "http://localhost:5173,,https://app.example.com",
  ])("fails fast on invalid CORS_ORIGINS %s", (corsOrigins) => {
    expect(() => loadConfig(validEnv({ CORS_ORIGINS: corsOrigins }))).toThrow(
      "CORS_ORIGINS",
    );
  });

  it("does not leak secret values in validation errors", () => {
    let message = "";
    try {
      loadConfig(validEnv({ PORT: "nope" }));
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("PORT");
    expect(message).not.toContain("sentinel-db-password");
    expect(message).not.toContain(SENTRY_DB);
  });
});

describe("createPool", () => {
  it("sizes the runtime pool at a maximum of 5 connections", async () => {
    const pool = createPool(getTestDatabaseUrl());
    try {
      expect(pool.options.max).toBe(5);
    } finally {
      await pool.end();
    }
  });
});
