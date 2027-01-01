import type { Logger } from 'pino';
import { z } from 'zod';
import type { JobHandlers, JobQueue } from '../../common/queue/job-queue';
import { createBookingsRepository } from './bookings.repository';
import { createPaymentsService, type PaymentsDependencies } from './payments.service';

export const REFUND_JOB = 'payments.refund';
export const RECONCILE_JOB = 'payments.reconcile';
/** Also runs at boot, which covers a host that slept through webhooks. */
export const RECONCILE_EVERY_MS = 10 * 60_000;

const BATCH = 500;

const refundPayload = z.object({ refundId: z.uuid() });

export function scheduleRefund(jobs: JobQueue, logger: Logger, refundId: string): void {
  jobs.enqueue(REFUND_JOB, { refundId }, { jobId: `refund-${refundId}` }).catch((err: unknown) => {
    logger.warn({ err }, 'Could not queue a refund; the sweeper will send it');
  });
}

export function createBookingJobs(
  dependencies: Omit<PaymentsDependencies, 'onRefundDue' | 'onConfirmed'>,
) {
  const { db, logger } = dependencies;
  const bookings = createBookingsRepository(db);
  // Refunds and emails that come out of a job are sent by the sweeper.
  const payments = createPaymentsService({
    ...dependencies,
    onRefundDue: () => undefined,
    onConfirmed: () => undefined,
  });

  const handlers: JobHandlers = {
    async [REFUND_JOB](data) {
      await payments.sendRefund(refundPayload.parse(data).refundId);
    },
    async [RECONCILE_JOB]() {
      await payments.reconcile();
    },
  };

  return {
    handlers,
    /** Part of the sweeper: ends unpaid bookings and sends refunds that are still waiting. */
    async sweep(): Promise<void> {
      let expired = 0;
      for (let count = BATCH; count === BATCH; expired += count) {
        count = await bookings.expirePastGrace(BATCH);
      }
      if (expired > 0) logger.info({ bookings: expired }, 'Expired unpaid bookings');
      await payments.retryRefunds();
    },
  };
}
