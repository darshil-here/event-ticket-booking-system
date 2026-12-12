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

async function seatsAvailableOf(pool: TestPool, eventId: string): Promise<number> {
  const stored = await pool.query("SELECT seats_available FROM events WHERE id = $1", [
    eventId,
  ]);
  return stored.rows[0].seats_available as number;
}

interface BookingFixture {
  userId: string;
  eventId: string;
  tickets: number;
  totalPricePaise: number;
  status?: "confirmed" | "cancelled";
  createdAt?: Date;
}

/** Insert a booking directly so createdAt ordering (including ties) is deterministic. */
async function insertBookingFixture(
  pool: TestPool,
  fixture: BookingFixture,
): Promise<string> {
  const createdAt = fixture.createdAt ?? new Date("2026-12-10T10:00:00.000Z");
  const stored = await pool.query(
    `INSERT INTO bookings (user_id, event_id, tickets, total_price_paise, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     RETURNING id`,
    [
      fixture.userId,
      fixture.eventId,
      fixture.tickets,
      fixture.totalPricePaise,
      fixture.status ?? "confirmed",
      createdAt,
    ],
  );
  return stored.rows[0].id as string;
}

async function bookingStatusOf(pool: TestPool, bookingId: string): Promise<string> {
  const stored = await pool.query("SELECT status FROM bookings WHERE id = $1", [bookingId]);
  return stored.rows[0].status as string;
}

function fieldNamesOf(body: unknown): string[] {
  const details = (body as { error: { details?: { field: string }[] } }).error.details;
  return (details ?? []).map((detail) => detail.field);
}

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

