import express from "express";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createRequireAuth,
  requireAdmin,
  type AuthenticatedRequest,
} from "../auth/middleware.js";
import * as schema from "../db/schema.js";
import { users } from "../db/schema.js";
import { errorHandler } from "../errors.js";
import { createLogger } from "../logger.js";
import { createTestApp, TEST_JWT_SECRET } from "./helpers/testApp.js";
import { applyMigrations, truncateUsers } from "./helpers/testDb.js";

type TestApp = ReturnType<typeof createTestApp>["app"];
type TestPool = ReturnType<typeof createTestApp>["pool"];

function register(app: TestApp, email: string, password: string) {
  return request(app).post("/api/auth/register").send({ email, password });
}

function signToken(payload: Record<string, unknown>, options?: jwt.SignOptions) {
  return jwt.sign(payload, TEST_JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: 3600,
    ...options,
  });
}

describe("POST /api/auth/register", () => {
  let app: TestApp;
  let pool: TestPool;

  beforeAll(async () => {
    ({ app, pool } = createTestApp());
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await truncateUsers(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("creates a regular user, auto-logs in, and returns a token plus user", async () => {
    const res = await register(app, "  Ada@Example.COM ", "correct horse battery");

    expect(res.status).toBe(201);
    expect(typeof res.body.accessToken).toBe("string");
    expect(res.body.user).toEqual({
      id: expect.any(String),
      email: "ada@example.com",
      role: "user",
      createdAt: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toContain("password");
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");

    const decoded = jwt.verify(res.body.accessToken, TEST_JWT_SECRET, {
      algorithms: ["HS256"],
    }) as jwt.JwtPayload;
    expect(decoded.sub).toBe(res.body.user.id);
    expect(decoded.role).toBe("user");
    expect((decoded.exp ?? 0) - (decoded.iat ?? 0)).toBe(24 * 60 * 60);

    const stored = await pool.query(
      "SELECT email, password_hash, role FROM users WHERE email = $1",
      ["ada@example.com"],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0].role).toBe("user");
    expect(stored.rows[0].password_hash).toMatch(/^\$2[ab]\$04\$/);
  });

  it("rejects a duplicate normalised email with 409", async () => {
    await register(app, "ada@example.com", "password-123").expect(201);

    const res = await register(app, " ADA@example.com", "password-456");
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: {
        code: "email_already_registered",
        message: expect.any(String),
      },
    });

    const stored = await pool.query("SELECT COUNT(*)::int AS c FROM users");
    expect(stored.rows[0].c).toBe(1);
  });

  it("lets the database uniqueness backstop decide concurrent duplicates", async () => {
    const [a, b] = await Promise.all([
      register(app, "race@example.com", "password-123"),
      register(app, "race@example.com", "password-456"),
    ]);

    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });

  it.each([
    ["unknown field", { email: "a@example.com", password: "password-123", role: "admin" }],
    ["extra field", { email: "a@example.com", password: "password-123", admin: true }],
  ])("rejects %s with 400 and creates no user", async (_label, body) => {
    const res = await request(app).post("/api/auth/register").send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    const stored = await pool.query("SELECT COUNT(*)::int AS c FROM users");
    expect(stored.rows[0].c).toBe(0);
  });

  it("rejects missing or non-string fields with 400", async () => {
    for (const body of [
      { password: "password-123" },
      { email: "a@example.com" },
      { email: 42, password: "password-123" },
      { email: "a@example.com", password: 42 },
      { email: "a@example.com", password: null },
    ]) {
      const res = await request(app).post("/api/auth/register").send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
      expect(Array.isArray(res.body.error.details)).toBe(true);
    }
  });

  it.each([
    "not-an-email",
    "ada@",
    "@example.com",
    "ada@example",
    "ada example.com",
    "ada@@example.com",
    " ",
  ])("rejects invalid email %j with 400", async (email) => {
    const res = await register(app, email, "password-123");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("enforces the 8-72 UTF-8-byte password rule", async () => {
    expect((await register(app, "short@example.com", "1234567")).status).toBe(400);
    expect((await register(app, "min@example.com", "12345678")).status).toBe(201);
    expect(
      (await register(app, "max@example.com", "a".repeat(72))).status,
    ).toBe(201);
    expect(
      (await register(app, "over@example.com", "a".repeat(73))).status,
    ).toBe(400);
    // 36 two-byte characters = 72 UTF-8 bytes; 37 of them = 74 bytes.
    expect(
      (await register(app, "mb-ok@example.com", "é".repeat(36))).status,
    ).toBe(201);
    expect(
      (await register(app, "mb-over@example.com", "é".repeat(37))).status,
    ).toBe(400);
  });
});

describe("POST /api/auth/login", () => {
  let app: TestApp;
  let pool: TestPool;

  beforeAll(async () => {
    ({ app, pool } = createTestApp());
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await truncateUsers(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("logs in with normalised email and returns a token plus user", async () => {
    await register(app, "ada@example.com", "password-123").expect(201);

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: " ADA@Example.com ", password: "password-123" });

    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe("string");
    expect(res.body.user).toMatchObject({
      email: "ada@example.com",
      role: "user",
    });

    const me = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${res.body.accessToken}`)
      .expect(200);
    expect(me.body.email).toBe("ada@example.com");
  });

  it("returns the same generic 401 for a wrong password and an unknown email", async () => {
    await register(app, "ada@example.com", "password-123").expect(201);

    const wrongPassword = await request(app)
      .post("/api/auth/login")
      .send({ email: "ada@example.com", password: "password-999" });
    const unknownEmail = await request(app)
      .post("/api/auth/login")
      .send({ email: "ghost@example.com", password: "password-123" });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(wrongPassword.body.error.code).toBe("invalid_credentials");
  });

  it("returns the generic 401 for a syntactically invalid email, like any bad credential", async () => {
    await register(app, "ada@example.com", "password-123").expect(201);

    const wrongPassword = await request(app)
      .post("/api/auth/login")
      .send({ email: "ada@example.com", password: "password-999" });
    for (const email of ["not-an-email", "ada@", ""]) {
      const res = await request(app)
        .post("/api/auth/login")
        .send({ email, password: "password-123" });
      expect(res.status).toBe(401);
      expect(res.body).toEqual(wrongPassword.body);
    }
  });

  it("returns 401 (not 400) for a short password attempt at login", async () => {
    await register(app, "ada@example.com", "password-123").expect(201);

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "ada@example.com", password: "short" });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("invalid_credentials");
  });

  it("rejects malformed login bodies with 400", async () => {
    for (const body of [
      { email: "a@example.com" },
      { email: "a@example.com", password: "password-123", role: "admin" },
      { email: 7, password: "password-123" },
    ]) {
      const res = await request(app).post("/api/auth/login").send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
    }
  });
});

describe("GET /api/auth/me", () => {
  let app: TestApp;
  let pool: TestPool;

  beforeAll(async () => {
    ({ app, pool } = createTestApp());
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await truncateUsers(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("returns id, email, role, and creation time for a valid token", async () => {
    const registered = await register(app, "ada@example.com", "password-123").expect(201);

    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${registered.body.accessToken}`)
      .expect(200);

    expect(Object.keys(res.body).sort()).toEqual([
      "createdAt",
      "email",
      "id",
      "role",
    ]);
    expect(res.body).toEqual(registered.body.user);
  });

  it.each([
    ["no header", undefined],
    ["garbage token", "garbage"],
    ["wrong scheme", "Token abc.def.ghi"],
  ])("rejects %s with 401", async (_label, header) => {
    const req = request(app).get("/api/auth/me");
    if (header !== undefined) req.set("Authorization", `Bearer ${header}`);
    const res = await req;
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("rejects tokens signed with another secret", async () => {
    const registered = await register(app, "ada@example.com", "password-123").expect(201);
    const forged = jwt.sign(
      { role: "admin" },
      "a-completely-different-secret-value-0123456789",
      { subject: registered.body.user.id, algorithm: "HS256", expiresIn: 3600 },
    );

    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${forged}`)
      .expect(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("rejects an expired token", async () => {
    const registered = await register(app, "ada@example.com", "password-123").expect(201);
    const expired = jwt.sign(
      {
        sub: registered.body.user.id,
        role: "user",
        exp: Math.floor(Date.now() / 1000) - 60,
      },
      TEST_JWT_SECRET,
      { algorithm: "HS256" },
    );

    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${expired}`)
      .expect(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("rejects tokens minted with a different algorithm", async () => {
    const registered = await register(app, "ada@example.com", "password-123").expect(201);
    const hs384 = jwt.sign(
      { role: "user" },
      TEST_JWT_SECRET,
      { subject: registered.body.user.id, algorithm: "HS384", expiresIn: 3600 },
    );

    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${hs384}`)
      .expect(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("rejects a token whose user no longer exists", async () => {
    const registered = await register(app, "ada@example.com", "password-123").expect(201);
    await pool.query("DELETE FROM users WHERE id = $1", [
      registered.body.user.id,
    ]);

    const res = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${registered.body.accessToken}`)
      .expect(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("authorises from the database role, not the token claim", async () => {
    const registered = await register(app, "ada@example.com", "password-123").expect(201);

    // Token claims admin, database says user.
    const inflated = signToken({
      sub: registered.body.user.id,
      role: "admin",
    });
    const inflatedRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${inflated}`)
      .expect(200);
    expect(inflatedRes.body.role).toBe("user");

    // Token claims user, database says admin.
    await drizzle(pool, { schema })
      .update(users)
      .set({ role: "admin" })
      .where(eq(users.id, registered.body.user.id));
    const deflated = signToken({
      sub: registered.body.user.id,
      role: "user",
    });
    const deflatedRes = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${deflated}`)
      .expect(200);
    expect(deflatedRes.body.role).toBe("admin");
  });
});

describe("requireAuth / requireAdmin middleware", () => {
  let pool: TestPool;
  let harness: express.Express;

  beforeAll(async () => {
    ({ pool } = createTestApp());
    await applyMigrations(pool);
    const db = drizzle(pool, { schema });
    harness = express();
    harness.get(
      "/admin-only",
      createRequireAuth({ db, jwtSecret: TEST_JWT_SECRET }),
      requireAdmin,
      (req, res) => {
        const user = (req as AuthenticatedRequest).user;
        res.json({ role: user?.role, email: user?.email });
      },
    );
    harness.use(errorHandler(createLogger("silent")));
  });

  beforeEach(async () => {
    await truncateUsers(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("rejects unauthenticated requests with 401", async () => {
    const res = await request(harness).get("/admin-only");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("rejects a regular user with 403", async () => {
    const db = drizzle(pool, { schema });
    const [row] = await db
      .insert(users)
      .values({
        email: "ada@example.com",
        passwordHash: "unused-hash",
        role: "user",
      })
      .returning();
    const token = signToken({ sub: row.id, role: "user" });

    const res = await request(harness)
      .get("/admin-only")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("forbidden");
  });

  it("allows an admin through", async () => {
    const db = drizzle(pool, { schema });
    const [row] = await db
      .insert(users)
      .values({
        email: "root@example.com",
        passwordHash: "unused-hash",
        role: "admin",
      })
      .returning();
    const token = signToken({ sub: row.id, role: "admin" });

    const res = await request(harness)
      .get("/admin-only")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(res.body).toEqual({ role: "admin", email: "root@example.com" });
  });
});

describe("production bcrypt cost", () => {
  it("hashes passwords at cost 12 without the test override", async () => {
    const { app, pool } = createTestApp({ productionHashCost: true });
    try {
      await applyMigrations(pool);
      await truncateUsers(pool);

      await register(app, "prod@example.com", "password-123").expect(201);

      const stored = await pool.query(
        "SELECT password_hash FROM users WHERE email = $1",
        ["prod@example.com"],
      );
      expect(stored.rows[0].password_hash).toMatch(/^\$2[ab]\$12\$/);
    } finally {
      await pool.end();
    }
  });
});
