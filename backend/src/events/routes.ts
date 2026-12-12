import { Router, type RequestHandler } from "express";
import { requireAdmin } from "../auth/middleware.js";
import type { Db } from "../auth/users.js";
import type { Clock } from "../clock.js";
import { insertEvent, toEventRepresentation } from "./events.js";
import { parseCreateEventBody } from "./validation.js";

export interface EventsRouterDeps {
  db: Db;
  clock: Clock;
  requireAuth: RequestHandler;
}

export function createEventsRouter({ db, requireAuth }: EventsRouterDeps): Router {
  const router = Router();

  router.post("/", requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const input = parseCreateEventBody(req.body);
      const row = await insertEvent(db, input);
      res.status(201).json(toEventRepresentation(row));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
