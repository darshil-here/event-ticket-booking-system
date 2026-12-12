import { and, desc, eq, gte, gt, sql, type SQL } from "drizzle-orm";
import {
  bookings,
  events,
  type Booking,
  type BookingStatus,
  type Event,
  type EventCategory,
} from "../db/schema.js";
import { ApiError } from "../errors.js";
import { INT4_MAX } from "../events/validation.js";
import type { Db } from "../auth/users.js";

/** The event fields embedded in a booking representation. */
export interface BookingEventSummary {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  pricePaise: number;
}

export interface BookingRepresentation {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  totalPricePaise: number;
  status: BookingStatus;
  createdAt: string;
  updatedAt: string;
  event: BookingEventSummary;
}

function toBookingEventSummary(row: Event): BookingEventSummary {
  return {
    id: row.id,
    eventCode: row.eventCode,
    name: row.name,
    venue: row.venue,
    category: row.category,
    startsAt: row.startsAt.toISOString(),
    pricePaise: row.pricePaise,
  };
}

/** The public booking shape: ISO-8601 UTC timestamps, snapshotted paise total, embedded event summary. */
export function toBookingRepresentation(
  booking: Booking,
  event: Event,
): BookingRepresentation {
  return {
    id: booking.id,
    userId: booking.userId,
    eventId: booking.eventId,
    tickets: booking.tickets,
    totalPricePaise: booking.totalPricePaise,
    status: booking.status,
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
    event: toBookingEventSummary(event),
  };
}

export interface BookEventSeatsInput {
  userId: string;
  eventId: string;
  tickets: number;
  /** Current instant from the injected clock; the event must not have started. */
  now: Date;
}

/**
 * Book seats in one transaction: an atomic conditional decrement applies
 * only when enough seats remain and the event has not started, returning
 * the event row whose price snapshots the booking total. Zero rows
 * updated is classified by a follow-up read inside the same transaction
 * into not-found, already-started, or insufficient-seats, and any
 * failure rolls the whole transaction back with no seat change.
 */
export async function bookEventSeats(
  db: Db,
  input: BookEventSeatsInput,
): Promise<{ booking: Booking; event: Event }> {
  return db.transaction(async (tx) => {
    // Classify a booking that cannot apply: unknown event, already
    // started, or (otherwise) insufficient seats. Always throws.
    const fail = async (): Promise<never> => {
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
      throw new ApiError(409, "insufficient_seats", "Not enough seats available.");
    };

    // A count beyond the seats column range can never be covered; classify
    // it without overflowing the integer parameter.
    if (input.tickets > INT4_MAX) {
      await fail();
    }

    const [updated] = await tx
      .update(events)
      .set({
        seatsAvailable: sql`${events.seatsAvailable} - ${input.tickets}`,
      })
      .where(
        and(
          eq(events.id, input.eventId),
          gte(events.seatsAvailable, input.tickets),
          gt(events.startsAt, input.now),
        ),
      )
      .returning();

    if (!updated) {
      await fail();
    }

    const event = updated as Event;
    const totalPricePaise = input.tickets * event.pricePaise;
    if (!Number.isSafeInteger(totalPricePaise) || totalPricePaise > INT4_MAX) {
      throw new ApiError(400, "validation_error", "Validation failed.", [
        {
          field: "tickets",
          message: "Tickets would exceed the maximum total price.",
        },
      ]);
    }

    const [booking] = await tx
      .insert(bookings)
      .values({
        userId: input.userId,
        eventId: input.eventId,
        tickets: input.tickets,
        totalPricePaise,
        status: "confirmed",
      })
      .returning();

    return { booking: booking as Booking, event };
  });
}

export interface MyBookingsPage {
  bookings: BookingRepresentation[];
  total: number;
}

/**
 * List one user's bookings newest-first (`createdAt` descending, id as the
 * deterministic tie-break) with an optional status filter, each carrying
 * the embedded summary of its event's current fields so the UI needs no
 * per-booking fetches. Cancelled bookings remain listed; cancellation
 * never deletes a row.
 */
export async function listMyBookings(
  db: Db,
  options: {
    userId: string;
    status?: BookingStatus;
    page: number;
    limit: number;
  },
): Promise<MyBookingsPage> {
  const conditions: SQL[] = [eq(bookings.userId, options.userId)];
  if (options.status !== undefined) {
    conditions.push(eq(bookings.status, options.status));
  }
  const where = and(...conditions);

  const [countRow] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(bookings)
    .where(where);
  const rows = await db
    .select({ booking: bookings, event: events })
    .from(bookings)
    .innerJoin(events, eq(bookings.eventId, events.id))
    .where(where)
    .orderBy(desc(bookings.createdAt), desc(bookings.id))
    .limit(options.limit)
    .offset((options.page - 1) * options.limit);

  return {
    bookings: rows.map((row) =>
      toBookingRepresentation(row.booking as Booking, row.event as Event),
    ),
    total: countRow?.total ?? 0,
  };
}

export interface CancelBookingInput {
  userId: string;
  bookingId: string;
  /** Current instant from the injected clock; the event must not have started. */
  now: Date;
}

/**
 * Cancel a booking in one transaction: a conditional update cancels only
 * where the caller owns the booking and it is still confirmed, then a
 * conditional update restores exactly the booking's ticket count only if
 * the event has not started. Zero rows from the cancel update is
 * classified by a follow-up read inside the same transaction into
 * not-found, another user's booking, or already-cancelled; a failed seat
 * restore means the event has started. Any failure rolls the whole
 * transaction back, so a rejected cancellation never changes seats or
 * leaves a half-cancelled booking, and a parallel double-cancel restores
 * seats exactly once.
 */
export async function cancelBooking(
  db: Db,
  input: CancelBookingInput,
): Promise<BookingRepresentation> {
  return db.transaction(async (tx) => {
    // Classify a cancellation that cannot apply: unknown booking, another
    // user's booking, or (otherwise) already cancelled. Always throws.
    const fail = async (): Promise<never> => {
      const [existing] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, input.bookingId))
        .limit(1);
      if (!existing) {
        throw new ApiError(404, "not_found", "Booking not found.");
      }
      const booking = existing as Booking;
      if (booking.userId !== input.userId) {
        throw new ApiError(
          403,
          "forbidden",
          "This booking belongs to another user.",
        );
      }
      throw new ApiError(
        409,
        "booking_already_cancelled",
        "This booking has already been cancelled.",
      );
    };

    const [updated] = await tx
      .update(bookings)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(bookings.id, input.bookingId),
          eq(bookings.userId, input.userId),
          eq(bookings.status, "confirmed"),
        ),
      )
      .returning();

    if (!updated) {
      await fail();
    }
    const booking = updated as Booking;

    // The event row must exist (the booking's foreign key guarantees it),
    // so zero restored rows means the event has started; throwing here
    // rolls back the cancellation above with it.
    const [restored] = await tx
      .update(events)
      .set({
        seatsAvailable: sql`${events.seatsAvailable} + ${booking.tickets}`,
      })
      .where(and(eq(events.id, booking.eventId), gt(events.startsAt, input.now)))
      .returning();

    if (!restored) {
      throw new ApiError(
        409,
        "event_already_started",
        "This event has already started.",
      );
    }

    return toBookingRepresentation(booking, restored as Event);
  });
}
