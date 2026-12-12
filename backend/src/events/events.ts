import { asc, eq, gt, sql } from "drizzle-orm";
import { events, type Event, type EventCategory } from "../db/schema.js";
import type { Db } from "../auth/users.js";
import type { CreateEventInput } from "./validation.js";

export interface EventRepresentation {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  pricePaise: number;
  capacity: number;
  seatsAvailable: number;
  createdAt: string;
  updatedAt: string;
}

/** The public event shape: ISO-8601 UTC timestamps and integer paise. */
export function toEventRepresentation(row: Event): EventRepresentation {
  return {
    id: row.id,
    eventCode: row.eventCode,
    name: row.name,
    venue: row.venue,
    category: row.category,
    startsAt: row.startsAt.toISOString(),
    pricePaise: row.pricePaise,
    capacity: row.capacity,
    seatsAvailable: row.seatsAvailable,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface UpcomingEventsPage {
  events: Event[];
  total: number;
}

/**
 * List events starting strictly after `now` (sold-out events included),
 * soonest first with id as the deterministic tie-break, plus the total
 * upcoming count for the pagination envelope.
 */
export async function listUpcomingEvents(
  db: Db,
  options: { now: Date; page: number; limit: number },
): Promise<UpcomingEventsPage> {
  const upcoming = gt(events.startsAt, options.now);
  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(events)
    .where(upcoming);
  const rows = await db
    .select()
    .from(events)
    .where(upcoming)
    .orderBy(asc(events.startsAt), asc(events.id))
    .limit(options.limit)
    .offset((options.page - 1) * options.limit);
  return { events: rows as Event[], total: countRow?.total ?? 0 };
}

/** Find any event by id, including already-started ones. */
export async function findEventById(
  db: Db,
  id: string,
): Promise<Event | undefined> {
  const [row] = await db.select().from(events).where(eq(events.id, id)).limit(1);
  return row;
}

/** Create an event with every seat initially available. */
export async function insertEvent(db: Db, input: CreateEventInput): Promise<Event> {
  const [row] = await db
    .insert(events)
    .values({ ...input, seatsAvailable: input.capacity })
    .returning();
  return row as Event;
}
