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

const EVENT_FIELDS: ReadonlySet<string> = new Set([
  "eventCode",
  "name",
  "venue",
  "category",
  "startsAt",
  "pricePaise",
  "capacity",
]);

/** Editable fields for a full-replacement update: seat fields are never accepted here. */
const UPDATE_EVENT_FIELDS: ReadonlySet<string> = new Set([
  "eventCode",
  "name",
  "venue",
  "category",
  "startsAt",
  "pricePaise",
]);

const NAME_MAX_LENGTH = 200;
const VENUE_MAX_LENGTH = 200;
const EVENT_CODE_MAX_LENGTH = 64;
const EVENT_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]*$/;
export const INT4_MAX = 2147483647;
// ISO-8601 instant with an explicit zone: YYYY-MM-DDTHH:mm[:ss[.sss]](Z|±HH:mm).
// Capturing groups: year, month, day, hour, minute, second (optional).
const ISO_INSTANT_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function validationError(issues: FieldIssue[]): ApiError {
  return new ApiError(400, "validation_error", "Validation failed.", issues);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Parse a zoned ISO-8601 instant, or null when it is not one. JS `Date`
 * silently rolls calendar-overflow components forward (February 30
 * becomes March 2), so the calendar and clock components are validated
 * here instead of trusting the parser.
 */
function parseZonedInstant(value: string): Date | null {
  const match = ISO_INSTANT_PATTERN.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);

  if (month < 1 || month > 12) return null;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ][month - 1] as number;
  if (day < 1 || day > daysInMonth) return null;
  if (minute > 59 || second > 60) return null;
  // 24:00 is the ISO end-of-day midnight; anything past it is overflow.
  if (hour > 24 || (hour === 24 && (minute !== 0 || second !== 0))) return null;

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Normalise an EventCode for storage and lookup: trim, then uppercase. */
export function normalizeEventCode(eventCode: string): string {
  return eventCode.trim().toUpperCase();
}

export interface CreateEventInput {
  eventCode: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: Date;
  pricePaise: number;
  capacity: number;
}

export interface UpdateEventInput {
  eventCode: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: Date;
  pricePaise: number;
}

export interface ParseCreateEventBodyOptions {
  /** Current instant from the injected clock; startsAt must be after it. */
  now: Date;
}

interface ParseEventBodyOptions extends ParseCreateEventBodyOptions {
  allowedFields: ReadonlySet<string>;
  requireCapacity: boolean;
}

/**
 * Strictly parse an event payload: exactly the allowed fields, strings
 * trimmed or normalised, every problem collected under one 400. Creation
 * additionally requires `capacity`; full-replacement update rejects
 * every seat field, so seats only ever change through add-seats.
 */
