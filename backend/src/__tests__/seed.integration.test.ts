import { drizzle } from "drizzle-orm/node-postgres";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { verifyPassword } from "../auth/passwords.js";
import * as schema from "../db/schema.js";
import { seedAdmin, SeedConflictError } from "../seed.js";
import { createTestApp } from "./helpers/testApp.js";
import { applyMigrations, truncateUsers } from "./helpers/testDb.js";

describe("admin seed script", () => {
  let app: ReturnType<typeof createTestApp>["app"];
  let pool: ReturnType<typeof createTestApp>["pool"];
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    ({ app, pool } = createTestApp());
    await applyMigrations(pool);
    db = drizzle(pool, { schema });
  });

  beforeEach(async () => {
    await truncateUsers(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("creates the admin with normalised email when absent", async () => {
    const outcome = await seedAdmin(
      db,
      { email: "  Root@Example.COM ", password: "admin-password-123" },
      { hashCost: 4 },
    );

    expect(outcome).toBe("created");
    const stored = await pool.query(
      "SELECT email, password_hash, role FROM users WHERE email = $1",
      ["root@example.com"],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0].role).toBe("admin");
    expect(stored.rows[0].password_hash).toMatch(/^\$2[ab]\$04\$/);
    await expect(
      verifyPassword("admin-password-123", stored.rows[0].password_hash),
    ).resolves.toBe(true);
  });

  it("leaves an existing admin's password untouched on re-runs", async () => {
    await seedAdmin(
      db,
      { email: "root@example.com", password: "admin-password-123" },
      { hashCost: 4 },
    );

    const outcome = await seedAdmin(
      db,
      { email: "root@example.com", password: "replacement-password-456" },
      { hashCost: 4 },
    );

    expect(outcome).toBe("already-admin");
    const stored = await pool.query(
      "SELECT password_hash FROM users WHERE email = $1",
      ["root@example.com"],
    );
    expect(stored.rows).toHaveLength(1);
    await expect(
      verifyPassword("admin-password-123", stored.rows[0].password_hash),
    ).resolves.toBe(true);
    await expect(
      verifyPassword("replacement-password-456", stored.rows[0].password_hash),
    ).resolves.toBe(false);
  });

  it("fails without promoting when the email belongs to a regular user", async () => {
    await pool.query(
      "INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'user')",
      ["ada@example.com", "existing-hash"],
    );

    await expect(
      seedAdmin(
        db,
        { email: "ada@example.com", password: "admin-password-123" },
        { hashCost: 4 },
      ),
    ).rejects.toBeInstanceOf(SeedConflictError);

    const stored = await pool.query(
      "SELECT password_hash, role FROM users WHERE email = $1",
      ["ada@example.com"],
    );
    expect(stored.rows[0].role).toBe("user");
    expect(stored.rows[0].password_hash).toBe("existing-hash");
  });

  it.each([
    ["invalid email", { email: "not-an-email", password: "admin-password-123" }],
    ["short password", { email: "root@example.com", password: "short" }],
    ["over-long password", { email: "root@example.com", password: "a".repeat(73) }],
    ["over-long multibyte password", { email: "root@example.com", password: "é".repeat(37) }],
  ])("rejects %s under the registration rules and creates nobody", async (_label, input) => {
    await expect(seedAdmin(db, input, { hashCost: 4 })).rejects.toThrow();

    const stored = await pool.query("SELECT COUNT(*)::int AS c FROM users");
    expect(stored.rows[0].c).toBe(0);
  });

  it("the seeded admin can log in and is identified as an admin", async () => {
    await seedAdmin(
      db,
      { email: "root@example.com", password: "admin-password-123" },
      { hashCost: 4 },
    );

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "root@example.com", password: "admin-password-123" })
      .expect(200);

    expect(res.body.user.role).toBe("admin");

    const me = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${res.body.accessToken}`)
      .expect(200);
    expect(me.body.role).toBe("admin");
  });
});
