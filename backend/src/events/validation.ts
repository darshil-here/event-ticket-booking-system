import { ApiError } from "../errors.js";
import type { EventCategory } from "../db/schema.js";

export interface FieldIssue {
  field: string;
  message: string;
}

const CATEGORIES: readonly EventCategory[] = [
  "concert",
  "conference",
  "sports",
  "theatre",
  "other",
];

function validationError(issues: FieldIssue[]): ApiError {
  return new ApiError(400, "validation_error", "Validation failed.", issues);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Normalise an EventCode for storage and lookup: trim, then lowercase. */
export function normalizeEventCode(code: string): string {
  return code.trim().toLowerCase();
}

export interface CreateEventInput {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: Date;
  pricePaise: number;
  capacity: number;
}

/**
 * Parse an event-creation payload into typed input with strings trimmed
 * or normalised. Every problem found is collected under one 400 response.
 */
export function parseCreateEventBody(body: unknown): CreateEventInput {
  if (!isRecord(body)) {
    throw validationError([
      { field: "body", message: "Request body must be a JSON object." },
    ]);
  }

  const issues: FieldIssue[] = [];

  let code: string | undefined;
  if (typeof body.code !== "string") {
    issues.push({ field: "code", message: "Event code is required." });
  } else {
    code = normalizeEventCode(body.code);
  }

  let name: string | undefined;
  if (typeof body.name !== "string") {
    issues.push({ field: "name", message: "Name is required." });
  } else {
    name = body.name.trim();
  }

  let venue: string | undefined;
  if (typeof body.venue !== "string") {
    issues.push({ field: "venue", message: "Venue is required." });
  } else {
    venue = body.venue.trim();
  }

  let category: EventCategory | undefined;
  if (typeof body.category !== "string") {
    issues.push({ field: "category", message: "Category is required." });
  } else if (!(CATEGORIES as readonly string[]).includes(body.category)) {
    issues.push({
      field: "category",
      message: `Category must be one of: ${CATEGORIES.join(", ")}.`,
    });
  } else {
    category = body.category as EventCategory;
  }

  let startsAt: Date | undefined;
  if (typeof body.startsAt !== "string") {
    issues.push({ field: "startsAt", message: "Start time is required." });
  } else {
    const parsed = new Date(body.startsAt);
    if (Number.isNaN(parsed.getTime())) {
      issues.push({
        field: "startsAt",
        message: "Start time must be a valid date and time.",
      });
    } else {
      startsAt = parsed;
    }
  }

  let pricePaise: number | undefined;
  if (typeof body.pricePaise !== "number" || !Number.isInteger(body.pricePaise)) {
    issues.push({
      field: "pricePaise",
      message: "Price must be a whole number of paise.",
    });
  } else {
    pricePaise = body.pricePaise;
  }

  let capacity: number | undefined;
  if (typeof body.capacity !== "number" || !Number.isInteger(body.capacity)) {
    issues.push({
      field: "capacity",
      message: "Capacity must be a whole number.",
    });
  } else {
    capacity = body.capacity;
  }

  if (issues.length > 0) {
    throw validationError(issues);
  }

  return {
    code: code as string,
    name: name as string,
    venue: venue as string,
    category: category as EventCategory,
    startsAt: startsAt as Date,
    pricePaise: pricePaise as number,
    capacity: capacity as number,
  };
}
