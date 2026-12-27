import type { Router } from 'express';
import type { Logger } from 'pino';
import { createIdempotency } from '../../common/idempotency/idempotency';
import { createRateLimiter } from '../../common/middleware/rate-limit';
import type { PaymentGateway } from '../../common/payments/payment-gateway';
import type { Transaction } from '../../common/unit-of-work';
import type { Env } from '../../config/env';
import type { Database } from '../../db/client';
import { authUser, type AuthGuards } from '../auth';
import { createBookingsController } from './bookings.controller';
import { createBookingsRepository } from './bookings.repository';
import { createBookingsRouter } from './bookings.routes';
import { createBookingsService } from './bookings.service';

export { expireUnpaidBookings } from './bookings.jobs';
export { registerBookingPaths } from './bookings.openapi';

/** Releasing a hold gives up its booking too. Call in the releasing transaction. */
export function cancelBookingOfHold(tx: Transaction, holdId: string): Promise<void> {
  return createBookingsRepository(tx).cancelPendingForHold(holdId);
}

interface BookingsModuleDependencies {
  db: Database;
  env: Pick<Env, 'HOLD_RATE_LIMIT_MAX'>;
  guards: AuthGuards;
  logger: Logger;
  gateway: PaymentGateway;
  onSeatsChanged: (showId: string) => Promise<void>;
}

export function createBookingsModule({
  db,
  env,
  guards,
  logger,
  gateway,
  onSeatsChanged,
}: BookingsModuleDependencies): Router {
  const service = createBookingsService({ db, gateway, logger, onSeatsChanged });
  return createBookingsRouter(createBookingsController(service), {
    writeLimiter: createRateLimiter(env.HOLD_RATE_LIMIT_MAX),
    customer: [guards.requireAuth, guards.requireRole('customer')],
    idempotent: createIdempotency(db, (req) => authUser(req).userId),
  });
}
