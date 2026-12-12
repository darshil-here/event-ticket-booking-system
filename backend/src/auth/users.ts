import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users, type User, type UserRole } from "../db/schema.js";

export type Db = NodePgDatabase<typeof import("../db/schema.js")>;

export interface UserRepresentation {
  id: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

/** The public user shape: never includes the password hash. */
export function toUserRepresentation(user: User): UserRepresentation {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function findUserByEmail(
  db: Db,
  email: string,
): Promise<User | undefined> {
  const [row] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return row;
}

export async function findUserById(
  db: Db,
  id: string,
): Promise<User | undefined> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row;
}

export async function insertUser(
  db: Db,
  input: { email: string; passwordHash: string; role: UserRole },
): Promise<User> {
  const [row] = await db.insert(users).values(input).returning();
  return row as User;
}

/** PostgreSQL foreign-key violation, as raised directly or wrapped by Drizzle. */
export function isForeignKeyViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; current && depth < 4; depth++) {
    if ((current as { code?: unknown }).code === "23503") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** PostgreSQL unique-violation, as raised directly or wrapped by Drizzle. */
export function isUniqueViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; current && depth < 4; depth++) {
    if ((current as { code?: unknown }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
