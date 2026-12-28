import type { EventCancellation } from '@reservex/shared';
import { NotFoundError } from '../../common/errors/app-error';
import { createUnitOfWork } from '../../common/unit-of-work';
import type { Database } from '../../db/client';
import type { PaymentsService } from '../bookings';
import { cancelEvent } from '../events';
import { releaseHoldsOfShows } from '../holds';
import { cancelUpcomingShows } from '../shows';

/** A big event has many bookings; they are all cancelled together or not at all. */
const TRANSACTION = { maxWait: 5_000, timeout: 30_000 };

export function createAdminService({
  db,
  payments,
  onEventChanged,
}: {
  db: Database;
  payments: PaymentsService;
  onEventChanged: () => Promise<void>;
}) {
  const unitOfWork = createUnitOfWork(db);

  return {
    refundBooking: (bookingId: string) => payments.refundBooking(bookingId),

    /** Cancels the event and its upcoming shows, and refunds every booking of them. */
    async cancelEvent(eventId: string): Promise<EventCancellation> {
      const outcome = await unitOfWork(async (tx) => {
        // Event, then shows: the order organizer changes use.
        if (!(await cancelEvent(tx, eventId))) throw new NotFoundError('Event not found');
        const showIds = await cancelUpcomingShows(tx, eventId);
        await releaseHoldsOfShows(tx, showIds);
        return { showIds, ...(await payments.cancelBookingsOfShows(tx, showIds)) };
      }, TRANSACTION);

      await onEventChanged();
      await payments.afterCancel(outcome.refundIds, outcome.showIds);
      return { eventId, cancelledBookings: outcome.bookingIds.length };
    },
  };
}
