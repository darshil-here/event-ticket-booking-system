import pino, { type Logger } from "pino";

export type { Logger };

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
      ],
      censor: "[Redacted]",
    },
  });
}
