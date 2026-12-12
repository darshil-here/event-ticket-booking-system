import { events, type Event, type EventCategory } from "../db/schema.js";
import type { Db } from "../auth/users.js";
import type { CreateEventInput } from "./validation.js";

export interface EventRepresentation {
  id: string;
  code: string;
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
    code: row.code,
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

/** Create an event with every seat initially available. */
export async function insertEvent(db: Db, input: CreateEventInput): Promise<Event> {
  const [row] = await db
    .insert(events)
    .values({ ...input, seatsAvailable: input.capacity })
    .returning();
  return row as Event;
}
