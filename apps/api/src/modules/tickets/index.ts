import { randomUUID } from 'node:crypto';
import type { Transaction } from '../../common/unit-of-work';
import { createTicketsRepository } from './tickets.repository';
import { createQrToken } from './tickets.tokens';

export { createTicketJobs, scheduleTicketEmail, TICKET_EMAIL_JOB } from './tickets.jobs';
export { registerTicketPaths } from './tickets.openapi';
export { createTicketsRouter as createTicketsModule } from './tickets.routes';

/** A void ticket is refused at the door. Call in the cancelling transaction. */
export function voidTickets(tx: Transaction, bookingIds: string[]): Promise<void> {
  return createTicketsRepository(tx).voidForBookings(bookingIds);
}

export function hasUsedTicket(tx: Transaction, bookingId: string): Promise<boolean> {
  return createTicketsRepository(tx).hasUsed(bookingId);
}

/** One ticket per seat. Call in the confirming transaction (I2). */
export async function issueTickets(
  tx: Transaction,
  booking: { bookingId: string; showId: string; seatIds: string[] },
  qrSecret: string,
): Promise<void> {
  const { bookingId, showId, seatIds } = booking;
  await createTicketsRepository(tx).insert(
    seatIds.map((seatId) => {
      const id = randomUUID();
      return { id, bookingId, showId, seatId, qrToken: createQrToken(id, qrSecret) };
    }),
  );
}
