import request from "supertest";
import { describe, expect, it } from "vitest";
import { DEFAULT_AUTH_RATE_LIMITS } from "../auth/rateLimit.js";
import { createTestApp, type TestRateLimits } from "./helpers/testApp.js";
import { applyMigrations, truncateUsers } from "./helpers/testDb.js";

const WINDOW_MS = 60_000;

function tinyLimits(overrides: Partial<TestRateLimits> = {}): TestRateLimits {
  return {
    loginMaxAttempts: 3,
    loginWindowMs: WINDOW_MS,
    registerMaxAttempts: 2,
    registerWindowMs: WINDOW_MS,
    ...overrides,
  };
}

describe("auth rate limiting defaults", () => {
  it("matches the specified production limits", () => {
    expect(DEFAULT_AUTH_RATE_LIMITS).toEqual({
      loginMaxAttempts: 10,
      loginWindowMs: 15 * 60_000,
      registerMaxAttempts: 25,
      registerWindowMs: 60 * 60_000,
    });
  });
});

describe("login rate limiting (10 failed attempts per 15 minutes in production)", () => {
  it("returns 429 with Retry-After after the failed-attempt limit, ignoring successes", async () => {
    const { app, pool } = createTestApp({ rateLimits: tinyLimits() });
    try {
      await applyMigrations(pool);
      await truncateUsers(pool);
      await request(app)
        .post("/api/auth/register")
        .send({ email: "ada@example.com", password: "password-123" })
        .expect(201);

      const fail = () =>
        request(app)
          .post("/api/auth/login")
          .send({ email: "ada@example.com", password: "wrong-password" });

      expect((await fail()).status).toBe(401);
      expect((await fail()).status).toBe(401);

      // A successful login does not count toward the failed-attempt limit.
      await request(app)
        .post("/api/auth/login")
        .send({ email: "ada@example.com", password: "password-123" })
        .expect(200);

      expect((await fail()).status).toBe(401);

      // Limit (3 failures) reached: even correct credentials are refused.
      const blocked = await request(app)
        .post("/api/auth/login")
        .send({ email: "ada@example.com", password: "password-123" });

      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe("too_many_attempts");
      const retryAfter = Number(blocked.headers["retry-after"]);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(WINDOW_MS / 1000);
    } finally {
      await pool.end();
    }
  });

  it("limits per IP: a different client IP is unaffected", async () => {
    const { app, pool } = createTestApp({ rateLimits: tinyLimits() });
    try {
      await applyMigrations(pool);
      await truncateUsers(pool);
      await request(app)
        .post("/api/auth/register")
        .send({ email: "ada@example.com", password: "password-123" })
        .expect(201);

      for (let i = 0; i < 3; i++) {
        await request(app)
          .post("/api/auth/login")
          .send({ email: "ada@example.com", password: "wrong-password" })
          .expect(401);
      }
      await request(app)
        .post("/api/auth/login")
        .send({ email: "ada@example.com", password: "password-123" })
        .expect(429);

      await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", "203.0.113.7")
        .send({ email: "ada@example.com", password: "password-123" })
        .expect(200);
    } finally {
      await pool.end();
    }
  });
});

describe("registration rate limiting (25 per hour in production)", () => {
  it("returns 429 with Retry-After once the attempt limit is reached", async () => {
    const { app, pool } = createTestApp({ rateLimits: tinyLimits() });
    try {
      await applyMigrations(pool);
      await truncateUsers(pool);

      await request(app)
        .post("/api/auth/register")
        .send({ email: "one@example.com", password: "password-123" })
        .expect(201);
      await request(app)
        .post("/api/auth/register")
        .send({ email: "two@example.com", password: "password-123" })
        .expect(201);

      const blocked = await request(app)
        .post("/api/auth/register")
        .send({ email: "three@example.com", password: "password-123" });

      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe("too_many_attempts");
      const retryAfter = Number(blocked.headers["retry-after"]);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(WINDOW_MS / 1000);

      const stored = await pool.query("SELECT COUNT(*)::int AS c FROM users");
      expect(stored.rows[0].c).toBe(2);
    } finally {
      await pool.end();
    }
  });
});
