import { ApiError } from "../errors.js";
import type { BookingStatus } from "../db/schema.js";
import {
  collectPagination,
  isRecord,
  UUID_PATTERN,
  type FieldIssue,
} from "../events/validation.js";

const BOOKING_FIELDS: ReadonlySet<string> = new Set(["tickets"]);

export interface BookEventInput {
  tickets: number;
}

/**
 * Strictly parse a booking payload: exactly `{ tickets }`, a JSON integer
 * of at least 1. Strings, booleans, fractions, zero, negatives, missing
 * values, and unknown fields are all one 400 with per-field details.
 */
export function parseBookEventBody(body: unknown): BookEventInput {
  if (!isRecord(body)) {
    throw new ApiError(400, "validation_error", "Validation failed.", [
      { field: "body", message: "Request body must be a JSON object." },
    ]);
  }

  const issues: FieldIssue[] = [];

  for (const key of Object.keys(body)) {
    if (!BOOKING_FIELDS.has(key)) {
      issues.push({ field: key, message: "Unknown field." });
    }
  }

  let tickets: number | undefined;
  if (typeof body.tickets !== "number" || !Number.isInteger(body.tickets)) {
    issues.push({
      field: "tickets",
      message: "Tickets must be a whole number.",
    });
  } else if (body.tickets < 1) {
    issues.push({
      field: "tickets",
      message: "Tickets must be at least 1.",
    });
  } else {
    tickets = body.tickets;
  }

  if (issues.length > 0) {
    throw new ApiError(400, "validation_error", "Validation failed.", issues);
  }

  return { tickets: tickets as number };
}

const BOOKING_STATUSES: readonly BookingStatus[] = ["confirmed", "cancelled"];

export interface MyBookingsQuery {
  status?: BookingStatus;
  page: number;
  limit: number;
}

/**
 * Parse the My Bookings query: an optional single `status` of confirmed or
 * cancelled plus the standard page/limit. Every problem is collected under
 * one 400, mirroring the event search parsing; repeated params arrive as
 * arrays and are a 400, never silently first-value-wins.
 */
export function parseMyBookingsQuery(
  query: Record<string, unknown>,
): MyBookingsQuery {
  const issues: FieldIssue[] = [];

  let status: BookingStatus | undefined;
  if (query.status !== undefined) {
    if (typeof query.status !== "string") {
      issues.push({ field: "status", message: "Status must be a single value." });
    } else if (
      !(BOOKING_STATUSES as readonly string[]).includes(query.status)
    ) {
      issues.push({
        field: "status",
        message: "Status must be confirmed or cancelled.",
      });
    } else {
      status = query.status as BookingStatus;
    }
  }

  const { page, limit } = collectPagination(query, issues);

  if (issues.length > 0) {
    throw new ApiError(400, "validation_error", "Validation failed.", issues);
  }

  return { status, page, limit };
}

/**
 * Validate a route :id as a UUID before it reaches Postgres, so malformed
 * ids are a clean 400 instead of a database 22P02 surfacing as a 500.
 */
export function parseBookingId(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new ApiError(400, "validation_error", "Validation failed.", [
      { field: "id", message: "Booking id must be a valid UUID." },
    ]);
  }
  return value;
}
