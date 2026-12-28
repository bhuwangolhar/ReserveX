import type { Transaction } from '../../common/unit-of-work';
import { createSeatHoldingRepository } from '../inventory';
import { voidTickets } from '../tickets';
import { createPaymentsRepository } from './payments.repository';

export type RefundReason = 'customer_cancelled' | 'admin_refund' | 'event_cancelled';

/**
 * Algorithm 7. Confirmed bookings become cancelled, their seats go back on sale, their tickets
 * stop working and a refund is recorded, all in the caller's transaction. Others are left alone,
 * so repeating it changes nothing.
 */
export async function cancelConfirmed(tx: Transaction, bookingIds: string[], reason: RefundReason) {
  const payments = createPaymentsRepository(tx);
  const cancelled = await payments.markCancelled(bookingIds);
  if (cancelled.length === 0) return { bookingIds: cancelled, refundIds: [] };
  await createSeatHoldingRepository(tx).releaseBooked(cancelled);
  await voidTickets(tx, cancelled);
  const refundIds = await payments.insertRefundsFor(cancelled, reason);
  return { bookingIds: cancelled, refundIds };
}
