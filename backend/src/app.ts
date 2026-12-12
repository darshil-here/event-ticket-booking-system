import cors from "cors";
import { drizzle } from "drizzle-orm/node-postgres";
import express, { type Express } from "express";
import helmet from "helmet";
import type { Pool } from "pg";
import { createRequireAuth } from "./auth/middleware.js";
import { PRODUCTION_HASH_COST } from "./auth/passwords.js";
import {
  AuthRateLimiter,
  DEFAULT_AUTH_RATE_LIMITS,
  type AuthRateLimits,
} from "./auth/rateLimit.js";
import { createAuthRouter } from "./auth/routes.js";
import { createBookingsRouter } from "./bookings/routes.js";
import { systemClock, type Clock } from "./clock.js";
import * as schema from "./db/schema.js";
import { createEventsRouter } from "./events/routes.js";
import type { AppConfig } from "./config.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { createHealthHandler } from "./health.js";
import { createLogger, type Logger } from "./logger.js";

export interface CreateAppOptions {
  config: AppConfig;
  pool: Pool;
  clock?: Clock;
  logger?: Logger;
  /** bcrypt cost; defaults to the production cost of 12. Tests inject a lower cost. */
  hashCost?: number;
  /** Per-IP auth rate limits; defaults to the production limits. Tests inject tiny limits. */
  rateLimits?: AuthRateLimits;
}

/**
 * Application factory seam: builds the Express app from injected
 * configuration, pool, clock, and logger without listening on a port,
 * so HTTP integration tests can drive it in-process via supertest.
 */
export function createApp({
  config,
  pool,
  clock = systemClock,
  logger,
  hashCost = PRODUCTION_HASH_COST,
  rateLimits = DEFAULT_AUTH_RATE_LIMITS,
}: CreateAppOptions): Express {
  const log: Logger =
    logger ?? createLogger(config.nodeEnv === "test" ? "silent" : "info");
  const app = express();

  // Exactly one reverse-proxy hop (Render) so client IPs are correct.
  app.set("trust proxy", 1);

  app.use(helmet());

  // Exact-origin allowlist, credentials disabled (bearer tokens, no cookies).
  // Registered before body parsing and routes so preflight is answered early.
  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: false,
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );

  app.use(express.json({ limit: "10kb" }));

  app.get("/health", createHealthHandler({ pool, clock, logger: log }));

  const db = drizzle(pool, { schema });
  const requireAuth = createRequireAuth({ db, jwtSecret: config.jwtSecret });
  app.use(
    "/api/auth",
    createAuthRouter({
      db,
      jwtSecret: config.jwtSecret,
      jwtExpiresInSeconds: config.jwtExpiresInSeconds,
      hashCost,
      rateLimiter: new AuthRateLimiter(rateLimits, clock),
      requireAuth,
    }),
  );

  app.use(
    "/api/bookings",
    createBookingsRouter({ db, clock, requireAuth }),
  );

  app.use(
    "/api/events",
    createEventsRouter({ db, clock, requireAuth }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler(log));

  return app;
}
