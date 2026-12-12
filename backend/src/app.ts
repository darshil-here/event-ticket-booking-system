import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { Pool } from "pg";
import { systemClock, type Clock } from "./clock.js";
import type { AppConfig } from "./config.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { createHealthHandler } from "./health.js";
import { createLogger, type Logger } from "./logger.js";

export interface CreateAppOptions {
  config: AppConfig;
  pool: Pick<Pool, "query">;
  clock?: Clock;
  logger?: Logger;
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

  app.use(notFoundHandler);
  app.use(errorHandler(log));

  return app;
}