function parseEventBody(
  body: unknown,
  { now, allowedFields, requireCapacity }: ParseEventBodyOptions,
): CreateEventInput {
  if (!isRecord(body)) {
    throw validationError([
      { field: "body", message: "Request body must be a JSON object." },
    ]);
  }

  const issues: FieldIssue[] = [];

  for (const key of Object.keys(body)) {
    if (!allowedFields.has(key)) {
      issues.push({ field: key, message: "Unknown field." });
    }
  }

  let eventCode: string | undefined;
  if (typeof body.eventCode !== "string") {
    issues.push({ field: "eventCode", message: "Event code is required." });
  } else {
    const normalized = normalizeEventCode(body.eventCode);
    if (
      normalized.length === 0 ||
      normalized.length > EVENT_CODE_MAX_LENGTH ||
      !EVENT_CODE_PATTERN.test(normalized)
    ) {
      issues.push({
        field: "eventCode",
        message:
          "Event code must be 1-64 characters of letters, digits, hyphens, or underscores, starting with a letter or digit.",
      });
    } else {
      eventCode = normalized;
    }
  }

  let name: string | undefined;
  if (typeof body.name !== "string") {
    issues.push({ field: "name", message: "Name is required." });
  } else {
    const trimmed = body.name.trim();
    if (trimmed.length === 0) {
      issues.push({ field: "name", message: "Name must not be empty." });
    } else if (trimmed.length > NAME_MAX_LENGTH) {
      issues.push({
        field: "name",
        message: `Name must be at most ${NAME_MAX_LENGTH} characters.`,
      });
    } else {
      name = trimmed;
    }
  }

  let venue: string | undefined;
  if (typeof body.venue !== "string") {
    issues.push({ field: "venue", message: "Venue is required." });
  } else {
    const trimmed = body.venue.trim();
    if (trimmed.length === 0) {
      issues.push({ field: "venue", message: "Venue must not be empty." });
    } else if (trimmed.length > VENUE_MAX_LENGTH) {
      issues.push({
        field: "venue",
        message: `Venue must be at most ${VENUE_MAX_LENGTH} characters.`,
      });
    } else {
      venue = trimmed;
    }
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
    const value = body.startsAt.trim();
    const parsed = parseZonedInstant(value);
    if (parsed === null) {
      issues.push({
        field: "startsAt",
        message: "Start time must be an ISO 8601 date and time with a timezone.",
      });
    } else if (parsed.getTime() <= now.getTime()) {
      issues.push({
        field: "startsAt",
        message: "Start time must be in the future.",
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
  } else if (body.pricePaise < 0 || body.pricePaise > INT4_MAX) {
    issues.push({
      field: "pricePaise",
      message: `Price must be between 0 and ${INT4_MAX} paise.`,
    });
  } else {
    pricePaise = body.pricePaise;
  }

  let capacity: number | undefined;
  if (requireCapacity) {
    if (typeof body.capacity !== "number" || !Number.isInteger(body.capacity)) {
      issues.push({
        field: "capacity",
        message: "Capacity must be a whole number.",
      });
    } else if (body.capacity < 0 || body.capacity > INT4_MAX) {
      issues.push({
        field: "capacity",
        message: `Capacity must be between 0 and ${INT4_MAX}.`,
      });
    } else {
      capacity = body.capacity;
    }
  }

  if (issues.length > 0) {
    throw validationError(issues);
  }

  return {
    eventCode: eventCode as string,
    name: name as string,
    venue: venue as string,
    category: category as EventCategory,
    startsAt: startsAt as Date,
    pricePaise: pricePaise as number,
    capacity: capacity as number,
  };
}

/** Strictly parse an event-creation payload, capacity required. */
export function parseCreateEventBody(
  body: unknown,
  { now }: ParseCreateEventBodyOptions,
): CreateEventInput {
  return parseEventBody(body, {
    now,
    allowedFields: EVENT_FIELDS,
    requireCapacity: true,
  });
}

/**
 * Strictly parse a full-replacement update payload: the editable fields
 * with the same validation as creation. Seat fields (`capacity`,
 * `seatsAvailable`) and any other unknown field are rejected.
 */
export function parseUpdateEventBody(
  body: unknown,
  { now }: ParseCreateEventBodyOptions,
): UpdateEventInput {
  const parsed = parseEventBody(body, {
    now,
    allowedFields: UPDATE_EVENT_FIELDS,
    requireCapacity: false,
  });
  return {
    eventCode: parsed.eventCode,
    name: parsed.name,
    venue: parsed.venue,
    category: parsed.category,
    startsAt: parsed.startsAt,
    pricePaise: parsed.pricePaise,
  };
}

const ADD_SEATS_FIELDS: ReadonlySet<string> = new Set(["seats"]);

export interface AddSeatsInput {
  seats: number;
}

/**
 * Strictly parse an add-seats payload: exactly `{ seats }`, a JSON
 * integer of at least 1 within the seats column range. Strings,
 * booleans, fractions, zero, negatives, missing values, and unknown
 * fields are all one 400 with per-field details.
 */
export function parseAddSeatsBody(body: unknown): AddSeatsInput {
  if (!isRecord(body)) {
    throw validationError([
      { field: "body", message: "Request body must be a JSON object." },
    ]);
  }

  const issues: FieldIssue[] = [];

  for (const key of Object.keys(body)) {
    if (!ADD_SEATS_FIELDS.has(key)) {
      issues.push({ field: key, message: "Unknown field." });
    }
  }

  let seats: number | undefined;
  if (typeof body.seats !== "number" || !Number.isInteger(body.seats)) {
    issues.push({
      field: "seats",
      message: "Seats must be a whole number.",
    });
  } else if (body.seats < 1) {
    issues.push({
      field: "seats",
      message: "Seats must be at least 1.",
    });
  } else if (body.seats > INT4_MAX) {
    issues.push({
      field: "seats",
      message: `Seats must be at most ${INT4_MAX}.`,
    });
  } else {
    seats = body.seats;
  }

  if (issues.length > 0) {
    throw validationError(issues);
  }

  return { seats: seats as number };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validate a route :id as a UUID before it reaches Postgres, so malformed
 * ids are a clean 400 instead of a database 22P02 surfacing as a 500.
 * The label names the resource in the 400 message ("Event", "Booking").
 */
export function parseUuidId(value: unknown, label: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw validationError([
      { field: "id", message: `${label} id must be a valid UUID.` },
    ]);
  }
  return value;
}

export function parseEventId(value: unknown): string {
  return parseUuidId(value, "Event");
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export interface Pagination {
  page: number;
  limit: number;
}

function parsePositiveCount(
  value: unknown,
  field: "page" | "limit",
  message: string,
  issues: FieldIssue[],
): number | undefined {
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    issues.push({ field, message });
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    issues.push({ field, message });
    return undefined;
  }
  return parsed;
}

/**
 * Collect page/limit issues into `issues` (defaults 1/20, limit at most
 * 100), so search parsing can report pagination problems alongside the
 * filter problems in a single 400. Anything present but not a positive
 * whole number — including repeated params, which arrive as arrays — is
 * a 400 naming the offending field.
 */
export function collectPagination(
  query: Record<string, unknown>,
  issues: FieldIssue[],
): Pagination {
  let page = DEFAULT_PAGE;
  if (query.page !== undefined) {
    page =
      parsePositiveCount(
        query.page,
        "page",
        "Page must be a positive whole number.",
        issues,
      ) ?? page;
  }

  let limit = DEFAULT_LIMIT;
  if (query.limit !== undefined) {
    const parsedLimit = parsePositiveCount(
      query.limit,
      "limit",
      `Limit must be a whole number between 1 and ${MAX_LIMIT}.`,
      issues,
    );
    if (parsedLimit !== undefined && parsedLimit > MAX_LIMIT) {
      issues.push({
        field: "limit",
        message: `Limit must be a whole number between 1 and ${MAX_LIMIT}.`,
      });
    } else if (parsedLimit !== undefined) {
      limit = parsedLimit;
    }
  }

  return { page, limit };
}

/**
 * Parse page/limit query params (defaults 1/20, limit at most 100).
 * Anything present but not a positive whole number — including repeated
 * params, which arrive as arrays — is a 400 naming the offending field.
 */
export function parsePagination(query: Record<string, unknown>): Pagination {
  const issues: FieldIssue[] = [];
  const pagination = collectPagination(query, issues);

  if (issues.length > 0) {
    throw validationError(issues);
  }

  return pagination;
}

export type EventSortDirection = "asc" | "desc";

export interface EventSearchQuery {
  name?: string;
  venue?: string;
  category?: EventCategory;
  from?: Date;
  to?: Date;
  minPricePaise?: number;
  maxPricePaise?: number;
  page: number;
  limit: number;
  sort: EventSortDirection;
  includePast: boolean;
}

/**
 * Read one query param as a single string. Repeated params arrive as
 * arrays (and bracket params as objects); those are a 400, never silently
 * first-value-wins.
 */
function singleQueryValue(
  query: Record<string, unknown>,
  field: string,
  label: string,
  issues: FieldIssue[],
): string | undefined {
  const value = query[field];
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    issues.push({ field, message: `${label} must be a single value.` });
    return undefined;
  }
  return value;
}

function parseSearchInstant(
  value: string | undefined,
  field: "from" | "to",
  label: string,
  issues: FieldIssue[],
): Date | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  const parsed = parseZonedInstant(trimmed);
  if (parsed === null) {
    issues.push({
      field,
      message: `${label} must be an ISO 8601 date and time with a timezone.`,
    });
    return undefined;
  }
  return parsed;
}

function parseSearchPrice(
  value: string | undefined,
  field: "minPricePaise" | "maxPricePaise",
  label: string,
  issues: FieldIssue[],
): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    issues.push({ field, message: `${label} must be a whole number of paise.` });
    return undefined;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > INT4_MAX) {
    issues.push({
      field,
      message: `${label} must be between 0 and ${INT4_MAX} paise.`,
    });
    return undefined;
  }
  return parsed;
}

