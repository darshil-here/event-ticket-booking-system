import { Router, type RequestHandler } from "express";
import { type AuthenticatedRequest } from "../auth/middleware.js";
import type { Db } from "../auth/users.js";
import type { Clock } from "../clock.js";
import { ApiError } from "../errors.js";
import { cancelBooking, listMyBookings } from "./bookings.js";
import { parseBookingId, parseMyBookingsQuery } from "./validation.js";

export interface BookingsRouterDeps {
  db: Db;
  clock: Clock;
  requireAuth: RequestHandler;
}

function currentUserId(req: unknown): string {
  const userId = (req as AuthenticatedRequest).user?.id;
  if (!userId) {
    throw new ApiError(401, "unauthorized", "Invalid or expired access token.");
  }
  return userId;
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
      const userId = currentUserId(req);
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
      const userId = currentUserId(req);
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
