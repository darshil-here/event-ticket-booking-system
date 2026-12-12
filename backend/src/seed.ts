import { fileURLToPath, pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { hashPassword, PRODUCTION_HASH_COST } from "./auth/passwords.js";
import {
  findUserByEmail,
  insertUser,
  isUniqueViolation,
  type Db,
} from "./auth/users.js";
import {
  isValidEmail,
  normalizeEmail,
  passwordPolicyIssue,
  type FieldIssue,
} from "./auth/validation.js";
import { createPool } from "./db.js";
import * as schema from "./db/schema.js";
import { loadEnvFileIfExists } from "./env.js";
import { ApiError } from "./errors.js";

export type SeedAdminOutcome = "created" | "already-admin";

/** The seed email already belongs to a regular user; seeding must never promote it. */
export class SeedConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedConflictError";
  }
}

export interface SeedAdminInput {
  email: string;
  password: string;
}

export interface SeedAdminOptions {
  /** bcrypt cost; production wiring uses the default production cost. */
  hashCost?: number;
}

/**
 * Idempotently create the first admin. Applies the same email and password
 * rules as registration, leaves an existing admin completely untouched,
 * and refuses to promote an existing regular user.
 */
export async function seedAdmin(
  db: Db,
  { email, password }: SeedAdminInput,
  { hashCost = PRODUCTION_HASH_COST }: SeedAdminOptions = {},
): Promise<SeedAdminOutcome> {
  const normalizedEmail = normalizeEmail(email);
  const issues: FieldIssue[] = [];
  if (!isValidEmail(normalizedEmail)) {
    issues.push({ field: "email", message: "Email must be a valid email address." });
  }
  const passwordIssue = passwordPolicyIssue(password);
  if (passwordIssue) {
    issues.push({ field: "password", message: passwordIssue });
  }
  if (issues.length > 0) {
    throw new ApiError(400, "validation_error", "Validation failed.", issues);
  }

  const existing = await findUserByEmail(db, normalizedEmail);
  if (existing) {
    if (existing.role === "admin") return "already-admin";
    throw new SeedConflictError(
      "Seed email belongs to an existing regular user; refusing to promote it.",
    );
  }

  const passwordHash = await hashPassword(password, hashCost);
  try {
    await insertUser(db, { email: normalizedEmail, passwordHash, role: "admin" });
    return "created";
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // A concurrent seed won the race; report the resulting state.
    const raced = await findUserByEmail(db, normalizedEmail);
    if (raced?.role === "admin") return "already-admin";
    throw new SeedConflictError(
      "Seed email belongs to an existing regular user; refusing to promote it.",
    );
  }
}

async function main(): Promise<void> {
  // Seed variables are read only here, never by the running backend.
  loadEnvFileIfExists(fileURLToPath(new URL("../.env", import.meta.url)));

  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    process.stderr.write(
      "Admin seed requires ADMIN_EMAIL and ADMIN_PASSWORD to be set.\n",
    );
    process.exitCode = 1;
    return;
  }

  const databaseUrl = process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    process.stderr.write(
      "Admin seed requires DIRECT_DATABASE_URL or DATABASE_URL to be set.\n",
    );
    process.exitCode = 1;
    return;
  }

  const pool = createPool(databaseUrl);
  try {
    const db = drizzle(pool, { schema });
    const outcome = await seedAdmin(db, { email, password });
    process.stdout.write(`Admin seed: ${outcome}\n`);
  } catch (err) {
    if (err instanceof ApiError) {
      const fields = Array.isArray(err.details)
        ? (err.details as FieldIssue[]).map((d) => d.field).join(", ")
        : "unknown";
      process.stderr.write(`Admin seed validation failed for: ${fields}\n`);
    } else if (err instanceof SeedConflictError) {
      process.stderr.write(`Admin seed failed: ${err.message}\n`);
    } else {
      process.stderr.write("Admin seed failed.\n");
    }
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

const entryPoint = process.argv[1];
if (entryPoint && import.meta.url === pathToFileURL(entryPoint).href) {
  void main();
}
