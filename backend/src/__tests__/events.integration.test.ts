import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "../db/schema.js";
import { events, users, type EventCategory, type UserRole } from "../db/schema.js";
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

interface EventFixture {
  eventCode: string;
  name?: string;
  venue?: string;
  category?: EventCategory;
  startsAt: Date;
  pricePaise?: number;
  capacity?: number;
  seatsAvailable?: number;
}

/** Insert an event directly (fixtures need past starts the API rightly rejects). */
async function insertEventFixture(
  pool: TestPool,
  fixture: EventFixture,
): Promise<string> {
  const capacity = fixture.capacity ?? 10;
  const db = drizzle(pool, { schema });
  const [row] = await db
    .insert(events)
    .values({
      eventCode: fixture.eventCode,
      name: fixture.name ?? `Event ${fixture.eventCode}`,
      venue: fixture.venue ?? "City Arena",
      category: fixture.category ?? "concert",
      startsAt: fixture.startsAt,
      pricePaise: fixture.pricePaise ?? 150000,
      capacity,
      seatsAvailable: fixture.seatsAvailable ?? capacity,
    })
    .returning();
  return (row as { id: string }).id;
}

function createEventPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    eventCode: "rock-fest-2026",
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
          eventCode: "  ROCK-Fest-2026 ",
          name: "  Rock Fest  ",
          venue: "  City Arena  ",
        }),
      );

    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual([
      "capacity",
      "category",
      "createdAt",
      "eventCode",
      "id",
      "name",
      "pricePaise",
      "seatsAvailable",
      "startsAt",
      "updatedAt",
      "venue",
    ]);
    expect(res.body).toMatchObject({
      eventCode: "ROCK-FEST-2026",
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

  it("persists the normalised eventCode, paise price, and seat counter in the database", async () => {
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
      event_code: "ROCK-FEST-2026",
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

  it("bumps updatedAt when the event row is updated", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");

    const created = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(createEventPayload())
      .expect(201);

    const db = drizzle(pool, { schema });
    await db
      .update(events)
      .set({ name: "Renamed Fest" })
      .where(eq(events.id, created.body.id as string));

    const res = await request(app)
      .get(`/api/events/${created.body.id as string}`)
      .set("Authorization", `Bearer ${admin.token}`)
      .expect(200);
    expect(res.body.name).toBe("Renamed Fest");
    expect(res.body.createdAt).toBe(created.body.createdAt);
    expect(Date.parse(res.body.updatedAt as string)).toBeGreaterThan(
      Date.parse(created.body.updatedAt as string),
    );
  });

  async function countEvents(): Promise<number> {
    const stored = await pool.query("SELECT COUNT(*)::int AS c FROM events");
    return stored.rows[0].c as number;
  }

  function fieldNames(body: unknown): string[] {
    const details = (body as { error: { details?: { field: string }[] } }).error
      .details;
    return (details ?? []).map((detail) => detail.field);
  }

  it("rejects unauthenticated creation with 401 and creates no event", async () => {
    const res = await request(app).post("/api/events").send(createEventPayload());

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: { code: "unauthorized", message: expect.any(String) },
    });
    expect(await countEvents()).toBe(0);
  });

  it("rejects a regular user with 403 and creates no event", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    const res = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${user.token}`)
      .send(createEventPayload());

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: { code: "forbidden", message: expect.any(String) },
    });
    expect(await countEvents()).toBe(0);
  });

  it("rejects unknown fields with 400 and creates no event", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");

    for (const extra of [
      { seatsAvailable: 5 },
      { id: "11111111-1111-1111-1111-111111111111" },
      { createdAt: "2026-12-12T00:00:00.000Z" },
      { role: "admin" },
    ]) {
      const key = Object.keys(extra)[0] as string;
      const res = await request(app)
        .post("/api/events")
        .set("Authorization", `Bearer ${admin.token}`)
        .send(createEventPayload(extra));

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
      expect(fieldNames(res.body)).toContain(key);
    }
    expect(await countEvents()).toBe(0);
  });

  it("rejects a missing-fields body with a per-field 400 naming every field", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");

    const res = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    expect(fieldNames(res.body)).toEqual(
      expect.arrayContaining([
        "eventCode",
        "name",
        "venue",
        "category",
        "startsAt",
        "pricePaise",
        "capacity",
      ]),
    );
    expect(await countEvents()).toBe(0);
  });

  it("rejects a non-object body with 400", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");

    const res = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${admin.token}`)
      .send([{ eventCode: "rock-fest-2026" }]);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    expect(await countEvents()).toBe(0);
  });

  it("requires trimmed non-empty name and venue within length limits", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");
    const post = (overrides: Record<string, unknown>) =>
      request(app)
        .post("/api/events")
        .set("Authorization", `Bearer ${admin.token}`)
        .send(createEventPayload(overrides));

    for (const [field, value] of [
      ["name", "   "],
      ["name", "n".repeat(201)],
      ["name", 42],
      ["venue", ""],
      ["venue", "v".repeat(201)],
      ["venue", null],
    ] as const) {
      const res = await post({ [field]: value });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
      expect(fieldNames(res.body)).toContain(field);
    }

    const ok = await post({
      eventCode: "boundary-fest",
      name: "n".repeat(200),
      venue: "v".repeat(200),
    });
    expect(ok.status).toBe(201);
    expect(await countEvents()).toBe(1);
  });

  it("validates category against the enum", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");

    for (const category of ["party", "Concert", "", 7, null]) {
      const res = await request(app)
        .post("/api/events")
        .set("Authorization", `Bearer ${admin.token}`)
        .send(createEventPayload({ category }));
      expect(res.status).toBe(400);
      expect(fieldNames(res.body)).toContain("category");
    }
    expect(await countEvents()).toBe(0);
  });

  it("requires a valid future startsAt per the injected clock", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");
    const post = (startsAt: unknown, eventCode = "rock-fest-2026") =>
      request(app)
        .post("/api/events")
        .set("Authorization", `Bearer ${admin.token}`)
        .send(createEventPayload({ startsAt, eventCode }));

    // Before now, exactly now, unparseable values, and non-ISO-8601
    // instants (date-only, offset-less, natural language) are all rejected.
    for (const startsAt of [
      "2026-12-12T11:59:59.999Z",
      "2026-12-12T12:00:00.000Z",
      "not-a-date",
      "",
      "2026-12-20",
      "2026-12-20T18:30:00",
      // Calendar-overflow dates JS Date would silently roll over.
      "2027-02-30T18:30:00.000Z",
      "Dec 20 2026 18:30:00",
      123456,
      null,
    ]) {
      const res = await post(startsAt);
      expect(res.status).toBe(400);
      expect(fieldNames(res.body)).toContain("startsAt");
    }
    expect(await countEvents()).toBe(0);

    // One millisecond after now is in the future.
    const justFuture = await post("2026-12-12T12:00:00.001Z");
    expect(justFuture.status).toBe(201);

    // ISO instants with an explicit offset are valid and stored as the
    // same instant in UTC.
    const offset = await post("2026-12-20T18:30:00+05:30", "offset-show");
    expect(offset.status).toBe(201);
    expect(offset.body.startsAt).toBe("2026-12-20T13:00:00.000Z");
  });

  it("requires integer non-negative pricePaise and capacity", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");

    for (const [field, value] of [
      ["pricePaise", -1],
      ["pricePaise", 10.5],
      ["pricePaise", "100"],
      ["pricePaise", true],
      ["pricePaise", null],
      ["pricePaise", 2147483648],
      ["capacity", -1],
      ["capacity", 2.5],
      ["capacity", "10"],
      ["capacity", false],
      ["capacity", 2147483648],
    ] as const) {
      const res = await request(app)
        .post("/api/events")
        .set("Authorization", `Bearer ${admin.token}`)
        .send(createEventPayload({ [field]: value }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("validation_error");
      expect(fieldNames(res.body)).toContain(field);
    }
    expect(await countEvents()).toBe(0);

    // Zero price and zero capacity are valid; every seat starts available.
    const free = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${admin.token}`)
      .send(
        createEventPayload({ eventCode: "free-talk", pricePaise: 0, capacity: 0 }),
      );
    expect(free.status).toBe(201);
    expect(free.body.pricePaise).toBe(0);
    expect(free.body.capacity).toBe(0);
    expect(free.body.seatsAvailable).toBe(0);
  });

  it("requires a well-formed EventCode", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");

    for (const eventCode of [
      "",
      "   ",
      "rock fest!",
      "rock/fest",
      "-rock",
      "R".repeat(65),
      42,
      null,
    ]) {
      const res = await request(app)
        .post("/api/events")
        .set("Authorization", `Bearer ${admin.token}`)
        .send(createEventPayload({ eventCode }));
      expect(res.status).toBe(400);
      expect(fieldNames(res.body)).toContain("eventCode");
    }
    expect(await countEvents()).toBe(0);

    for (const eventCode of ["A", "ROCK_FEST-2", "R".repeat(64)]) {
      const res = await request(app)
        .post("/api/events")
        .set("Authorization", `Bearer ${admin.token}`)
        .send(createEventPayload({ eventCode }));
      expect(res.status).toBe(201);
    }
    expect(await countEvents()).toBe(3);
  });

  it("rejects a duplicate normalised EventCode with 409 and creates no second event", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");
    const post = (eventCode: string) =>
      request(app)
        .post("/api/events")
        .set("Authorization", `Bearer ${admin.token}`)
        .send(createEventPayload({ eventCode }));

    await post("rock-fest-2026").expect(201);

    const duplicate = await post("rock-fest-2026");
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      error: { code: "event_code_already_exists", message: expect.any(String) },
    });

    // Case and surrounding-whitespace variants normalise to the same eventCode.
    const variant = await post("  Rock-Fest-2026 ");
    expect(variant.status).toBe(409);
    expect(variant.body.error.code).toBe("event_code_already_exists");

    expect(await countEvents()).toBe(1);
  });

  it("lets the database uniqueness backstop decide concurrent duplicates", async () => {
    const admin = await insertTestUser(pool, "root@example.com", "admin");
    const post = () =>
      request(app)
        .post("/api/events")
        .set("Authorization", `Bearer ${admin.token}`)
        .send(createEventPayload());

    const [a, b] = await Promise.all([post(), post()]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await countEvents()).toBe(1);
  });
});

describe("GET /api/events", () => {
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

  function listAs(token: string, query = "") {
    return request(app)
      .get(`/api/events${query}`)
      .set("Authorization", `Bearer ${token}`);
  }

  it("requires authentication", async () => {
    const anonymous = await request(app).get("/api/events");
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe("unauthorized");

    const garbage = await request(app)
      .get("/api/events")
      .set("Authorization", "Bearer garbage");
    expect(garbage.status).toBe(401);
    expect(garbage.body.error.code).toBe("unauthorized");
  });

  it("returns only upcoming events sorted by startsAt with a deterministic tie-break", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    await insertEventFixture(pool, {
      eventCode: "PAST-GIG",
      startsAt: new Date("2026-12-12T11:00:00.000Z"),
    });
    await insertEventFixture(pool, {
      eventCode: "STARTING-NOW",
      startsAt: new Date(FAKE_NOW),
    });
    const firstTieId = await insertEventFixture(pool, {
      eventCode: "TIE-ONE",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
      capacity: 0,
    });
    await insertEventFixture(pool, {
      eventCode: "EARLY-SHOW",
      startsAt: new Date("2026-12-15T18:30:00.000Z"),
    });
    const secondTieId = await insertEventFixture(pool, {
      eventCode: "TIE-TWO",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
    });

    const res = await listAs(user.token);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual([
      "data",
      "limit",
      "page",
      "total",
    ]);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(20);
    expect(res.body.total).toBe(3);

    const codes = (res.body.data as { eventCode: string }[]).map((event) => event.eventCode);
    expect(codes[0]).toBe("EARLY-SHOW");

    // Same-start events appear in ascending id order, whatever was inserted first.
    const tieIds = [firstTieId, secondTieId].sort();
    const returnedTieIds = (res.body.data as { id: string }[])
      .filter((event) => event.id === firstTieId || event.id === secondTieId)
      .map((event) => event.id);
    expect(returnedTieIds).toEqual(tieIds);

    // Sold-out upcoming events stay listed.
    const soldOut = (res.body.data as { eventCode: string; seatsAvailable: number }[]).find(
      (event) => event.eventCode === "TIE-ONE",
    );
    expect(soldOut?.seatsAvailable).toBe(0);

    const startsAtValues = (res.body.data as { startsAt: string }[]).map(
      (event) => Date.parse(event.startsAt),
    );
    expect(startsAtValues).toEqual([...startsAtValues].sort((a, b) => a - b));
  });

  it("paginates deterministically with defaults page 1 and limit 20", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    for (const [index, eventCode] of [
      "SHOW-A",
      "SHOW-B",
      "SHOW-C",
      "SHOW-D",
      "SHOW-E",
    ].entries()) {
      await insertEventFixture(pool, {
        eventCode,
        startsAt: new Date(`2026-12-2${index}T18:30:00.000Z`),
      });
    }

    const page1 = await listAs(user.token, "?page=1&limit=2").expect(200);
    expect(page1.body).toMatchObject({ page: 1, limit: 2, total: 5 });
    expect((page1.body.data as { eventCode: string }[]).map((e) => e.eventCode)).toEqual([
      "SHOW-A",
      "SHOW-B",
    ]);

    const page2 = await listAs(user.token, "?page=2&limit=2").expect(200);
    expect((page2.body.data as { eventCode: string }[]).map((e) => e.eventCode)).toEqual([
      "SHOW-C",
      "SHOW-D",
    ]);

    const page3 = await listAs(user.token, "?page=3&limit=2").expect(200);
    expect((page3.body.data as { eventCode: string }[]).map((e) => e.eventCode)).toEqual([
      "SHOW-E",
    ]);

    const page4 = await listAs(user.token, "?page=4&limit=2").expect(200);
    expect(page4.body.data).toEqual([]);
    expect(page4.body.total).toBe(5);

    const defaults = await listAs(user.token).expect(200);
    expect(defaults.body).toMatchObject({ page: 1, limit: 20, total: 5 });
    expect(defaults.body.data).toHaveLength(5);

    const maxLimit = await listAs(user.token, "?limit=100").expect(200);
    expect(maxLimit.body.limit).toBe(100);
  });

  it.each([
    ["page=0", "page"],
    ["page=-1", "page"],
    ["page=abc", "page"],
    ["page=1.5", "page"],
    ["page=", "page"],
    ["page=9999999999999999999", "page"],
    ["limit=0", "limit"],
    ["limit=-5", "limit"],
    ["limit=abc", "limit"],
    ["limit=2.5", "limit"],
    ["limit=101", "limit"],
  ])("rejects invalid pagination ?%s with 400", async (query, field) => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    const res = await listAs(user.token, `?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    const fields = (
      res.body.error.details as { field: string }[] | undefined
    )?.map((detail) => detail.field);
    expect(fields).toContain(field);
  });

  it("rejects repeated pagination parameters with 400", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    const res = await listAs(user.token, "?page=1&page=2");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });
});

