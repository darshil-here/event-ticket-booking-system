import jwt from "jsonwebtoken";
import type { UserRole } from "../db/schema.js";

export interface AccessTokenDeps {
  secret: string;
  expiresInSeconds: number;
}

export interface VerifiedAccessToken {
  subject: string;
  /** Client-side convenience claim only; authorisation always reads the database role. */
  role: string | undefined;
}

export function signAccessToken(
  user: { id: string; role: UserRole },
  { secret, expiresInSeconds }: AccessTokenDeps,
): string {
  return jwt.sign({ role: user.role }, secret, {
    algorithm: "HS256",
    subject: user.id,
    expiresIn: expiresInSeconds,
  });
}

/**
 * Verify an HS256 access token with the algorithm pinned. Any failure
 * (malformed, wrong algorithm, bad signature, expired) throws, and callers
 * map every failure onto the same generic 401.
 */
export function verifyAccessToken(
  token: string,
  secret: string,
): VerifiedAccessToken {
  const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
  if (typeof decoded === "string" || !decoded.sub) {
    throw new Error("access token has no subject");
  }
  return {
    subject: decoded.sub,
    role: typeof decoded.role === "string" ? decoded.role : undefined,
  };
}
