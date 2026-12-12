import { and, eq, gte, gt, sql } from "drizzle-orm";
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
