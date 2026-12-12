import { ApiError } from "../errors.js";

export interface FieldIssue {
  field: string;
  message: string;
}

export interface AuthCredentials {
  email: string;
  password: string;
}

const EMAIL_MAX_LENGTH = 254;
const LOCAL_MAX_LENGTH = 64;
const LABEL_MAX_LENGTH = 63;
const PASSWORD_MIN_BYTES = 8;
const PASSWORD_MAX_BYTES = 72;

/** Normalise an email for storage and lookup: trim, then lowercase. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(normalizedEmail: string): boolean {
  if (!normalizedEmail || normalizedEmail.length > EMAIL_MAX_LENGTH) {
    return false;
  }
  if (/\s/.test(normalizedEmail)) return false;

  const parts = normalizedEmail.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts as [string, string];

  if (local.length === 0 || local.length > LOCAL_MAX_LENGTH) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return false;
  }

  const labels = domain.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (label.length === 0 || label.length > LABEL_MAX_LENGTH) return false;
    if (!/^[a-z0-9-]+$/.test(label)) return false;
    if (label.startsWith("-") || label.endsWith("-")) return false;
  }
  const tld = labels[labels.length - 1] as string;
  return /^[a-z]{2,}$/.test(tld);
}

export function utf8ByteLength(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

/** The registration password rule, shared by the seed script. */
export function passwordPolicyIssue(password: string): string | undefined {
  const bytes = utf8ByteLength(password);
  if (bytes < PASSWORD_MIN_BYTES) {
    return "Password must be at least 8 bytes long.";
  }
  if (bytes > PASSWORD_MAX_BYTES) {
    return "Password must be at most 72 bytes long.";
  }
  return undefined;
}

export interface ParseAuthBodyOptions {
  /** Registration enforces the password byte rule; login treats any password as a credential attempt. */
  enforcePasswordPolicy: boolean;
  /**
   * Registration rejects malformed emails with 400. Login passes false so a
   * malformed email is just a bad credential combination (generic 401).
   */
  validateEmailShape?: boolean;
}

/**
 * Strictly parse an auth payload: exactly email and password, nothing else.
 * Every problem is collected as a per-field detail under one 400 response.
 */
export function parseAuthBody(
  body: unknown,
  { enforcePasswordPolicy, validateEmailShape = true }: ParseAuthBodyOptions,
): AuthCredentials {
  const issues: FieldIssue[] = [];

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiError(400, "validation_error", "Validation failed.", [
      { field: "body", message: "Request body must be a JSON object." },
    ]);
  }

  const record = body as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== "email" && key !== "password") {
      issues.push({ field: key, message: "Unknown field." });
    }
  }

  let email: string | undefined;
  if (typeof record.email !== "string") {
    issues.push({ field: "email", message: "Email is required." });
  } else {
    email = normalizeEmail(record.email);
    if (validateEmailShape && !isValidEmail(email)) {
      issues.push({ field: "email", message: "Email must be a valid email address." });
    }
  }

  let password: string | undefined;
  if (typeof record.password !== "string") {
    issues.push({ field: "password", message: "Password is required." });
  } else {
    password = record.password;
    if (enforcePasswordPolicy) {
      const issue = passwordPolicyIssue(password);
      if (issue) issues.push({ field: "password", message: issue });
    }
  }

  if (issues.length > 0) {
    throw new ApiError(400, "validation_error", "Validation failed.", issues);
  }

  return { email: email as string, password: password as string };
}
