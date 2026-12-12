import {
  and,
  asc,
  desc,
  eq,
  gte,
  gt,
  ilike,
  lte,
  sql,
  type SQL,
} from "drizzle-orm";
import { events, type Event, type EventCategory } from "../db/schema.js";
import type { Db } from "../auth/users.js";
import type { CreateEventInput, EventSearchQuery } from "./validation.js";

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

/** Escape LIKE wildcards so % and _ in a search term match literally. */
function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/**
 * Search events with conjunctive (AND) filters: case-insensitive substring
 * match for name and venue, exact category, and inclusive date/price
 * bounds. Upcoming-only (`startsAt` strictly after `now`) unless
 * `includePast`, ordered by `startsAt` in the requested direction with id
 * as the deterministic tie-break, plus the filtered total for pagination.
 */
export async function searchEvents(
  db: Db,
  options: { now: Date } & EventSearchQuery,
): Promise<UpcomingEventsPage> {
  const conditions: SQL[] = [];
  if (!options.includePast) {
    conditions.push(gt(events.startsAt, options.now));
  }
  if (options.name !== undefined) {
    conditions.push(ilike(events.name, `%${escapeLikePattern(options.name)}%`));
  }
  if (options.venue !== undefined) {
    conditions.push(
      ilike(events.venue, `%${escapeLikePattern(options.venue)}%`),
    );
  }
  if (options.category !== undefined) {
    conditions.push(eq(events.category, options.category));
  }
  if (options.from !== undefined) {
    conditions.push(gte(events.startsAt, options.from));
  }
  if (options.to !== undefined) {
    conditions.push(lte(events.startsAt, options.to));
  }
  if (options.minPricePaise !== undefined) {
    conditions.push(gte(events.pricePaise, options.minPricePaise));
  }
  if (options.maxPricePaise !== undefined) {
    conditions.push(lte(events.pricePaise, options.maxPricePaise));
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(events)
    .where(where);
  const rows = await db
    .select()
    .from(events)
    .where(where)
    .orderBy(
      options.sort === "desc" ? desc(events.startsAt) : asc(events.startsAt),
      asc(events.id),
    )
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
