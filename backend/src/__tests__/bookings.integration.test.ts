import { drizzle } from "drizzle-orm/node-postgres";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema.js";
import { events, users, type UserRole } from "../db/schema.js";
import { createTestApp, TEST_JWT_SECRET } from "./helpers/testApp.js";
import { applyMigrations, truncateEvents, truncateUsers } from "./helpers/testDb.js";

type TestApp = ReturnType<typeof createTestApp>["app"];
type TestPool = ReturnType<typeof createTestApp>["pool"];

const FAKE_NOW = new Date("2026-12-12T12:00:00.000Z");
const fakeClock = { now: () => new Date(FAKE_NOW) };

function signToken(userId: string, role: UserRole): string {
  return jwt.sign({ sub: userId, role }, TEST_JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: 3600,
  });
}

async function insertTestUser(
  pool: TestPool,
  email: string,
  role: UserRole = "user",
): Promise<{ id: string; token: string }> {
  const db = drizzle(pool, { schema });
  const [row] = await db
    .insert(users)
    .values({ email, passwordHash: "unused-hash", role })
    .returning();
  const user = row as (typeof row) & { id: string };
  return { id: user.id, token: signToken(user.id, role) };
}

interface EventFixture {
  eventCode: string;
  startsAt: Date;
  pricePaise?: number;
  capacity?: number;
  seatsAvailable?: number;
}

/** Insert an event directly (fixtures need past starts the API rightly rejects). */
async function insertEventFixture(pool: TestPool, fixture: EventFixture): Promise<string> {
  const capacity = fixture.capacity ?? 10;
  const db = drizzle(pool, { schema });
  const [row] = await db
    .insert(events)
    .values({
      eventCode: fixture.eventCode,
      name: `Event ${fixture.eventCode}`,
      venue: "City Arena",
      category: "concert",
      startsAt: fixture.startsAt,
      pricePaise: fixture.pricePaise ?? 150000,
      capacity,
      seatsAvailable: fixture.seatsAvailable ?? capacity,
    })
    .returning();
  return (row as { id: string }).id;
}

const UPCOMING = new Date("2026-12-20T18:30:00.000Z");

