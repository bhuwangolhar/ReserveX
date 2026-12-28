import type { Logger } from 'pino';
import type { CacheStore } from '../common/cache/cache-store';
import type { EmailSender } from '../common/email/email-sender';
import { createFakeEmailSender } from '../common/email/fake-email-sender';
import {
  IDEMPOTENCY_CLEANUP_EVERY_MS,
  IDEMPOTENCY_CLEANUP_JOB,
} from '../common/idempotency/idempotency';
import { createIdempotencyRepository } from '../common/idempotency/idempotency.repository';
import { createBullMqQueue } from '../common/queue/bullmq-queue';
import type { JobHandlers, JobQueue } from '../common/queue/job-queue';
import { createMemoryQueue } from '../common/queue/memory-queue';
import type { Env } from '../config/env';
import type { Database } from '../db/client';
import { createFakePaymentGateway } from '../common/payments/fake-payment-gateway';
import type { PaymentGateway } from '../common/payments/payment-gateway';
import { createBookingJobs, RECONCILE_EVERY_MS, RECONCILE_JOB } from '../modules/bookings';
import { createCatalogCache } from '../modules/catalog';
import { createHoldJobs, HOLD_SWEEP_EVERY_MS, HOLD_SWEEP_JOB } from '../modules/holds';
import { createTicketJobs } from '../modules/tickets';

/** Schedules from earlier versions that may still be stored in Redis. */
const RETIRED_SCHEDULES = ['system.heartbeat'];

export interface JobDependencies {
  db: Database;
  logger: Logger;
  cache?: CacheStore | undefined;
  gateway?: PaymentGateway | undefined;
  qrSecret: string;
  email?: EmailSender | undefined;
  webUrl?: string | undefined;
}

export function createJobQueue(env: Pick<Env, 'REDIS_URL'>, logger: Logger): JobQueue {
  return env.REDIS_URL
    ? createBullMqQueue({ url: env.REDIS_URL, logger })
    : createMemoryQueue({ logger });
}

export function createJobHandlers({
  db,
  logger,
  cache,
  gateway = createFakePaymentGateway(),
  qrSecret,
  email = createFakeEmailSender(logger),
  webUrl = 'http://localhost:5173',
}: JobDependencies): JobHandlers {
  const catalogCache = createCatalogCache(cache, logger);
  const onSeatsChanged = (showId: string) => catalogCache.seatsChanged(showId);
  const holdJobs = createHoldJobs({ db, logger, onSeatsChanged });
  const bookingJobs = createBookingJobs({ db, logger, gateway, onSeatsChanged, qrSecret });
  const ticketJobs = createTicketJobs({ db, logger, email, webUrl });
  return {
    ...holdJobs,
    ...bookingJobs.handlers,
    ...ticketJobs.handlers,
    // One sweeper (B6.6): holds and seats first, then the bookings that were never paid.
    async [HOLD_SWEEP_JOB](data) {
      await holdJobs[HOLD_SWEEP_JOB]!(data);
      await bookingJobs.sweep();
      await ticketJobs.sweep();
    },
    async [IDEMPOTENCY_CLEANUP_JOB]() {
      await createIdempotencyRepository(db).deleteExpired();
    },
  };
}

export function startJobProcessing(queue: JobQueue, dependencies: JobDependencies): void {
  const { logger } = dependencies;
  const warn = (err: unknown) => {
    logger.warn({ err }, 'Could not update job schedules yet');
  };

  queue.start(createJobHandlers(dependencies));
  // Not awaited: with Redis down these wait for a reconnect, and boot must not wait with them.
  // A schedule also runs at once, which catches up after the host has been asleep.
  queue.schedule(HOLD_SWEEP_JOB, HOLD_SWEEP_EVERY_MS).catch(warn);
  queue.schedule(RECONCILE_JOB, RECONCILE_EVERY_MS).catch(warn);
  queue.schedule(IDEMPOTENCY_CLEANUP_JOB, IDEMPOTENCY_CLEANUP_EVERY_MS).catch(warn);
  for (const name of RETIRED_SCHEDULES) queue.unschedule(name).catch(warn);
}
