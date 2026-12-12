import { Router, type RequestHandler } from "express";
import { requireAdmin } from "../auth/middleware.js";
import { isUniqueViolation, type Db } from "../auth/users.js";
import type { Clock } from "../clock.js";
import { ApiError } from "../errors.js";
import {
  findEventById,
  insertEvent,
  listUpcomingEvents,
  toEventRepresentation,
} from "./events.js";
import {
  parseCreateEventBody,
  parseEventId,
  parsePagination,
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
        data: rows.map(toEventRepresentation),
        page,
        limit,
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
      res.status(200).json(toEventRepresentation(row));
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
      res.status(201).json(toEventRepresentation(row));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
