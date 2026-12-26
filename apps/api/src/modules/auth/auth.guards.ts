import type { UserRole } from '@reservex/shared';
import type { Request, RequestHandler } from 'express';
import { ForbiddenError, UnauthorizedError } from '../../common/errors/app-error';
import { verifyAccessToken, type AuthUser } from './access-token';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthUser;
  }
}

export function createAuthGuards(secret: string) {
  const requireAuth: RequestHandler = (req, _res, next) => {
    const [scheme, token] = req.headers.authorization?.split(' ') ?? [];
    const user = scheme === 'Bearer' && token ? verifyAccessToken(token, secret) : undefined;
    if (!user) throw new UnauthorizedError();
    req.auth = user;
    next();
  };

  /** Use after requireAuth. */
  const requireRole =
    (...roles: UserRole[]): RequestHandler =>
    (req, _res, next) => {
      if (!roles.includes(authUser(req).role)) throw new ForbiddenError();
      next();
    };

  return { requireAuth, requireRole };
}

export function authUser(req: Request): AuthUser {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

/**
 * For routes authenticated by a cookie. Another site cannot add a custom header without a CORS
 * preflight, which the allow-list refuses.
 */
export const requireCsrfHeader: RequestHandler = (req, _res, next) => {
  if (!req.get('X-Requested-With')) throw new ForbiddenError('Missing X-Requested-With header');
  next();
};

export type AuthGuards = ReturnType<typeof createAuthGuards>;
