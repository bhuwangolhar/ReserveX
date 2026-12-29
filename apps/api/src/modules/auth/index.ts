import type { Router } from 'express';
import type { Env } from '../../config/env';
import type { Database } from '../../db/client';
import type { RateLimiterFactory } from '../../common/rate-limit/rate-limit';
import { createAuthController } from './auth.controller';
import { createAuthGuards } from './auth.guards';
import { createAuthRouter } from './auth.routes';
import { createAuthService } from './auth.service';

import { createRefreshCookie } from './refresh-cookie';

export { authUser, createAuthGuards, type AuthGuards } from './auth.guards';
export { registerAuthPaths } from './auth.openapi';
export { signAccessToken } from './access-token';

const SESSION_REQUESTS_PER_WINDOW = 100;

export function createAuthModule({
  db,
  env,
  limiter,
}: {
  db: Database;
  env: Env;
  limiter: RateLimiterFactory;
}): Router {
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
    credentialLimiter: limiter('credentials', env.AUTH_RATE_LIMIT_MAX),
    sessionLimiter: limiter('session', SESSION_REQUESTS_PER_WINDOW),
    requireAuth: createAuthGuards(env.JWT_ACCESS_SECRET).requireAuth,
  });
}
