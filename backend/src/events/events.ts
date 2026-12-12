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
import {
  bookings,
  events,
  type Event,
  type EventCategory,
} from "../db/schema.js";
import { ApiError } from "../errors.js";
import { isForeignKeyViolation, type Db } from "../auth/users.js";
import {
  INT4_MAX,
  type CreateEventInput,
  type EventSearchQuery,
  type UpdateEventInput,
} from "./validation.js";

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
  hasBookings: boolean;
  createdAt: string;
  updatedAt: string;
}

/** An event row plus whether any booking (confirmed or cancelled) exists for it. */
export interface EventWithBookings {
  event: Event;
  hasBookings: boolean;
}

/** The public event shape: ISO-8601 UTC timestamps and integer paise. */
export function toEventRepresentation(
  row: Event,
  hasBookings: boolean,
): EventRepresentation {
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
    hasBookings,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface UpcomingEventsPage {
  events: EventWithBookings[];
  total: number;
}

/**
 * True when any booking ever exists for events in the queried set
 * (cancelled included). Identifiers are written table-qualified in the
 * raw fragment: unqualified, the subquery's `id` would resolve to
 * bookings.id instead of events.id.
 */
function hasBookingsExpression(): SQL<boolean> {
  return sql<boolean>`exists (select 1 from "bookings" where "bookings"."event_id" = "events"."id")`;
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
    .select({ event: events, hasBookings: hasBookingsExpression() })
    .from(events)
    .where(upcoming)
    .orderBy(asc(events.startsAt), asc(events.id))
    .limit(options.limit)
    .offset((options.page - 1) * options.limit);
  return {
    events: rows as EventWithBookings[],
    total: countRow?.total ?? 0,
  };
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
    .select({ event: events, hasBookings: hasBookingsExpression() })
    .from(events)
    .where(where)
    .orderBy(
      options.sort === "desc" ? desc(events.startsAt) : asc(events.startsAt),
      asc(events.id),
    )
    .limit(options.limit)
    .offset((options.page - 1) * options.limit);
  return {
    events: rows as EventWithBookings[],
    total: countRow?.total ?? 0,
  };
}

/** Find any event by id, including already-started ones, with its hasBookings flag. */
export async function findEventById(
  db: Db,
  id: string,
): Promise<EventWithBookings | undefined> {
  const [row] = await db
    .select({ event: events, hasBookings: hasBookingsExpression() })
    .from(events)
    .where(eq(events.id, id))
    .limit(1);
  return row as EventWithBookings | undefined;
}

/** Create an event with every seat initially available. */
export async function insertEvent(db: Db, input: CreateEventInput): Promise<Event> {
  const [row] = await db
    .insert(events)
    .values({ ...input, seatsAvailable: input.capacity })
    .returning();
  return row as Event;
}

export interface ReplaceEventInput {
  eventId: string;
  input: UpdateEventInput;
  /** Current instant from the injected clock; the event must not have started. */
  now: Date;
}

/**
 * Fully replace an event's editable fields in one conditional update that
 * applies only while the event has not started. Seat fields are never
 * touched, and existing bookings are never rewritten, so snapshotted
 * booking totals survive price and start edits. Zero rows updated is
 * classified by a follow-up read inside the same transaction into
 * not-found or already-started; a duplicate EventCode surfaces as the
 * database unique violation for the caller to map to 409.
 */
export async function replaceEvent(
  db: Db,
  input: ReplaceEventInput,
): Promise<EventWithBookings> {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(events)
      .set({ ...input.input })
      .where(
        and(eq(events.id, input.eventId), gt(events.startsAt, input.now)),
      )
      .returning();

    if (!updated) {
      const [existing] = await tx
        .select()
        .from(events)
        .where(eq(events.id, input.eventId))
        .limit(1);
      if (!existing) {
        throw new ApiError(404, "not_found", "Event not found.");
      }
      throw new ApiError(
        409,
        "event_already_started",
        "This event has already started.",
      );
    }

    const [booking] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.eventId, input.eventId))
      .limit(1);
    return {
      event: updated as Event,
      hasBookings: booking !== undefined,
    };
  });
}

export interface AddSeatsToEventInput {
  eventId: string;
  seats: number;
  /** Current instant from the injected clock; the event must not have started. */
  now: Date;
}

/**
 * Add seats in one transaction: a conditional update increases both
 * Capacity and SeatsAvailable by the same amount only while the event
 * has not started and the new capacity stays within the integer column
 * (reviving sold-out events, since SeatsAvailable rises with Capacity).
 * Zero rows updated is classified by a follow-up read inside the same
 * transaction into not-found, already-started, or capacity overflow.
 */
export async function addSeatsToEvent(
  db: Db,
  input: AddSeatsToEventInput,
): Promise<EventWithBookings> {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(events)
      .set({
        capacity: sql`${events.capacity} + ${input.seats}`,
        seatsAvailable: sql`${events.seatsAvailable} + ${input.seats}`,
      })
      .where(
        and(
          eq(events.id, input.eventId),
          gt(events.startsAt, input.now),
          lte(events.capacity, INT4_MAX - input.seats),
        ),
      )
      .returning();

    if (!updated) {
      const [existing] = await tx
        .select()
        .from(events)
        .where(eq(events.id, input.eventId))
        .limit(1);
      if (!existing) {
        throw new ApiError(404, "not_found", "Event not found.");
      }
      if ((existing as Event).startsAt.getTime() <= input.now.getTime()) {
        throw new ApiError(
          409,
          "event_already_started",
          "This event has already started.",
        );
      }
      throw new ApiError(400, "validation_error", "Validation failed.", [
        {
          field: "seats",
          message: "Seats would exceed the maximum capacity.",
        },
      ]);
    }

    const [booking] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.eventId, input.eventId))
      .limit(1);
    return {
      event: updated as Event,
      hasBookings: booking !== undefined,
    };
  });
}

/**
 * Delete an event in a single atomic statement that succeeds only when
 * no booking exists for it: the `NOT EXISTS` guard and the bookings
 * foreign-key restriction are backstops for each other, so a delete
 * racing a booking either loses cleanly with a conflict or removes an
 * event no booking can reference. A foreign-key violation raised by
 * that race is mapped to the same conflict; zero rows deleted is
 * classified into not-found or event-has-bookings afterwards.
 */
export async function deleteEvent(db: Db, eventId: string): Promise<void> {
  try {
    const [deleted] = await db
      .delete(events)
      .where(
        and(
          eq(events.id, eventId),
          sql`not exists (select 1 from "bookings" where "bookings"."event_id" = "events"."id")`,
        ),
      )
      .returning({ id: events.id });
    if (deleted) return;
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      throw new ApiError(
        409,
        "event_has_bookings",
        "This event has bookings and cannot be deleted.",
      );
    }
    throw err;
  }

  const existing = await findEventById(db, eventId);
  if (!existing) {
    throw new ApiError(404, "not_found", "Event not found.");
  }
  throw new ApiError(
    409,
    "event_has_bookings",
    "This event has bookings and cannot be deleted.",
  );
}
