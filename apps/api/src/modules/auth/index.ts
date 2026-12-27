import type { Router } from 'express';
import type { Env } from '../../config/env';
import type { Database } from '../../db/client';
import { createRateLimiter } from '../../common/middleware/rate-limit';
import { createAuthController } from './auth.controller';
import { createAuthGuards } from './auth.guards';
import { createAuthRouter } from './auth.routes';
import { createAuthService } from './auth.service';

import { createRefreshCookie } from './refresh-cookie';

export { authUser, createAuthGuards, type AuthGuards } from './auth.guards';
export { registerAuthPaths } from './auth.openapi';
export { signAccessToken } from './access-token';

const SESSION_REQUESTS_PER_WINDOW = 100;

export function createAuthModule({ db, env }: { db: Database; env: Env }): Router {
  const service = createAuthService({
    db,
    jwtSecret: env.JWT_ACCESS_SECRET,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  });
  const cookie = createRefreshCookie({
    secure: env.NODE_ENV === 'production',
    ttlDays: env.REFRESH_TOKEN_TTL_DAYS,
  });
  return createAuthRouter(createAuthController(service, cookie), {
    credentialLimiter: createRateLimiter(env.AUTH_RATE_LIMIT_MAX),
    sessionLimiter: createRateLimiter(SESSION_REQUESTS_PER_WINDOW),
    requireAuth: createAuthGuards(env.JWT_ACCESS_SECRET).requireAuth,
  });
}
