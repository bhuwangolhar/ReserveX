import { USER_ROLES, type UserRole } from '@reservex/shared';
import jwt from 'jsonwebtoken';
import { z } from 'zod';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ISSUER = 'reservex';
const claims = z.object({ sub: z.uuid(), role: z.enum(USER_ROLES) });

export interface AuthUser {
  userId: string;
  role: UserRole;
}

export function signAccessToken({ userId, role }: AuthUser, secret: string): string {
  return jwt.sign({ role }, secret, {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    issuer: ISSUER,
    subject: userId,
  });
}

export function verifyAccessToken(token: string, secret: string): AuthUser | undefined {
  try {
    // The allow-list stops a token from choosing its own algorithm.
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: ISSUER });
    const parsed = claims.safeParse(payload);
    return parsed.success ? { userId: parsed.data.sub, role: parsed.data.role } : undefined;
  } catch {
    return undefined;
  }
}