describe("GET /api/events/:id", () => {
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

  function getAs(token: string, id: string) {
    return request(app)
      .get(`/api/events/${id}`)
      .set("Authorization", `Bearer ${token}`);
  }

  it("requires authentication", async () => {
    const id = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST-2026",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
    });

    const res = await request(app).get(`/api/events/${id}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  it("returns the full representation for an upcoming event", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    const id = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST-2026",
      name: "Rock Fest",
      venue: "City Arena",
      category: "concert",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
      pricePaise: 150000,
      capacity: 100,
    });

    const res = await getAs(user.token, id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id,
      eventCode: "ROCK-FEST-2026",
      name: "Rock Fest",
      venue: "City Arena",
      category: "concert",
      startsAt: "2026-12-20T18:30:00.000Z",
      pricePaise: 150000,
      capacity: 100,
      seatsAvailable: 100,
    });
    expect(typeof res.body.createdAt).toBe("string");
    expect(typeof res.body.updatedAt).toBe("string");
  });

  it("returns started events too, for detail and edit use", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    const id = await insertEventFixture(pool, {
      eventCode: "PAST-GIG",
      startsAt: new Date("2026-12-12T11:00:00.000Z"),
    });

    const res = await getAs(user.token, id);
    expect(res.status).toBe(200);
    expect(res.body.eventCode).toBe("PAST-GIG");
  });

  it("accepts an uppercase UUID id", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    const id = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST-2026",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
    });

    const res = await getAs(user.token, id.toUpperCase());
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(id);
  });

  it("returns 404 for a well-formed but unknown id", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    const res = await getAs(user.token, "11111111-1111-4111-8111-111111111111");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: "not_found", message: expect.any(String) },
    });
  });

  it.each([
    "not-a-uuid",
    "123",
    "1111111111111111111111111111111111",
    "11111111-1111-4111-8111-11111111111g",
  ])("returns 400 (never 500) for malformed id %j", async (id) => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    const res = await getAs(user.token, id);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    const fields = (
      res.body.error.details as { field: string }[] | undefined
    )?.map((detail) => detail.field);
    expect(fields).toContain("id");
  });
});

describe("GET /api/events/search", () => {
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

  function searchAs(token: string, query = "") {
    return request(app)
      .get(`/api/events/search${query}`)
      .set("Authorization", `Bearer ${token}`);
  }

  function codes(body: unknown): string[] {
    return (body as { data: { eventCode: string }[] }).data.map(
      (event) => event.eventCode,
    );
  }

  function errorFields(body: unknown): string[] {
    const details = (body as { error: { details?: { field: string }[] } }).error
      .details;
    return (details ?? []).map((detail) => detail.field);
  }

  it("is routed before /:id: searching is not a 404 for id 'search' and real ids still resolve", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    const id = await insertEventFixture(pool, {
      eventCode: "ROCK-FEST-2026",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
    });

    const search = await searchAs(user.token);
    expect(search.status).toBe(200);
    expect(Object.keys(search.body).sort()).toEqual([
      "data",
      "limit",
      "page",
      "total",
    ]);
    expect(search.body).toMatchObject({ page: 1, limit: 20, total: 1 });
    expect(codes(search.body)).toEqual(["ROCK-FEST-2026"]);

    const byId = await request(app)
      .get(`/api/events/${id}`)
      .set("Authorization", `Bearer ${user.token}`);
    expect(byId.status).toBe(200);
    expect(byId.body.eventCode).toBe("ROCK-FEST-2026");
  });

  it("requires authentication", async () => {
    const res = await request(app).get("/api/events/search");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthorized");
  });

  async function seedSearchCatalogue(): Promise<string> {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    await insertEventFixture(pool, {
      eventCode: "ROCK-FEST",
      name: "Rock Fest",
      venue: "City Arena",
      category: "concert",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
      pricePaise: 150000,
    });
    await insertEventFixture(pool, {
      eventCode: "ROCK-POETRY",
      name: "rock poetry night",
      venue: "city library",
      category: "theatre",
      startsAt: new Date("2026-12-21T18:30:00.000Z"),
      pricePaise: 50000,
    });
    await insertEventFixture(pool, {
      eventCode: "JAZZ-NIGHT",
      name: "Jazz Night",
      venue: "City Arena",
      category: "concert",
      startsAt: new Date("2026-12-22T18:30:00.000Z"),
      pricePaise: 150000,
    });
    await insertEventFixture(pool, {
      eventCode: "ROCK-GALA",
      name: "Rock Gala",
      venue: "Grand Hall",
      category: "concert",
      startsAt: new Date("2026-12-23T18:30:00.000Z"),
      pricePaise: 300000,
    });
    await insertEventFixture(pool, {
      eventCode: "ROCK-PAST",
      name: "Rock Past",
      venue: "City Arena",
      category: "concert",
      startsAt: new Date("2026-12-11T18:30:00.000Z"),
      pricePaise: 150000,
    });
    return user.token;
  }

  it("combines filters conjunctively (AND) with case-insensitive substring name/venue, exact category, and inclusive date/price bounds", async () => {
    const token = await seedSearchCatalogue();

    const byName = await searchAs(token, "?name=ROCK").expect(200);
    expect(codes(byName.body)).toEqual(["ROCK-FEST", "ROCK-POETRY", "ROCK-GALA"]);
    expect(byName.body.total).toBe(3);

    const byVenue = await searchAs(token, "?name=rock&venue=CITY").expect(200);
    expect(codes(byVenue.body)).toEqual(["ROCK-FEST", "ROCK-POETRY"]);

    const byCategory = await searchAs(
      token,
      "?name=rock&venue=city&category=concert",
    ).expect(200);
    expect(codes(byCategory.body)).toEqual(["ROCK-FEST"]);

    // Inclusive bounds: the exact start instant and exact price match.
    const combined = await searchAs(
      token,
      "?name=rock&venue=city&category=concert" +
        "&from=2026-12-20T18:30:00.000Z&to=2026-12-20T18:30:00.000Z" +
        "&minPricePaise=150000&maxPricePaise=150000",
    ).expect(200);
    expect(codes(combined.body)).toEqual(["ROCK-FEST"]);
    expect(combined.body.total).toBe(1);

    // The same inclusive price bound without the other filters keeps both
    // upcoming 150000-paise events and still excludes the past one.
    const byPrice = await searchAs(
      token,
      "?minPricePaise=150000&maxPricePaise=150000",
    ).expect(200);
    expect(codes(byPrice.body)).toEqual(["ROCK-FEST", "JAZZ-NIGHT"]);
  });

  it("treats % and _ in name/venue searches literally, not as LIKE wildcards", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    await insertEventFixture(pool, {
      eventCode: "LIVE-PERCENT",
      name: "100% Live",
      venue: "Hall_1",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
    });
    await insertEventFixture(pool, {
      eventCode: "LIVE-1000",
      name: "1000 Live",
      venue: "HallX1",
      startsAt: new Date("2026-12-21T18:30:00.000Z"),
    });

    const byName = await searchAs(user.token, "?name=100%25").expect(200);
    expect(codes(byName.body)).toEqual(["LIVE-PERCENT"]);

    const byVenue = await searchAs(user.token, "?venue=Hall_1").expect(200);
    expect(codes(byVenue.body)).toEqual(["LIVE-PERCENT"]);
  });

  it("is upcoming-only by default, supports sort desc for any authenticated user, and gates includePast to admins", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    const admin = await insertTestUser(pool, "root@example.com", "admin");
    await insertEventFixture(pool, {
      eventCode: "PAST-GIG",
      startsAt: new Date("2026-12-11T18:30:00.000Z"),
    });
    await insertEventFixture(pool, {
      eventCode: "STARTING-NOW",
      startsAt: new Date(FAKE_NOW),
    });
    await insertEventFixture(pool, {
      eventCode: "LATER-SHOW",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
    });
    await insertEventFixture(pool, {
      eventCode: "EARLY-SHOW",
      startsAt: new Date("2026-12-15T18:30:00.000Z"),
    });

    const upcoming = await searchAs(user.token).expect(200);
    expect(codes(upcoming.body)).toEqual(["EARLY-SHOW", "LATER-SHOW"]);

    const explicitAsc = await searchAs(user.token, "?sort=asc").expect(200);
    expect(codes(explicitAsc.body)).toEqual(["EARLY-SHOW", "LATER-SHOW"]);

    const descending = await searchAs(user.token, "?sort=desc").expect(200);
    expect(codes(descending.body)).toEqual(["LATER-SHOW", "EARLY-SHOW"]);

    const notIncluded = await searchAs(
      user.token,
      "?includePast=false",
    ).expect(200);
    expect(codes(notIncluded.body)).toEqual(["EARLY-SHOW", "LATER-SHOW"]);

    const forbidden = await searchAs(user.token, "?includePast=true");
    expect(forbidden.status).toBe(403);
    expect(forbidden.body).toEqual({
      error: { code: "forbidden", message: expect.any(String) },
    });

    const withPast = await searchAs(
      admin.token,
      "?includePast=true",
    ).expect(200);
    expect(codes(withPast.body)).toEqual([
      "PAST-GIG",
      "STARTING-NOW",
      "EARLY-SHOW",
      "LATER-SHOW",
    ]);

    const withPastDesc = await searchAs(
      admin.token,
      "?includePast=true&sort=desc",
    ).expect(200);
    expect(codes(withPastDesc.body)).toEqual([
      "LATER-SHOW",
      "EARLY-SHOW",
      "STARTING-NOW",
      "PAST-GIG",
    ]);
  });

  it("keeps a deterministic id tie-break for same-start events in both sort directions", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    const firstId = await insertEventFixture(pool, {
      eventCode: "TIE-ONE",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
    });
    const secondId = await insertEventFixture(pool, {
      eventCode: "TIE-TWO",
      startsAt: new Date("2026-12-20T18:30:00.000Z"),
    });
    const sortedTieIds = [firstId, secondId].sort();

    for (const query of ["", "?sort=desc"]) {
      const res = await searchAs(user.token, query).expect(200);
      expect((res.body.data as { id: string }[]).map((event) => event.id)).toEqual(
        sortedTieIds,
      );
    }
  });

  it("paginates the filtered results with page/limit and a filtered total", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");
    for (const [index, eventCode] of [
      "SHOW-A",
      "SHOW-B",
      "SHOW-C",
      "SHOW-D",
      "SHOW-E",
    ].entries()) {
      await insertEventFixture(pool, {
        eventCode,
        category: index < 3 ? "concert" : "sports",
        startsAt: new Date(`2026-12-2${index}T18:30:00.000Z`),
      });
    }

    const page2 = await searchAs(
      user.token,
      "?category=concert&page=2&limit=2",
    ).expect(200);
    expect(page2.body).toMatchObject({ page: 2, limit: 2, total: 3 });
    expect(codes(page2.body)).toEqual(["SHOW-C"]);

    const beyond = await searchAs(
      user.token,
      "?category=concert&page=3&limit=2",
    ).expect(200);
    expect(beyond.body.data).toEqual([]);
    expect(beyond.body.total).toBe(3);
  });

  it("treats blank name/venue as no filter and ignores unknown parameters", async () => {
    const token = await seedSearchCatalogue();

    const blank = await searchAs(token, "?name=&venue=%20%20").expect(200);
    expect(blank.body.total).toBe(4);

    const unknown = await searchAs(token, "?bogus=1").expect(200);
    expect(unknown.body.total).toBe(4);
  });

  it.each([
    ["category=party", "category"],
    ["category=Concert", "category"],
    ["category=", "category"],
    ["from=not-a-date", "from"],
    ["from=2026-12-20", "from"],
    ["from=2026-12-20T18%3A30%3A00", "from"],
    ["from=2026-02-30T00%3A00%3A00.000Z", "from"],
    ["to=2026-02-29T00%3A00%3A00.000Z", "to"],
    ["to=garbage", "to"],
    [
      "from=2026-12-22T00%3A00%3A00.000Z&to=2026-12-20T00%3A00%3A00.000Z",
      "to",
    ],
    ["minPricePaise=-1", "minPricePaise"],
    ["maxPricePaise=-100", "maxPricePaise"],
    ["minPricePaise=10.5", "minPricePaise"],
    ["minPricePaise=abc", "minPricePaise"],
    ["maxPricePaise=", "maxPricePaise"],
    ["minPricePaise=2147483648", "minPricePaise"],
    ["minPricePaise=200000&maxPricePaise=100000", "maxPricePaise"],
    ["sort=sideways", "sort"],
    ["sort=ASC", "sort"],
    ["sort=", "sort"],
    ["includePast=yes", "includePast"],
    ["includePast=1", "includePast"],
    ["includePast=TRUE", "includePast"],
    ["page=0", "page"],
    ["page=abc", "page"],
    ["limit=0", "limit"],
    ["limit=101", "limit"],
  ])("rejects invalid search query ?%s with 400 naming %s", async (query, field) => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    const res = await searchAs(user.token, `?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    expect(errorFields(res.body)).toContain(field);
  });

  it.each([
    ["name=a&name=b", "name"],
    ["venue=a&venue=b", "venue"],
    ["category=concert&category=sports", "category"],
    ["from=2026-12-20T00%3A00%3A00.000Z&from=2026-12-21T00%3A00%3A00.000Z", "from"],
    ["minPricePaise=1&minPricePaise=2", "minPricePaise"],
    ["sort=asc&sort=desc", "sort"],
    ["includePast=true&includePast=false", "includePast"],
    ["page=1&page=2", "page"],
  ])("rejects repeated search parameters ?%s with 400 naming %s", async (query, field) => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    const res = await searchAs(user.token, `?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    expect(errorFields(res.body)).toContain(field);
  });

  it("collects multiple invalid search fields into one 400", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    const res = await searchAs(user.token, "?category=party&sort=nope&page=0");
    expect(res.status).toBe(400);
    expect(errorFields(res.body)).toEqual(
      expect.arrayContaining(["category", "sort", "page"]),
    );
  });

  it("returns 400 before 403 when includePast=true is combined with an invalid filter", async () => {
    const user = await insertTestUser(pool, "ada@example.com", "user");

    const res = await searchAs(user.token, "?includePast=true&category=party");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
    expect(errorFields(res.body)).toContain("category");
  });
});
