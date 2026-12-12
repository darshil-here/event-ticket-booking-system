import pino, { type Logger } from "pino";

export type { Logger };

/**
 * Safe fields for logging a caught error. Deliberately excludes the
 * message and stack, which can embed connection details; call sites log
 * these fields instead of the raw error object.
 */
export function errorLogFields(err: unknown): {
  errName: string;
  errCode?: string;
} {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    return {
      errName: err.name,
      ...(typeof code === "string" ? { errCode: code } : {}),
    };
  }
  return { errName: "UnknownError" };
}

/**
 * Structured JSON logger. Redaction is defence in depth: the app never
 * logs request bodies, tokens, or passwords in the first place.
 */
export function createLogger(level = "info"): Logger {
  return pino({
    level,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "password",
        "*.password",
        "token",
        "*.token",
        "accessToken",
        "*.accessToken",
        "body",
        "*.body",
        "err.message",
        "err.stack",
      ],
      censor: "[Redacted]",
    },
  });
}
