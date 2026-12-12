import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["user", "admin"]);

export type UserRole = (typeof userRoleEnum.enumValues)[number];

/**
 * Registered accounts. Emails are stored normalised (trimmed, lowercased)
 * by the application and enforced by a check constraint; the unique
 * constraint is the backstop that makes concurrent duplicate
 * registrations safe.
 */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    role: userRoleEnum("role").notNull().default("user"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("users_email_normalised", sql`${table.email} = lower(btrim(${table.email}))`),
  ],
);

export type User = typeof users.$inferSelect;

export const eventCategoryEnum = pgEnum("event_category", [
  "concert",
  "conference",
  "sports",
  "theatre",
  "other",
]);

export type EventCategory = (typeof eventCategoryEnum.enumValues)[number];

/**
 * Scheduled occurrences Users can book seats for. The EventCode is stored
 * normalised (trimmed, uppercased) by the application and enforced by a
 * check constraint; the unique constraint makes concurrent duplicate
 * creations safe. SeatsAvailable starts at Capacity and is later moved
 * only inside booking transactions (see ADR 0004).
 */
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventCode: text("event_code").notNull().unique(),
    name: text("name").notNull(),
    venue: text("venue").notNull(),
    category: eventCategoryEnum("category").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    pricePaise: integer("price_paise").notNull(),
    capacity: integer("capacity").notNull(),
    seatsAvailable: integer("seats_available").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      "events_event_code_normalised",
      sql`${table.eventCode} = upper(btrim(${table.eventCode}))`,
    ),
    check("events_capacity_non_negative", sql`${table.capacity} >= 0`),
    check("events_price_non_negative", sql`${table.pricePaise} >= 0`),
    check(
      "events_seats_available_in_range",
      sql`${table.seatsAvailable} >= 0 AND ${table.seatsAvailable} <= ${table.capacity}`,
    ),
    index("events_starts_at_idx").on(table.startsAt),
  ],
);

export type Event = typeof events.$inferSelect;
