import { Router, type Request, type RequestHandler, type Response } from "express";
import { ApiError, sendError } from "../errors.js";
import type { AuthenticatedRequest } from "./middleware.js";
import { getDummyHash, hashPassword, verifyPassword } from "./passwords.js";
import type { AuthRateLimiter } from "./rateLimit.js";
import { signAccessToken } from "./tokens.js";
import {
  findUserByEmail,
  insertUser,
  isUniqueViolation,
  toUserRepresentation,
  type Db,
} from "./users.js";
import { utf8ByteLength, parseAuthBody } from "./validation.js";

export interface AuthRouterDeps {
  db: Db;
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  hashCost: number;
  rateLimiter: AuthRateLimiter;
  requireAuth: RequestHandler;
}

const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password.";

function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

function sendTooManyAttempts(res: Response, retryAfterSeconds: number): void {
  res.set("Retry-After", String(retryAfterSeconds));
  sendError(res, {
    status: 429,
    code: "too_many_attempts",
    message: "Too many attempts. Please try again later.",
  });
}

export function createAuthRouter({
  db,
  jwtSecret,
  jwtExpiresInSeconds,
  hashCost,
  rateLimiter,
  requireAuth,
}: AuthRouterDeps): Router {
  const router = Router();

  router.post("/register", async (req, res, next) => {
    try {
      const ip = clientIp(req);
      const decision = rateLimiter.checkAndRecordRegister(ip);
      if (!decision.allowed) {
        sendTooManyAttempts(res, decision.retryAfterSeconds);
        return;
      }

      const { email, password } = parseAuthBody(req.body, {
        enforcePasswordPolicy: true,
      });
      const passwordHash = await hashPassword(password, hashCost);

      let user;
      try {
        // Registration always creates a regular user; any supplied role was
        // already rejected as an unknown field by the strict parser.
        user = await insertUser(db, { email, passwordHash, role: "user" });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ApiError(
            409,
            "email_already_registered",
            "A user with this email already exists.",
          );
        }
        throw err;
      }

      const accessToken = signAccessToken(user, {
        secret: jwtSecret,
        expiresInSeconds: jwtExpiresInSeconds,
      });
      res.status(201).json({ accessToken, user: toUserRepresentation(user) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/login", async (req, res, next) => {
    try {
      const ip = clientIp(req);
      const decision = rateLimiter.checkLogin(ip);
      if (!decision.allowed) {
        sendTooManyAttempts(res, decision.retryAfterSeconds);
        return;
      }

      const { email, password } = parseAuthBody(req.body, {
        enforcePasswordPolicy: false,
        validateEmailShape: false,
      });

      const user = await findUserByEmail(db, email);
      let valid = false;
      if (utf8ByteLength(password) <= 72) {
        // Compare against a dummy hash for unknown accounts so the response
        // time does not reveal whether the email is registered.
        const hash = user ? user.passwordHash : await getDummyHash(hashCost);
        valid = await verifyPassword(password, hash);
      }

      if (!user || !valid) {
        rateLimiter.recordLoginFailure(ip);
        throw new ApiError(401, "invalid_credentials", INVALID_CREDENTIALS_MESSAGE);
      }

      const accessToken = signAccessToken(user, {
        secret: jwtSecret,
        expiresInSeconds: jwtExpiresInSeconds,
      });
      res.status(200).json({ accessToken, user: toUserRepresentation(user) });
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", requireAuth, (req, res) => {
    res.status(200).json((req as AuthenticatedRequest).user);
  });

  return router;
}
