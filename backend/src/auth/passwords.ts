import bcrypt from "bcryptjs";

/** Production bcrypt cost. Tests inject a lower cost through the app factory. */
export const PRODUCTION_HASH_COST = 12;

export async function hashPassword(
  password: string,
  cost: number = PRODUCTION_HASH_COST,
): Promise<string> {
  return bcrypt.hash(password, cost);
}

export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  try {
    return await bcrypt.compare(password, passwordHash);
  } catch {
    return false;
  }
}

const dummyHashCache = new Map<number, Promise<string>>();

/**
 * A real bcrypt hash of a throwaway password, compared against when the
 * account does not exist so login timing does not reveal whether an email
 * is registered.
 */
export function getDummyHash(cost: number): Promise<string> {
  let cached = dummyHashCache.get(cost);
  if (!cached) {
    cached = bcrypt.hash("timing-equalisation-dummy-password", cost);
    dummyHashCache.set(cost, cached);
  }
  return cached;
}
