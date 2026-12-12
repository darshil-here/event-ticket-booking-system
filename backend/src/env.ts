import { existsSync } from "node:fs";

/** Load a local .env file when present; existing variables always win. */
export function loadEnvFileIfExists(envPath: string): void {
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}
