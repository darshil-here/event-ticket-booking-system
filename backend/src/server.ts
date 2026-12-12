import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { createLogger } from "./logger.js";

// Local development reads backend/.env; deployed environments (Render)
// inject real environment variables, which always take precedence because
// loadEnvFile does not overwrite variables that are already set.
const localEnvPath = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(localEnvPath)) {
  process.loadEnvFile(localEnvPath);
}

function main(): void {
  const config = loadConfig(process.env);
  const logger = createLogger();
  const pool = createPool(config.databaseUrl);
  const app = createApp({ config, pool, logger });

  const server = app.listen(config.port, () => {
    logger.info(
      { port: config.port, nodeEnv: config.nodeEnv },
      "backend listening",
    );
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, "shutting down");
    server.close(() => {
      void pool.end().then(() => process.exit(0));
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

try {
  main();
} catch (error) {
  // loadConfig messages name variables only, never values, so this is safe.
  const message = error instanceof Error ? error.message : "unknown error";
  process.stderr.write(`Failed to start backend: ${message}\n`);
  process.exit(1);
}