describe("GET /api/bookings/me", () => {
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

  function myBookingsAs(token: string | undefined, query = "") {
    const req = request(app).get(`/api/bookings/me${query}`);
    if (token !== undefined) req.set("Authorization", `Bearer ${token}`);
    return req;
  }

  it("returns only the caller's bookings newest-first (id tie-break) with the embedded current event summary and snapshotted totals", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");
    const grace = await insertTestUser(pool, "grace@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
      pricePaise: 150000,
      capacity: 10,
    });

    const oldest = await insertBookingFixture(pool, {
      userId: ada.id,
      eventId,
      tickets: 2,
      totalPricePaise: 300000,
      createdAt: new Date("2026-12-10T10:00:00.000Z"),
    });
    // Another user's newer booking must never appear in Ada's history.
    await insertBookingFixture(pool, {
      userId: grace.id,
      eventId,
      tickets: 1,
      totalPricePaise: 150000,
      createdAt: new Date("2026-12-11T12:00:00.000Z"),
    });
    const tieCancelled = await insertBookingFixture(pool, {
      userId: ada.id,
      eventId,
      tickets: 1,
      totalPricePaise: 99900,
      status: "cancelled",
      createdAt: new Date("2026-12-11T09:00:00.000Z"),
    });
    const tieConfirmed = await insertBookingFixture(pool, {
      userId: ada.id,
      eventId,
      tickets: 4,
      totalPricePaise: 600000,
      createdAt: new Date("2026-12-11T09:00:00.000Z"),
    });

    // The embedded summary shows the event's current price, while each
    // booking keeps the total snapshotted when it was made.
    await pool.query("UPDATE events SET price_paise = 111100 WHERE id = $1", [eventId]);

    const res = await myBookingsAs(ada.token);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(["data", "limit", "page", "total"]);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(20);
    expect(res.body.total).toBe(3);

    const tieBreakDesc = [tieCancelled, tieConfirmed].sort().reverse();
    expect(res.body.data.map((booking: { id: string }) => booking.id)).toEqual([
      ...tieBreakDesc,
      oldest,
    ]);

    const snapshot = res.body.data.find(
      (booking: { id: string }) => booking.id === tieCancelled,
    );
    expect(Object.keys(snapshot).sort()).toEqual([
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
    expect(snapshot).toMatchObject({
      userId: ada.id,
      eventId,
      tickets: 1,
      totalPricePaise: 99900,
      status: "cancelled",
    });
    expect(Object.keys(snapshot.event).sort()).toEqual([
      "category",
      "eventCode",
      "id",
      "name",
      "pricePaise",
      "startsAt",
      "venue",
    ]);
    expect(snapshot.event).toMatchObject({
      id: eventId,
      eventCode: "ROCK-FEST",
      pricePaise: 111100,
      startsAt: "2026-12-20T18:30:00.000Z",
    });
    expect(Number.isNaN(Date.parse(snapshot.createdAt))).toBe(false);
    expect(Number.isNaN(Date.parse(snapshot.updatedAt))).toBe(false);
  });

  it("filters by status=confirmed|cancelled and returns everything without the filter", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
    });
    await insertBookingFixture(pool, {
      userId: ada.id,
      eventId,
      tickets: 1,
      totalPricePaise: 150000,
      status: "confirmed",
      createdAt: new Date("2026-12-10T10:00:00.000Z"),
    });
    const cancelledId = await insertBookingFixture(pool, {
      userId: ada.id,
      eventId,
      tickets: 2,
      totalPricePaise: 300000,
      status: "cancelled",
      createdAt: new Date("2026-12-11T10:00:00.000Z"),
    });

    const all = await myBookingsAs(ada.token).expect(200);
    expect(all.body.total).toBe(2);

    const confirmed = await myBookingsAs(ada.token, "?status=confirmed").expect(200);
    expect(confirmed.body.total).toBe(1);
    expect(confirmed.body.data).toHaveLength(1);
    expect(confirmed.body.data[0].status).toBe("confirmed");

    const cancelled = await myBookingsAs(ada.token, "?status=cancelled").expect(200);
    expect(cancelled.body.total).toBe(1);
    expect(cancelled.body.data.map((booking: { id: string }) => booking.id)).toEqual([
      cancelledId,
    ]);
  });

  it("paginates in the standard list envelope", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
    });
    const ids: string[] = [];
    for (const day of [9, 10, 11]) {
      ids.push(
        await insertBookingFixture(pool, {
          userId: ada.id,
          eventId,
          tickets: 1,
          totalPricePaise: 150000,
          createdAt: new Date(`2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`),
        }),
      );
    }

    const page1 = await myBookingsAs(ada.token, "?page=1&limit=2").expect(200);
    expect(page1.body).toMatchObject({ page: 1, limit: 2, total: 3 });
    expect(page1.body.data.map((booking: { id: string }) => booking.id)).toEqual([
      ids[2],
      ids[1],
    ]);

    const page2 = await myBookingsAs(ada.token, "?page=2&limit=2").expect(200);
    expect(page2.body).toMatchObject({ page: 2, limit: 2, total: 3 });
    expect(page2.body.data.map((booking: { id: string }) => booking.id)).toEqual([ids[0]]);
  });

  it("returns 400 for invalid status values and invalid pagination", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");

    const badStatuses = [
      "?status=pending",
      "?status=CONFIRMED",
      "?status=",
      "?status=confirmed&status=cancelled",
    ];
    for (const query of badStatuses) {
      const res = await myBookingsAs(ada.token, query);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
      expect(fieldNamesOf(res.body)).toContain("status");
    }

    const badPagination: [string, string][] = [
      ["?page=0", "page"],
      ["?page=abc", "page"],
      ["?limit=0", "limit"],
      ["?limit=101", "limit"],
    ];
    for (const [query, field] of badPagination) {
      const res = await myBookingsAs(ada.token, query);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
      expect(fieldNamesOf(res.body)).toContain(field);
    }
  });

  it("requires authentication and returns an empty envelope when the caller has no bookings", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");

    const anonymous = await myBookingsAs(undefined);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe("unauthorized");

    const garbage = await myBookingsAs("garbage");
    expect(garbage.status).toBe(401);
    expect(garbage.body.error.code).toBe("unauthorized");

    const empty = await myBookingsAs(ada.token).expect(200);
    expect(empty.body).toEqual({ data: [], page: 1, limit: 20, total: 0 });
  });
});

