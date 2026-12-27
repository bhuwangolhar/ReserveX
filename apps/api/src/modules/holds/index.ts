import type { Router } from 'express';
import { createRateLimiter } from '../../common/middleware/rate-limit';
import type { Env } from '../../config/env';
import type { Database } from '../../db/client';
import type { AuthGuards } from '../auth';
import { createHoldsController } from './holds.controller';
import { createHoldsRouter } from './holds.routes';
import { createHoldsService } from './holds.service';

export { registerHoldPaths } from './holds.openapi';

interface HoldsModuleDependencies {
  db: Database;
  env: Pick<Env, 'HOLD_TTL_SECONDS' | 'HOLD_RATE_LIMIT_MAX'>;
  guards: AuthGuards;
  /** Called after seats are held or freed, once committed. */
  onSeatsChanged: (showId: string) => Promise<void>;
}

export function createHoldsModule({
  db,
  env,
  guards,
  onSeatsChanged,
}: HoldsModuleDependencies): Router {
  const service = createHoldsService({ db, ttlSeconds: env.HOLD_TTL_SECONDS, onSeatsChanged });
  return createHoldsRouter(createHoldsController(service), {
    writeLimiter: createRateLimiter(env.HOLD_RATE_LIMIT_MAX),
    customer: [guards.requireAuth, guards.requireRole('customer')],
  });
}