/**
 * Parse the search query: conjunctive name/venue substring, category,
 * inclusive date and price bounds, pagination, sort direction, and
 * includePast. Every problem is collected under one 400. Blank name or
 * venue means no filter; unknown parameters are ignored (as in the
 * catalogue list). Date bounds must be zoned ISO-8601 instants, like
 * `startsAt`.
 */
export function parseEventSearchQuery(
  query: Record<string, unknown>,
): EventSearchQuery {
  const issues: FieldIssue[] = [];

  const nameValue = singleQueryValue(query, "name", "Name", issues);
  const name = nameValue?.trim() ? nameValue.trim() : undefined;

  const venueValue = singleQueryValue(query, "venue", "Venue", issues);
  const venue = venueValue?.trim() ? venueValue.trim() : undefined;

  let category: EventCategory | undefined;
  const categoryValue = singleQueryValue(query, "category", "Category", issues);
  if (categoryValue !== undefined) {
    if (!(CATEGORIES as readonly string[]).includes(categoryValue)) {
      issues.push({
        field: "category",
        message: `Category must be one of: ${CATEGORIES.join(", ")}.`,
      });
    } else {
      category = categoryValue as EventCategory;
    }
  }

  const from = parseSearchInstant(
    singleQueryValue(query, "from", "From", issues),
    "from",
    "From",
    issues,
  );
  const to = parseSearchInstant(
    singleQueryValue(query, "to", "To", issues),
    "to",
    "To",
    issues,
  );
  if (from !== undefined && to !== undefined && from.getTime() > to.getTime()) {
    issues.push({ field: "to", message: "To must be on or after from." });
  }

  const minPricePaise = parseSearchPrice(
    singleQueryValue(query, "minPricePaise", "Min price", issues),
    "minPricePaise",
    "Min price",
    issues,
  );
  const maxPricePaise = parseSearchPrice(
    singleQueryValue(query, "maxPricePaise", "Max price", issues),
    "maxPricePaise",
    "Max price",
    issues,
  );
  if (
    minPricePaise !== undefined &&
    maxPricePaise !== undefined &&
    minPricePaise > maxPricePaise
  ) {
    issues.push({
      field: "maxPricePaise",
      message: "Max price must be on or after min price.",
    });
  }

  const { page, limit } = collectPagination(query, issues);

  let sort: EventSortDirection = "asc";
  const sortValue = singleQueryValue(query, "sort", "Sort", issues);
  if (sortValue !== undefined) {
    if (sortValue === "asc" || sortValue === "desc") {
      sort = sortValue;
    } else {
      issues.push({ field: "sort", message: "Sort must be asc or desc." });
    }
  }

  let includePast = false;
  const includePastValue = singleQueryValue(
    query,
    "includePast",
    "includePast",
    issues,
  );
  if (includePastValue !== undefined) {
    if (includePastValue === "true") {
      includePast = true;
    } else if (includePastValue !== "false") {
      issues.push({
        field: "includePast",
        message: "includePast must be true or false.",
      });
    }
  }

  if (issues.length > 0) {
    throw validationError(issues);
  }

  return {
    name,
    venue,
    category,
    from,
    to,
    minPricePaise,
    maxPricePaise,
    page,
    limit,
    sort,
    includePast,
  };
}
