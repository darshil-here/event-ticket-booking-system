import { Router, type RequestHandler } from "express";
import {
  adminAccessRequired,
  currentUserId,
  requireAdmin,
  type AuthenticatedRequest,
} from "../auth/middleware.js";
import { isUniqueViolation, type Db } from "../auth/users.js";
import { bookEventSeats, toBookingRepresentation } from "../bookings/bookings.js";
import { parseBookEventBody } from "../bookings/validation.js";
import type { Clock } from "../clock.js";
import { ApiError } from "../errors.js";
import {
  addSeatsToEvent,
  deleteEvent,
  findEventById,
  insertEvent,
  listUpcomingEvents,
  replaceEvent,
  searchEvents,
  toEventRepresentation,
} from "./events.js";
import {
  parseAddSeatsBody,
  parseCreateEventBody,
  parseEventId,
  parseEventSearchQuery,
  parsePagination,
  parseUpdateEventBody,
} from "./validation.js";

export interface EventsRouterDeps {
  db: Db;
  clock: Clock;
  requireAuth: RequestHandler;
}

export function createEventsRouter({
  db,
  clock,
  requireAuth,
}: EventsRouterDeps): Router {
  const router = Router();

  router.get("/", requireAuth, async (req, res, next) => {
    try {
      const { page, limit } = parsePagination(
        req.query as Record<string, unknown>,
      );
      const { events: rows, total } = await listUpcomingEvents(db, {
        now: clock.now(),
        page,
        limit,
      });
      res.status(200).json({
        data: rows.map((row) =>
          toEventRepresentation(row.event, row.hasBookings),
        ),
        page,
        limit,
        total,
      });
    } catch (err) {
      next(err);
    }
  });

  // Registered before /:id so "search" is never captured as an event id.
  router.get("/search", requireAuth, async (req, res, next) => {
    try {
      const search = parseEventSearchQuery(
        req.query as Record<string, unknown>,
      );
      if (
        search.includePast &&
        (req as AuthenticatedRequest).user?.role !== "admin"
      ) {
        throw adminAccessRequired();
      }
      const { events: rows, total } = await searchEvents(db, {
        now: clock.now(),
        ...search,
      });
      res.status(200).json({
        data: rows.map((row) =>
          toEventRepresentation(row.event, row.hasBookings),
        ),
        page: search.page,
        limit: search.limit,
        total,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", requireAuth, async (req, res, next) => {
    try {
      const id = parseEventId(req.params.id);
      const row = await findEventById(db, id);
      if (!row) {
        throw new ApiError(404, "not_found", "Event not found.");
      }
      res.status(200).json(toEventRepresentation(row.event, row.hasBookings));
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/book", requireAuth, async (req, res, next) => {
    try {
      const id = parseEventId(req.params.id);
      const { tickets } = parseBookEventBody(req.body);
      const userId = currentUserId(req as AuthenticatedRequest);
      const { booking, event } = await bookEventSeats(db, {
        userId,
        eventId: id,
        tickets,
        now: clock.now(),
      });
      res.status(201).json(toBookingRepresentation(booking, event));
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const input = parseCreateEventBody(req.body, { now: clock.now() });
      let row;
      try {
        row = await insertEvent(db, input);
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ApiError(
            409,
            "event_code_already_exists",
            "An event with this code already exists.",
          );
        }
        throw err;
      }
      res.status(201).json(toEventRepresentation(row, false));
    } catch (err) {
      next(err);
    }
  });

  router.put("/:id", requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = parseEventId(req.params.id);
      const now = clock.now();
      // Validation runs before the started check in replaceEvent (as on
      // the booking route): a payload whose own startsAt is not future
      // is a 400, while an otherwise-valid edit to a started event is 409.
      const input = parseUpdateEventBody(req.body, { now });
      let row;
      try {
        row = await replaceEvent(db, {
          eventId: id,
          input,
          now,
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ApiError(
            409,
            "event_code_already_exists",
            "An event with this code already exists.",
          );
        }
        throw err;
      }
      res
        .status(200)
        .json(toEventRepresentation(row.event, row.hasBookings));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/:id/add-seats",
    requireAuth,
    requireAdmin,
    async (req, res, next) => {
      try {
        const id = parseEventId(req.params.id);
        const { seats } = parseAddSeatsBody(req.body);
        const row = await addSeatsToEvent(db, {
          eventId: id,
          seats,
          now: clock.now(),
        });
        res
          .status(200)
          .json(toEventRepresentation(row.event, row.hasBookings));
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete("/:id", requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const id = parseEventId(req.params.id);
      await deleteEvent(db, id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
