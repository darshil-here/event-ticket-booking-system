import type { RequestHandler } from "express";
import type { Pool } from "pg";
import type { Clock } from "./clock.js";
import { errorLogFields, type Logger } from "./logger.js";

export interface HealthDeps {
  pool: Pick<Pool, "query">;
  clock: Clock;
  logger: Logger;
}

/**
 * Unauthenticated liveness/readiness probe: `SELECT 1` against the real
 * database. The degraded response reveals no configuration.
 */
export function createHealthHandler({ pool, clock, logger }: HealthDeps): RequestHandler {
  return async (_req, res) => {
    const timestamp = clock.now().toISOString();
    try {
      await pool.query("SELECT 1");
      res.status(200).json({ status: "ok", database: "ok", timestamp });
    } catch (err) {
      logger.error(
        errorLogFields(err),
        "health check failed: database SELECT 1 failed",
      );
      res.status(503).json({ status: "degraded", database: "error", timestamp });
    }
  };
}
