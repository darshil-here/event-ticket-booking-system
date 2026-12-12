import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp } from "./helpers/testApp.js";
import { applyMigrations, truncateUsers } from "./helpers/testDb.js";

describe("users table", () => {
  let pool: ReturnType<typeof createTestApp>["pool"];

  beforeAll(async () => {
    ({ pool } = createTestApp());
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await truncateUsers(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("stores a user with generated id and timestamps", async () => {
    const res = await pool.query(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, $2, $3)
       RETURNING id, email, password_hash, role, created_at, updated_at`,
      ["ada@example.com", "hash-value", "user"],
    );

    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(res.rows[0].email).toBe("ada@example.com");
    expect(res.rows[0].created_at).toBeTruthy();
    expect(res.rows[0].updated_at).toBeTruthy();
  });

  it("rejects a duplicate email at the database level", async () => {
    await pool.query(
      "INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'user')",
      ["ada@example.com", "hash-value"],
    );

    await expect(
      pool.query(
        "INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'user')",
        ["ada@example.com", "other-hash"],
      ),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it("allows the admin role and rejects unknown roles", async () => {
    await expect(
      pool.query(
        "INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'admin')",
        ["root@example.com", "hash-value"],
      ),
    ).resolves.toBeTruthy();

    await expect(
      pool.query(
        "INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'superuser')",
        ["mallory@example.com", "hash-value"],
      ),
    ).rejects.toThrow(/check|invalid|violates/i);
  });

  it("rejects a non-normalised email at the database level", async () => {
    await expect(
      pool.query(
        "INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'user')",
        [" Mixed@Example.com ", "hash-value"],
      ),
    ).rejects.toThrow(/check|violates/i);
  });

  it("requires a password hash", async () => {
    await expect(
      pool.query("INSERT INTO users (email, role) VALUES ($1, 'user')", [
        "nopass@example.com",
      ]),
    ).rejects.toThrow(/not-null|violates/i);
  });
});
