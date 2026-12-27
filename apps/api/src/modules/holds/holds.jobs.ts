import type { Logger } from 'pino';
import { z } from 'zod';
import type { JobHandlers, JobQueue } from '../../common/queue/job-queue';
import { createUnitOfWork } from '../../common/unit-of-work';
import type { Database } from '../../db/client';
import { createSeatHoldingRepository } from '../inventory';
import { createHoldsRepository } from './holds.repository';

/** One delayed job per hold, due when the hold ends. */
export const HOLD_EXPIRE_JOB = 'holds.expire';
/** Repeats, and finds whatever the delayed jobs missed. */
export const HOLD_SWEEP_JOB = 'holds.sweep';
export const HOLD_SWEEP_EVERY_MS = 60_000;

const BATCH = 500;
/** Timers may fire a few milliseconds early; the database must agree that the hold is over. */
const DUE_MARGIN_MS = 500;

const expirePayload = z.object({ holdId: z.uuid() });

/**
 * Losing this job is harmless: expiry is part of every query (I5) and the sweeper tidies up. So
 * the request neither waits for it nor fails with it.
 */
export function scheduleHoldExpiry(
  jobs: JobQueue,
  logger: Logger,
  hold: { id: string; expiresAt: string; serverTime: string },
): void {
  const delayMs = Date.parse(hold.expiresAt) - Date.parse(hold.serverTime) + DUE_MARGIN_MS;
  jobs
    .enqueue(HOLD_EXPIRE_JOB, { holdId: hold.id }, { delayMs, jobId: `hold-expire-${hold.id}` })
    .catch((err: unknown) => {
      logger.warn({ err }, 'Could not schedule hold expiry; the sweeper will handle it');
    });
}

export function createHoldJobs({
  db,
  logger,
  onSeatsChanged,
  batch = BATCH,
}: {
  db: Database;
  logger: Logger;
  onSeatsChanged: (showId: string) => Promise<void>;
  batch?: number;
}): JobHandlers {
  const unitOfWork = createUnitOfWork(db);

  async function notify(showIds: string[]) {
    await Promise.all([...new Set(showIds)].map((showId) => onSeatsChanged(showId)));
  }

  return {
    async [HOLD_EXPIRE_JOB](data) {
      const { holdId } = expirePayload.parse(data);
      // Hold first, then seats: the same order as a release.
      const changed = await unitOfWork(async (tx) => {
        await createHoldsRepository(tx).expireIfDue(holdId);
        return createSeatHoldingRepository(tx).releaseExpiredOfHold(holdId);
      });
      await notify(changed);
    },

    async [HOLD_SWEEP_JOB]() {
      const holds = createHoldsRepository(db);
      const seats = createSeatHoldingRepository(db);
      let expired = 0;
      const freed: string[] = [];

      for (let count = batch; count === batch; expired += count) {
        count = await holds.expireDue(batch);
      }
      for (let count = batch; count === batch;) {
        const showIds = await seats.releaseExpired(batch);
        count = showIds.length;
        freed.push(...showIds);
      }

      await notify(freed);
      if (expired > 0 || freed.length > 0) {
        logger.info({ holds: expired, seats: freed.length }, 'Swept expired holds');
      }
    },
  };
}
