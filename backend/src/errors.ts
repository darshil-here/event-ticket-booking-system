import type { ErrorRequestHandler, RequestHandler, Response } from "express";
import { errorLogFields, type Logger } from "./logger.js";

/**
 * The one standard error envelope used by every failure response:
 * `{ error: { code, message, details? } }`. Stack traces, request bodies,
 * and configuration never appear in it.
 */
export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface SendErrorOptions {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

export function sendError(res: Response, options: SendErrorOptions): void {
  const { status, code, message, details } = options;
  const envelope: ErrorEnvelope = { error: { code, message } };
  if (details !== undefined) envelope.error.details = details;
  res.status(status).json(envelope);
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  sendError(res, {
    status: 404,
    code: "not_found",
    message: "The requested resource was not found.",
  });
};

interface BodyParserError extends Error {
  status?: number;
  type?: string;
}

/**
 * Maps body-parsing failures and unexpected errors onto the envelope.
 * Client errors are logged without the underlying error object, which for
 * malformed JSON carries the raw request body.
 */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, _req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    if (err instanceof ApiError) {
      if (err.status >= 500) {
        logger.error(errorLogFields(err), "request failed");
      } else {
        logger.warn({ status: err.status, code: err.code }, "request rejected");
      }
      sendError(res, {
        status: err.status,
        code: err.code,
        message: err.message,
        details: err.details,
      });
      return;
    }

    const bodyError = err as BodyParserError;

    if (bodyError.type === "entity.too.large" || bodyError.status === 413) {
      logger.warn({ status: 413, code: "payload_too_large" }, "request rejected");
      sendError(res, {
        status: 413,
        code: "payload_too_large",
        message: "Request body is too large.",
      });
      return;
    }

    if (bodyError.type === "entity.parse.failed" || err instanceof SyntaxError) {
      logger.warn({ status: 400, code: "malformed_json" }, "request rejected");
      sendError(res, {
        status: 400,
        code: "malformed_json",
        message: "Request body is not valid JSON.",
      });
      return;
    }

    logger.error(errorLogFields(err), "request failed");
    sendError(res, {
      status: 500,
      code: "internal_error",
      message: "Internal server error.",
    });
  };
}
