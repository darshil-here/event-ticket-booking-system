import { Router, type RequestHandler } from "express";
import {
  currentUserId,
  type AuthenticatedRequest,
} from "../auth/middleware.js";
import type { Db } from "../auth/users.js";
import type { Clock } from "../clock.js";
import { cancelBooking, listMyBookings } from "./bookings.js";
import { parseBookingId, parseMyBookingsQuery } from "./validation.js";

export interface BookingsRouterDeps {
  db: Db;
  clock: Clock;
  requireAuth: RequestHandler;
}

export function createBookingsRouter({
  db,
  clock,
  requireAuth,
}: BookingsRouterDeps): Router {
  const router = Router();

  router.get("/me", requireAuth, async (req, res, next) => {
    try {
      const query = parseMyBookingsQuery(
        req.query as Record<string, unknown>,
      );
      const userId = currentUserId(req as AuthenticatedRequest);
      const { bookings, total } = await listMyBookings(db, { userId, ...query });
      res.status(200).json({
        data: bookings,
        page: query.page,
        limit: query.limit,
        total,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/:id/cancel", requireAuth, async (req, res, next) => {
    try {
      const id = parseBookingId(req.params.id);
      const userId = currentUserId(req as AuthenticatedRequest);
      const booking = await cancelBooking(db, {
        userId,
        bookingId: id,
        now: clock.now(),
      });
      res.status(200).json(booking);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
