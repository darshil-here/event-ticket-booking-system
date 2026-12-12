export type NodeEnv = "development" | "test" | "production";

export interface AppConfig {
  databaseUrl: string;
  port: number;
  nodeEnv: NodeEnv;
  corsOrigins: string[];
}

const NODE_ENVS: readonly NodeEnv[] = ["development", "test", "production"];

/**
 * Validate core runtime configuration, failing fast at boot.
 * Error messages name the offending variable only — never its value —
 * so secrets cannot leak into logs or crash output.
 */
export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const problems: string[] = [];

  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    problems.push("DATABASE_URL is required");
  } else if (!isValidDatabaseUrl(databaseUrl)) {
    problems.push(
      "DATABASE_URL must be a postgresql URL with a host and database name",
    );
  }

  let port: number | undefined;
  const rawPort = env.PORT;
  if (!rawPort) {
    problems.push("PORT is required");
  } else if (!/^\d+$/.test(rawPort)) {
    problems.push("PORT must be an integer between 1 and 65535");
  } else {
    port = Number(rawPort);
    if (port < 1 || port > 65_535) {
      problems.push("PORT must be an integer between 1 and 65535");
    }
  }

  let nodeEnv: NodeEnv | undefined;
  const rawNodeEnv = env.NODE_ENV;
  if (!rawNodeEnv) {
    problems.push("NODE_ENV is required");
  } else if (!(NODE_ENVS as readonly string[]).includes(rawNodeEnv)) {
    problems.push(`NODE_ENV must be one of: ${NODE_ENVS.join(", ")}`);
  } else {
    nodeEnv = rawNodeEnv as NodeEnv;
  }

  let corsOrigins: string[] | undefined;
  const rawCorsOrigins = env.CORS_ORIGINS;
  if (!rawCorsOrigins) {
    problems.push("CORS_ORIGINS is required");
  } else {
    corsOrigins = parseCorsOrigins(rawCorsOrigins, problems);
  }

  if (problems.length > 0) {
    throw new Error(`Invalid backend configuration: ${problems.join("; ")}`);
  }

  return {
    databaseUrl: databaseUrl as string,
    port: port as number,
    nodeEnv: nodeEnv as NodeEnv,
    corsOrigins: corsOrigins as string[],
  };
}

function isValidDatabaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "postgresql:" || url.protocol === "postgres:") &&
      url.hostname.length > 0 &&
      url.pathname.length > 1
    );
  } catch {
    return false;
  }
}

function parseCorsOrigins(raw: string, problems: string[]): string[] | undefined {
  const origins = raw.split(",").map((entry) => entry.trim());
  const valid = origins.every((origin) => isValidOrigin(origin));
  if (!valid) {
    problems.push(
      "CORS_ORIGINS must be a comma-separated list of exact http(s) origins",
    );
    return undefined;
  }
  return origins;
}

function isValidOrigin(value: string): boolean {
  if (!value || value === "*") return false;
  try {
    const url = new URL(value);
    // The entry must be exactly an origin: no path, query, credentials,
    // or trailing slash beyond what URL.origin normalises away.
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.origin === value
    );
  } catch {
    return false;
  }
}
