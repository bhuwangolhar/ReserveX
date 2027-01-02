import type { Router } from 'express';
import type { Logger } from 'pino';
import { createIdempotency } from '../../common/idempotency/idempotency';
import type { JobQueue } from '../../common/queue/job-queue';
import type { RateLimiterFactory } from '../../common/rate-limit/rate-limit';
import type { PaymentGateway } from '../../common/payments/payment-gateway';
import type { Transaction } from '../../common/unit-of-work';
import type { Env } from '../../config/env';
import type { Database } from '../../db/client';
import { authUser, type AuthGuards } from '../auth';
import { scheduleTicketEmail } from '../tickets';
import { createBookingsController } from './bookings.controller';
import { scheduleRefund } from './bookings.jobs';
import { createBookingsRepository } from './bookings.repository';
import { createBookingsRouter } from './bookings.routes';
import { createBookingsService } from './bookings.service';
import { createPaymentsService, type PaymentsService } from './payments.service';

export { createBookingJobs, RECONCILE_EVERY_MS, RECONCILE_JOB, REFUND_JOB } from './bookings.jobs';
export type { PaymentsService } from './payments.service';
export { registerBookingPaths } from './bookings.openapi';

/** Releasing a hold gives up its booking too. Call in the releasing transaction. */
export function cancelBookingOfHold(tx: Transaction, holdId: string): Promise<void> {
  return createBookingsRepository(tx).cancelPendingForHold(holdId);
}

/** The one way into payment state, shared by the callback route and the webhook. */
export function createPayments({
  jobs,
  ...dependencies
}: {
  db: Database;
  gateway: PaymentGateway;
  logger: Logger;
  jobs?: JobQueue | undefined;
  onSeatsChanged: (showId: string) => Promise<void>;
  qrSecret: string;
}): PaymentsService {
  return createPaymentsService({
    ...dependencies,
    onRefundDue: (refundId) => {
      if (jobs) scheduleRefund(jobs, dependencies.logger, refundId);
    },
    onConfirmed: (bookingId) => {
      if (jobs) scheduleTicketEmail(jobs, dependencies.logger, bookingId);
    },
  });
}

interface BookingsModuleDependencies {
  payments: PaymentsService;
  db: Database;
  env: Pick<Env, 'HOLD_RATE_LIMIT_MAX'>;
  guards: AuthGuards;
  logger: Logger;
  gateway: PaymentGateway;
  limiter: RateLimiterFactory;
  onSeatsChanged: (showId: string) => Promise<void>;
}

export function createBookingsModule({
  db,
  env,
  guards,
  logger,
  gateway,
  onSeatsChanged,
  payments,
  limiter,
}: BookingsModuleDependencies): Router {
  const service = createBookingsService({ db, gateway, logger, onSeatsChanged, payments });
  return createBookingsRouter(createBookingsController(service), {
    writeLimiter: limiter('bookings', env.HOLD_RATE_LIMIT_MAX, (req) => authUser(req).userId),
    customer: [guards.requireAuth, guards.requireRole('customer')],
    canSimulate: gateway.simulateCheckout !== undefined,
    idempotent: createIdempotency(db, (req) => authUser(req).userId),
  });
}