describe("POST /api/events/:id/book", () => {
  let app: TestApp;
  let pool: TestPool;

  beforeAll(async () => {
    ({ app, pool } = createTestApp({ clock: fakeClock }));
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    // Cascading truncation also clears bookings once the table exists.
    await truncateUsers(pool);
    await truncateEvents(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  function bookAs(token: string | undefined, eventId: string, body?: string | object) {
    const req = request(app).post(`/api/events/${eventId}/book`);
    if (token !== undefined) req.set("Authorization", `Bearer ${token}`);
    if (body !== undefined) req.send(body);
    return req;
  }

  async function seatsAvailableOf(eventId: string): Promise<number> {
    const stored = await pool.query("SELECT seats_available FROM events WHERE id = $1", [
      eventId,
    ]);
    return stored.rows[0].seats_available as number;
  }

  async function bookingRows(): Promise<Record<string, unknown>[]> {
    const stored = await pool.query(
      "SELECT user_id, event_id, tickets, total_price_paise, status FROM bookings",
    );
    return stored.rows;
  }

  async function countBookings(): Promise<number> {
    const stored = await pool.query("SELECT COUNT(*)::int AS c FROM bookings");
    return stored.rows[0].c as number;
  }

  function fieldNames(body: unknown): string[] {
    const details = (body as { error: { details?: { field: string }[] } }).error.details;
    return (details ?? []).map((detail) => detail.field);
  }

  it("books seats, snapshots the total price, decrements SeatsAvailable, and persists the booking", async () => {
    const user = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
      pricePaise: 150000,
      capacity: 10,
    });

    const res = await bookAs(user.token, eventId, { tickets: 3 });

    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual([
      "createdAt",
      "event",
      "eventId",
      "id",
      "status",
      "tickets",
      "totalPricePaise",
      "updatedAt",
      "userId",
    ]);
    expect(res.body).toMatchObject({
      userId: user.id,
      eventId,
      tickets: 3,
      totalPricePaise: 450000,
      status: "confirmed",
    });
    expect(res.body.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(Number.isNaN(Date.parse(res.body.createdAt))).toBe(false);
    expect(Number.isNaN(Date.parse(res.body.updatedAt))).toBe(false);
    expect(Object.keys(res.body.event).sort()).toEqual([
      "category",
      "eventCode",
      "id",
      "name",
      "pricePaise",
      "startsAt",
      "venue",
    ]);
    expect(res.body.event).toMatchObject({
      id: eventId,
      eventCode: "ROCK-FEST",
      pricePaise: 150000,
      startsAt: "2026-12-20T18:30:00.000Z",
    });

    expect(await seatsAvailableOf(eventId)).toBe(7);
    const rows = await bookingRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      user_id: user.id,
      event_id: eventId,
      tickets: 3,
      total_price_paise: 450000,
      status: "confirmed",
    });
  });

  it("snapshots each booking at its own booking-time price and allows multiple bookings for the same event", async () => {
    const user = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
      pricePaise: 150000,
      capacity: 10,
    });

    const first = await bookAs(user.token, eventId, { tickets: 2 }).expect(201);
    expect(first.body.totalPricePaise).toBe(300000);

    await pool.query("UPDATE events SET price_paise = 99900 WHERE id = $1", [eventId]);

    const second = await bookAs(user.token, eventId, { tickets: 1 }).expect(201);
    expect(second.body.totalPricePaise).toBe(99900);
    expect(second.body.id).not.toBe(first.body.id);

    const stored = await pool.query(
      "SELECT total_price_paise FROM bookings WHERE id = $1",
      [first.body.id],
    );
    expect(stored.rows[0].total_price_paise).toBe(300000);
    expect(await countBookings()).toBe(2);
    expect(await seatsAvailableOf(eventId)).toBe(7);
  });

  it("requires authentication and changes nothing without it", async () => {
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
    });

    const anonymous = await bookAs(undefined, eventId, { tickets: 1 });
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe("unauthorized");

    const garbage = await bookAs("garbage", eventId, { tickets: 1 });
    expect(garbage.status).toBe(401);
    expect(garbage.body.error.code).toBe("unauthorized");

    expect(await seatsAvailableOf(eventId)).toBe(10);
    expect(await countBookings()).toBe(0);
  });

  it("strictly validates { tickets }: non-integers, out-of-range values, missing or unknown fields are 400 with no seat change", async () => {
    const user = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
    });

    const cases: [string | object, string][] = [
      [{ tickets: "2" }, "tickets"],
      [{ tickets: true }, "tickets"],
      [{ tickets: 1.5 }, "tickets"],
      [{ tickets: 0 }, "tickets"],
      [{ tickets: -3 }, "tickets"],
      [{ tickets: null }, "tickets"],
      [{}, "tickets"],
      [{ tickets: 1, pricePaise: 100 }, "pricePaise"],
      [{ tickets: 1, totalPricePaise: 100 }, "totalPricePaise"],
      [[{ tickets: 1 }], "body"],
      ["just-a-string", "body"],
    ];
    for (const [body, field] of cases) {
      const res = await bookAs(user.token, eventId, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
      expect(fieldNames(res.body)).toContain(field);
    }

    const noBody = await bookAs(user.token, eventId);
    expect(noBody.status).toBe(400);
    expect(noBody.body.error.code).toBe("validation_error");

    expect(await seatsAvailableOf(eventId)).toBe(10);
    expect(await countBookings()).toBe(0);
  });

  it("returns 404 for a well-formed but unknown event id", async () => {
    const user = await insertTestUser(pool, "ada@example.com");

    const res = await bookAs(user.token, "11111111-1111-4111-8111-111111111111", {
      tickets: 1,
    });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: "not_found", message: expect.any(String) },
    });
    expect(await countBookings()).toBe(0);
  });

  it.each(["not-a-uuid", "123"])("returns 400 (never 500) for malformed id %j", async (id) => {
    const user = await insertTestUser(pool, "ada@example.com");

    const res = await bookAs(user.token, id, { tickets: 1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    expect(fieldNames(res.body)).toContain("id");
  });

  it.each([
    ["before now", new Date("2026-12-12T11:59:59.999Z")],
    ["exactly now", new Date(FAKE_NOW)],
  ])("rejects booking an already-started event (%s) with 409 and no change", async (_label, startsAt) => {
    const user = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "STARTED-GIG",
      startsAt,
    });

    const res = await bookAs(user.token, eventId, { tickets: 1 });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: { code: "event_already_started", message: expect.any(String) },
    });
    expect(await seatsAvailableOf(eventId)).toBe(10);
    expect(await countBookings()).toBe(0);
  });

  it("rejects more tickets than remain with a distinct 409 and no change", async () => {
    const user = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "SMALL-GIG",
      startsAt: UPCOMING,
      capacity: 10,
      seatsAvailable: 2,
    });

    const res = await bookAs(user.token, eventId, { tickets: 3 });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: { code: "insufficient_seats", message: expect.any(String) },
    });

    // Even a count beyond the integer column range is simply more than
    // remain: insufficient seats, not a validation error.
    const huge = await bookAs(user.token, eventId, { tickets: 2147483648 });
    expect(huge.status).toBe(409);
    expect(huge.body.error.code).toBe("insufficient_seats");

    expect(await seatsAvailableOf(eventId)).toBe(2);
    expect(await countBookings()).toBe(0);
  });

  it("rejects booking a sold-out event with 409 insufficient_seats", async () => {
    const user = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "SOLD-OUT-GIG",
      startsAt: UPCOMING,
      capacity: 5,
      seatsAvailable: 0,
    });

    const res = await bookAs(user.token, eventId, { tickets: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("insufficient_seats");
    expect(await seatsAvailableOf(eventId)).toBe(0);
    expect(await countBookings()).toBe(0);
  });

  it("rejects a total price that overflows the integer column with 400 and no change", async () => {
    const user = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "PRICEY-GIG",
      startsAt: UPCOMING,
      pricePaise: 2000000000,
      capacity: 2,
    });

    const res = await bookAs(user.token, eventId, { tickets: 2 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    expect(fieldNames(res.body)).toContain("tickets");
    expect(await seatsAvailableOf(eventId)).toBe(2);
    expect(await countBookings()).toBe(0);
  });

  it("never oversells under concurrency: parallel bookings racing for the last seats yield exactly as many successes as seats", async () => {
    const eventId = await insertEventFixture(pool, {
      eventCode: "RACE-GIG",
      startsAt: UPCOMING,
      pricePaise: 1000,
      capacity: 3,
    });
    const contenders = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        insertTestUser(pool, `racer-${index}@example.com`),
      ),
    );

    const results = await Promise.all(
      contenders.map((contender) => bookAs(contender.token, eventId, { tickets: 1 })),
    );

    const successes = results.filter((res) => res.status === 201);
    const conflicts = results.filter((res) => res.status === 409);
    expect(successes).toHaveLength(3);
    expect(conflicts).toHaveLength(9);
    for (const conflict of conflicts) {
      expect(conflict.body.error.code).toBe("insufficient_seats");
    }

    expect(await seatsAvailableOf(eventId)).toBe(0);
    expect(await countBookings()).toBe(3);

    const invariant = await pool.query(
      `SELECT e.capacity, e.seats_available,
              COALESCE(SUM(b.tickets), 0)::int AS confirmed_tickets
       FROM events e
       LEFT JOIN bookings b ON b.event_id = e.id AND b.status = 'confirmed'
       WHERE e.id = $1
       GROUP BY e.id, e.capacity, e.seats_available`,
      [eventId],
    );
    const row = invariant.rows[0];
    expect(row.seats_available).toBe(row.capacity - row.confirmed_tickets);
    expect(row.confirmed_tickets).toBe(3);
  });
});

