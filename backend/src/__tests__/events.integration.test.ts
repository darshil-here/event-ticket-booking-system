import { drizzle } from "drizzle-orm/node-postgres";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema.js";
import { users, type UserRole } from "../db/schema.js";
import { createTestApp, TEST_JWT_SECRET } from "./helpers/testApp.js";
import { applyMigrations, truncateEvents, truncateUsers } from "./helpers/testDb.js";

type TestApp = ReturnType<typeof createTestApp>["app"];
type TestPool = ReturnType<typeof createTestApp>["pool"];

const FAKE_NOW = new Date("2026-12-12T12:00:00.000Z");
const fakeClock = { now: () => new Date(FAKE_NOW) };

function signToken(userId: string, role: UserRole): string {
  return jwt.sign(
    { sub: userId, role },
    TEST_JWT_SECRET,
    { algorithm: "HS256", expiresIn: 3600 },
  );
}

async function insertTestUser(
  pool: TestPool,
  email: string,
  role: UserRole,
): Promise<{ id: string; token: string }> {
  const db = drizzle(pool, { schema });
  const [row] = await db
    .insert(users)
    .values({ email, passwordHash: "unused-hash", role })
    .returning();
  const user = row as (typeof row) & { id: string };
  return { id: user.id, token: signToken(user.id, role) };
}

function createEventPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    code: "rock-fest-2026",
    name: "Rock Fest",
    venue: "City Arena",
    category: "concert",
    startsAt: "2026-12-20T18:30:00.000Z",
    pricePaise: 150000,
    capacity: 100,
    ...overrides,
  };
}

describe("POST /api/events", () => {
  let app: TestApp;
  let pool: TestPool;

  beforeAll(async () => {
    ({ app, pool } = createTestApp({ clock: fakeClock }));
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await truncateUsers(pool);
    await truncateEvents(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("creates an event for an admin and returns the full representation with seatsAvailable initialised to capacity", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");

    const res = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(
        createEventPayload({
          code: "  ROCK-Fest-2026 ",
          name: "  Rock Fest  ",
          venue: "  City Arena  ",
        }),
      );

    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual([
      "capacity",
      "category",
      "code",
      "createdAt",
      "id",
      "name",
      "pricePaise",
      "seatsAvailable",
      "startsAt",
      "updatedAt",
      "venue",
    ]);
    expect(res.body).toMatchObject({
      code: "rock-fest-2026",
      name: "Rock Fest",
      venue: "City Arena",
      category: "concert",
      startsAt: "2026-12-20T18:30:00.000Z",
      pricePaise: 150000,
      capacity: 100,
      seatsAvailable: 100,
    });
    expect(res.body.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(res.body.createdAt).toBe(res.body.updatedAt);
    expect(Number.isNaN(Date.parse(res.body.createdAt))).toBe(false);
  });

  it("persists the normalised code, paise price, and seat counter in the database", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");

    await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(createEventPayload())
      .expect(201);

    const stored = await pool.query(
      "SELECT event_code, name, venue, category, starts_at, price_paise, capacity, seats_available FROM events",
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]).toMatchObject({
      event_code: "rock-fest-2026",
      name: "Rock Fest",
      venue: "City Arena",
      category: "concert",
      price_paise: 150000,
      capacity: 100,
      seats_available: 100,
    });
    expect(new Date(stored.rows[0].starts_at).getTime()).toBe(
      Date.parse("2026-12-20T18:30:00.000Z"),
    );
  });
});
