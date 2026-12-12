import type { Request, RequestHandler } from "express";
import { ApiError } from "../errors.js";
import {
  findUserById,
  toUserRepresentation,
  type Db,
  type UserRepresentation,
} from "./users.js";
import { verifyAccessToken } from "./tokens.js";

export type AuthenticatedUser = UserRepresentation;

/** Express request after requireAuth has loaded the current user. */
export type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

const UNAUTHORIZED_MESSAGE = "Invalid or expired access token.";

function unauthorized(): ApiError {
  return new ApiError(401, "unauthorized", UNAUTHORIZED_MESSAGE);
}

/**
 * The authenticated user's id for handlers that run after requireAuth, or
 * the standard 401 when the middleware did not populate the request.
 */
export function currentUserId(req: AuthenticatedRequest): string {
  const userId = req.user?.id;
  if (!userId) throw unauthorized();
  return userId;
}

export interface RequireAuthDeps {
  db: Db;
  jwtSecret: string;
}

/**
 * Verify the bearer token (HS256 pinned) and load the current user from
 * the database, authorising from the database role. A token whose user no
 * longer exists is rejected, so deleted users lose access immediately.
 */
export function createRequireAuth({ db, jwtSecret }: RequireAuthDeps): RequestHandler {
  return async (req, _res, next) => {
    try {
      const header = req.get("authorization");
      const match = header ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
      if (!match) throw unauthorized();

      let subject: string;
      try {
        subject = verifyAccessToken(match[1] as string, jwtSecret).subject;
      } catch {
        throw unauthorized();
      }

      const user = await findUserById(db, subject);
      if (!user) throw unauthorized();

      (req as AuthenticatedRequest).user = toUserRepresentation(user);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** The one admin-required rejection, shared by the gate and conditional admin checks. */
export function adminAccessRequired(): ApiError {
  return new ApiError(403, "forbidden", "Admin access is required.");
}

/** Admin-only gate; must run after requireAuth. The server is authoritative over any client guard. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  const user = (req as AuthenticatedRequest).user;
  if (!user) {
    next(unauthorized());
    return;
  }
  if (user.role !== "admin") {
    next(adminAccessRequired());
    return;
  }
  next();
};