describe("bookings table constraints", () => {
  let pool: TestPool;

  beforeAll(async () => {
    ({ pool } = createTestApp({ clock: fakeClock }));
    await applyMigrations(pool);
  });

  beforeEach(async () => {
    await truncateUsers(pool);
    await truncateEvents(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  const userId = "11111111-1111-4111-8111-111111111111";
  const eventId = "22222222-2222-4222-8222-222222222222";

  async function seedUserAndEvent(): Promise<void> {
    await pool.query(
      "INSERT INTO users (id, email, password_hash, role) VALUES ($1, 'ada@example.com', 'hash', 'user')",
      [userId],
    );
    await pool.query(
      `INSERT INTO events (id, event_code, name, venue, category, starts_at, price_paise, capacity, seats_available)
       VALUES ($1, 'ROCK-FEST', 'Rock Fest', 'City Arena', 'concert', '2026-12-20T18:30:00.000Z', 150000, 10, 10)`,
      [eventId],
    );
  }

  function insertBookingSql(overrides: {
    tickets?: number;
    totalPricePaise?: number;
    status?: string;
  }): Promise<unknown> {
    return pool.query(
      `INSERT INTO bookings (user_id, event_id, tickets, total_price_paise, status)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        userId,
        eventId,
        overrides.tickets ?? 2,
        overrides.totalPricePaise ?? 300000,
        overrides.status ?? "confirmed",
      ],
    );
  }

  it("enforces tickets >= 1, non-negative total price, and the status enum", async () => {
    await seedUserAndEvent();

    await expect(insertBookingSql({ tickets: 0 })).rejects.toMatchObject({ code: "23514" });
    await expect(insertBookingSql({ totalPricePaise: -1 })).rejects.toMatchObject({
      code: "23514",
    });
    await expect(insertBookingSql({ status: "pending" })).rejects.toMatchObject({
      code: "22P02",
    });

    await insertBookingSql({});
    const stored = await pool.query("SELECT COUNT(*)::int AS c FROM bookings");
    expect(stored.rows[0].c).toBe(1);
  });

  it("restricts deleting a user or an event that has a booking", async () => {
    await seedUserAndEvent();
    await insertBookingSql({});

    // ON DELETE RESTRICT raises restrict_violation (23001), unlike NO ACTION.
    await expect(pool.query("DELETE FROM users WHERE id = $1", [userId])).rejects.toMatchObject(
      { code: "23001" },
    );
    await expect(pool.query("DELETE FROM events WHERE id = $1", [eventId])).rejects.toMatchObject(
      { code: "23001" },
    );
  });

  it("indexes bookings by user and by event", async () => {
    const stored = await pool.query(
      "SELECT indexname FROM pg_indexes WHERE tablename = 'bookings'",
    );
    const names = (stored.rows as { indexname: string }[]).map((row) => row.indexname);
    expect(names).toContain("bookings_user_id_idx");
    expect(names).toContain("bookings_event_id_idx");
  });
});
