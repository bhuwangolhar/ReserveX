import type { Logger } from 'pino';
import type { Database } from '../../db/client';
import { createBookingsRepository } from './bookings.repository';

const BATCH = 500;

/** Part of the sweeper: ends bookings that were not paid within the grace time. */
export async function expireUnpaidBookings(db: Database, logger: Logger): Promise<void> {
  const bookings = createBookingsRepository(db);
  let expired = 0;
  for (let count = BATCH; count === BATCH; expired += count) {
    count = await bookings.expirePastGrace(BATCH);
  }
  if (expired > 0) logger.info({ bookings: expired }, 'Expired unpaid bookings');
}
