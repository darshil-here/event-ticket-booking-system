import { ApiError } from "../errors.js";
import type { FieldIssue } from "../events/validation.js";

const BOOKING_FIELDS: ReadonlySet<string> = new Set(["tickets"]);
const INT4_MAX = 2147483647;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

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
  } else if (body.tickets < 1 || body.tickets > INT4_MAX) {
    issues.push({
      field: "tickets",
      message: `Tickets must be between 1 and ${INT4_MAX}.`,
    });
  } else {
    tickets = body.tickets;
  }

  if (issues.length > 0) {
    throw new ApiError(400, "validation_error", "Validation failed.", issues);
  }

  return { tickets: tickets as number };
}