describe("POST /api/bookings/:id/cancel", () => {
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

  function cancelAs(token: string | undefined, bookingId: string) {
    const req = request(app).post(`/api/bookings/${bookingId}/cancel`);
    if (token !== undefined) req.set("Authorization", `Bearer ${token}`);
    return req;
  }

  /** Book through the public API so SeatsAvailable is moved transactionally. */
  async function bookViaApi(token: string, eventId: string, tickets: number): Promise<string> {
    const res = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set("Authorization", `Bearer ${token}`)
      .send({ tickets })
      .expect(201);
    return res.body.id as string;
  }

  it("cancels a confirmed booking, restores exactly its seats once, and keeps it visible as cancelled", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
      pricePaise: 150000,
      capacity: 10,
    });
    const bookingId = await bookViaApi(ada.token, eventId, 3);
    expect(await seatsAvailableOf(pool, eventId)).toBe(7);

    const res = await cancelAs(ada.token, bookingId);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: bookingId,
      userId: ada.id,
      eventId,
      tickets: 3,
      totalPricePaise: 450000,
      status: "cancelled",
    });
    expect(res.body.event).toMatchObject({
      id: eventId,
      eventCode: "ROCK-FEST",
      pricePaise: 150000,
    });

    expect(await seatsAvailableOf(pool, eventId)).toBe(10);
    expect(await bookingStatusOf(pool, bookingId)).toBe("cancelled");

    const history = await request(app)
      .get("/api/bookings/me?status=cancelled")
      .set("Authorization", `Bearer ${ada.token}`)
      .expect(200);
    expect(history.body.data.map((booking: { id: string }) => booking.id)).toEqual([
      bookingId,
    ]);
  });

  it("requires authentication and changes nothing without it", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
      capacity: 10,
    });
    const bookingId = await bookViaApi(ada.token, eventId, 2);

    const anonymous = await cancelAs(undefined, bookingId);
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe("unauthorized");

    const garbage = await cancelAs("garbage", bookingId);
    expect(garbage.status).toBe(401);
    expect(garbage.body.error.code).toBe("unauthorized");

    expect(await bookingStatusOf(pool, bookingId)).toBe("confirmed");
    expect(await seatsAvailableOf(pool, eventId)).toBe(8);
  });

  it("returns 404 for a well-formed but unknown booking id and 400 (never 500) for malformed ids", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");

    const unknown = await cancelAs(ada.token, "11111111-1111-4111-8111-111111111111");
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({
      error: { code: "not_found", message: expect.any(String) },
    });

    for (const id of ["not-a-uuid", "123"]) {
      const res = await cancelAs(ada.token, id);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
      expect(fieldNamesOf(res.body)).toContain("id");
    }
  });

  it("rejects cancelling another user's booking with 403 and no change", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");
    const grace = await insertTestUser(pool, "grace@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
      capacity: 10,
    });
    const bookingId = await bookViaApi(ada.token, eventId, 2);

    const res = await cancelAs(grace.token, bookingId);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: { code: "forbidden", message: expect.any(String) },
    });

    expect(await bookingStatusOf(pool, bookingId)).toBe("confirmed");
    expect(await seatsAvailableOf(pool, eventId)).toBe(8);
  });

  it("rejects a second cancellation with 409 booking_already_cancelled and restores seats exactly once", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      startsAt: UPCOMING,
      capacity: 10,
    });
    const bookingId = await bookViaApi(ada.token, eventId, 3);

    await cancelAs(ada.token, bookingId).expect(200);
    expect(await seatsAvailableOf(pool, eventId)).toBe(10);

    const second = await cancelAs(ada.token, bookingId);
    expect(second.status).toBe(409);
    expect(second.body).toEqual({
      error: { code: "booking_already_cancelled", message: expect.any(String) },
    });

    expect(await bookingStatusOf(pool, bookingId)).toBe("cancelled");
    expect(await seatsAvailableOf(pool, eventId)).toBe(10);
  });

  it.each([
    ["before now", new Date("2026-12-12T11:59:59.999Z")],
    ["exactly now", new Date(FAKE_NOW)],
  ])("rejects cancelling a booking for an already-started event (%s) with 409 and rolls back", async (_label, startsAt) => {
    const ada = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "STARTED-GIG",
      startsAt,
      capacity: 10,
      seatsAvailable: 7,
    });
    const bookingId = await insertBookingFixture(pool, {
      userId: ada.id,
      eventId,
      tickets: 3,
      totalPricePaise: 450000,
      status: "confirmed",
    });

    const res = await cancelAs(ada.token, bookingId);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: { code: "event_already_started", message: expect.any(String) },
    });

    // The conditional cancel rolled back with the failed seat restore:
    // the booking is still confirmed and the seat count is untouched.
    expect(await bookingStatusOf(pool, bookingId)).toBe("confirmed");
    expect(await seatsAvailableOf(pool, eventId)).toBe(7);
  });

  it("yields exactly one success and one restoration under a parallel double-cancel race (real database)", async () => {
    const ada = await insertTestUser(pool, "ada@example.com");
    const eventId = await insertEventFixture(pool, {
      eventCode: "RACE-GIG",
      startsAt: UPCOMING,
      pricePaise: 1000,
      capacity: 10,
    });
    const bookingId = await bookViaApi(ada.token, eventId, 3);
    expect(await seatsAvailableOf(pool, eventId)).toBe(7);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => cancelAs(ada.token, bookingId)),
    );

    const successes = results.filter((res) => res.status === 200);
    const conflicts = results.filter((res) => res.status === 409);
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(9);
    for (const conflict of conflicts) {
      expect(conflict.body.error.code).toBe("booking_already_cancelled");
    }

    expect(await bookingStatusOf(pool, bookingId)).toBe("cancelled");
    expect(await seatsAvailableOf(pool, eventId)).toBe(10);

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
