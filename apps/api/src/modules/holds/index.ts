import type { Router } from 'express';
import { createIdempotency } from '../../common/idempotency/idempotency';
import type { Logger } from 'pino';
import { createRateLimiter } from '../../common/middleware/rate-limit';
import type { JobQueue } from '../../common/queue/job-queue';
import type { Transaction } from '../../common/unit-of-work';
import type { Env } from '../../config/env';
import type { Database } from '../../db/client';
import { authUser, type AuthGuards } from '../auth';
import { createHoldsController } from './holds.controller';
import { scheduleHoldExpiry } from './holds.jobs';
import { createHoldsRouter } from './holds.routes';
import { createHoldsService } from './holds.service';

export { createHoldJobs, HOLD_SWEEP_EVERY_MS, HOLD_SWEEP_JOB } from './holds.jobs';
export {
  convertHold,
  lockOwnedHold,
  releaseHoldsOfShows,
  releaseLockedHold,
} from './holds.service';
export { registerHoldPaths } from './holds.openapi';

interface HoldsModuleDependencies {
  db: Database;
  env: Pick<Env, 'HOLD_TTL_SECONDS' | 'HOLD_RATE_LIMIT_MAX'>;
  guards: AuthGuards;
  logger: Logger;
  /** Without a queue no expiry job is scheduled; lazy expiry still applies. */
  jobs?: JobQueue | undefined;
  /** Called after seats are held or freed, once committed. */
  onSeatsChanged: (showId: string) => Promise<void>;
  /** Runs in the transaction that releases a hold. */
  onRelease?: (tx: Transaction, holdId: string) => Promise<void>;
}

export function createHoldsModule({
  db,
  env,
  guards,
  logger,
  jobs,
  onSeatsChanged,
  onRelease,
}: HoldsModuleDependencies): Router {
  const service = createHoldsService({
    db,
    ttlSeconds: env.HOLD_TTL_SECONDS,
    onSeatsChanged,
    onRelease,
    onHeld: (hold) => {
      if (jobs) scheduleHoldExpiry(jobs, logger, hold);
    },
  });
  return createHoldsRouter(createHoldsController(service), {
    writeLimiter: createRateLimiter(env.HOLD_RATE_LIMIT_MAX),
    customer: [guards.requireAuth, guards.requireRole('customer')],
    idempotent: createIdempotency(db, (req) => authUser(req).userId),
  });
}
