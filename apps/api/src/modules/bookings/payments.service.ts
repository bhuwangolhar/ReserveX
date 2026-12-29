import { CANCELLATION_CUTOFF_HOURS, type AdminRefund, type RefundStatus } from '@reservex/shared';
import type { Logger } from 'pino';
import { NotFoundError } from '../../common/errors/app-error';
import { toLogSafeError } from '../../common/errors/log-safe-error';
import type { PaymentGateway } from '../../common/payments/payment-gateway';
import { createUnitOfWork, type Transaction } from '../../common/unit-of-work';
import type { Database } from '../../db/client';
import { convertHold, lockOwnedHold } from '../holds';
import { createSeatHoldingRepository } from '../inventory';
import { lockShowForSale } from '../shows';
import { hasUsedTicket, issueTickets } from '../tickets';
import { notCancellable } from './bookings.errors';
import { cancelConfirmed } from './cancellation';
import { createPaymentsRepository } from './payments.repository';

const TRANSACTION = { maxWait: 5_000, timeout: 10_000 };
const BATCH = 50;

export interface PaymentEvidence {
  providerOrderId: string;
  providerPaymentId: string;
  /** What the provider says was paid. The client callback does not tell us. */
  amountPaise?: number | undefined;
  /** When the provider says the payment was made. Webhooks and reconciliation know it. */
  paidAt?: Date | undefined;
}

export interface PaymentsDependencies {
  db: Database;
  gateway: PaymentGateway;
  logger: Logger;
  onSeatsChanged: (showId: string) => Promise<void>;
  /** Called once a refund row is committed. The sweeper sends it anyway if this is lost. */
  onRefundDue: (refundId: string) => void;
  /** Signs the QR tokens of new tickets. */
  qrSecret: string;
  /** Called once a booking is confirmed. The sweeper sends the email if this is lost. */
  onConfirmed: (bookingId: string) => void;
}

/** Everything that moves a booking's money state. */
export function createPaymentsService({
  db,
  gateway,
  logger,
  onSeatsChanged,
  onRefundDue,
  qrSecret,
  onConfirmed,
}: PaymentsDependencies) {
  const unitOfWork = createUnitOfWork(db);
  const payments = createPaymentsRepository(db);

  /**
   * finalizeBooking (B6.3). The callback, the webhook and the reconcile job all end up here, in any
   * order and any number of times; one payment is applied once (I3). Money that cannot buy the
   * seats is refunded (ADR-002).
   */
  async function finalize(evidence: PaymentEvidence): Promise<void> {
    const order = await payments.findOrder(evidence.providerOrderId);
    if (!order) {
      logger.warn({ orderId: evidence.providerOrderId }, 'Payment for an unknown order');
      return;
    }
    const { bookingId, showId, holdId } = order;
    if (evidence.amountPaise !== undefined && evidence.amountPaise !== order.amountPaise) {
      logger.error({ bookingId }, 'Paid amount differs from the order; not confirming');
      return;
    }

    const outcome = await unitOfWork<{ refundId?: string; confirmed?: boolean }>(async (tx) => {
      // Show, hold, booking: the order cancelling and releasing use, so none can deadlock.
      const isShowCancelled = await lockShowForSale(tx, showId);
      // Hold before booking.
      await lockOwnedHold(tx, order.userId, holdId);
      const repository = createPaymentsRepository(tx);
      const { booking, payment } = await repository.lock(order, evidence.paidAt);
      const refund = async (reason: string, paymentId = order.paymentId) => ({
        refundId: await repository.insertRefund(paymentId, order.amountPaise, reason),
      });

      if (payment.status === 'captured' || payment.status === 'refunded') {
        if (payment.providerPaymentId === evidence.providerPaymentId) return {};
        const duplicateId = await repository.insertDuplicate(
          order.paymentId,
          evidence.providerPaymentId,
          order.amountPaise,
        );
        if (!duplicateId) return {};
        logger.warn({ bookingId }, 'A second payment arrived for a paid order; refunding it');
        return refund('duplicate_payment', duplicateId);
      }
      await repository.capture(order.paymentId, evidence.providerPaymentId);

      if (booking.status === 'cancelled') return refund('booking_cancelled');
      if (isShowCancelled) {
        await repository.setBookingStatus(bookingId, 'failed');
        return refund('event_cancelled');
      }
      if (booking.isTooLate) {
        await repository.setBookingStatus(bookingId, 'failed');
        return refund('paid_too_late');
      }

      const seatIds = await repository.seatIds(bookingId);
      const booked = await createSeatHoldingRepository(tx).book({
        id: bookingId,
        showId,
        holdId,
        seatIds,
      });
      if (!booked) {
        await repository.setBookingStatus(bookingId, 'failed');
        return refund('seats_unavailable');
      }
      await repository.setBookingStatus(bookingId, 'confirmed');
      await convertHold(tx, holdId);
      await issueTickets(tx, { bookingId, showId, seatIds }, qrSecret);
      return { confirmed: true };
    }, TRANSACTION);

    if (outcome.refundId) onRefundDue(outcome.refundId);
    if (outcome.confirmed) {
      onConfirmed(bookingId);
      await onSeatsChanged(showId);
    }
  }

  /** Safe to repeat: the provider sees the same idempotency key. */
  async function sendRefund(refundId: string): Promise<void> {
    const due = await payments.findRefundToSend(refundId);
    if (!due) return;
    const result = await gateway.refund(due);
    await unitOfWork(async (tx) => {
      const repository = createPaymentsRepository(tx);
      await repository.lockBookingOfPayment(due.providerPaymentId);
      await repository.saveProviderRefundId(refundId, result.providerRefundId);
      if (result.status !== 'pending') {
        await repository.settleRefund(
          { providerRefundId: result.providerRefundId, ...due },
          result.status,
        );
      }
    });
  }

  async function afterCancel(refundIds: string[], showIds: string[]): Promise<void> {
    refundIds.forEach(onRefundDue);
    for (const showId of showIds) await onSeatsChanged(showId);
  }

  return {
    finalize,
    sendRefund,

    /** By the customer, until the cut-off. Cancelling twice is not an error. */
    async cancelOwn(userId: string, bookingId: string): Promise<void> {
      const outcome = await unitOfWork(async (tx) => {
        const booking = await createPaymentsRepository(tx).lockOwnForCancel(
          userId,
          bookingId,
          CANCELLATION_CUTOFF_HOURS,
        );
        if (!booking) throw new NotFoundError('Booking not found');
        if (booking.status === 'cancelled' || booking.status === 'refunded') return undefined;
        if (booking.status !== 'confirmed') {
          throw notCancellable('Only a confirmed booking can be cancelled');
        }
        if (!booking.isOpen) {
          throw notCancellable(
            `Cancellation closes ${String(CANCELLATION_CUTOFF_HOURS)} hours before the show`,
          );
        }
        if (await hasUsedTicket(tx, bookingId)) {
          throw notCancellable('A ticket of this booking has already been used');
        }
        const { refundIds } = await cancelConfirmed(tx, [bookingId], 'customer_cancelled');
        return { refundIds, showIds: [booking.showId] };
      }, TRANSACTION);
      if (outcome) await afterCancel(outcome.refundIds, outcome.showIds);
    },

    /**
     * By an admin, at any time. Rejected refunds are sent again first, so retrying the refund of an
     * extra payment does not cancel a confirmed booking.
     */
    async refundBooking(bookingId: string): Promise<AdminRefund> {
      const outcome = await unitOfWork<{ refundIds: string[]; showIds: string[] }>(async (tx) => {
        const repository = createPaymentsRepository(tx);
        const booking = await repository.lockForRefund(bookingId);
        if (!booking) throw new NotFoundError('Booking not found');
        const retried = await repository.resetFailedRefunds(bookingId);
        if (retried.length > 0) return { refundIds: retried, showIds: [] };
        if (booking.status === 'confirmed') {
          const { refundIds } = await cancelConfirmed(tx, [bookingId], 'admin_refund');
          return { refundIds, showIds: [booking.showId] };
        }
        if (booking.status !== 'cancelled' && booking.status !== 'refunded') {
          throw notCancellable('There is nothing to refund');
        }
        return { refundIds: [], showIds: [] };
      }, TRANSACTION);
      await afterCancel(outcome.refundIds, outcome.showIds);

      const after = await payments.lockForRefund(bookingId);
      return { bookingId, status: after!.status, refundStatus: after!.refund?.status ?? null };
    },

    /** Every booking of these shows. The caller has cancelled and locked the shows. */
    async cancelBookingsOfShows(tx: Transaction, showIds: string[]) {
      const repository = createPaymentsRepository(tx);
      await repository.cancelPendingForShows(showIds);
      const confirmed = await repository.confirmedOfShows(showIds);
      return cancelConfirmed(tx, confirmed, 'event_cancelled');
    },

    afterCancel,

    recordFailedAttempt(providerOrderId: string, reason: string): Promise<void> {
      return payments.markAttemptFailed(providerOrderId, reason);
    },

    recordRefundResult(
      refund: { providerRefundId: string; providerPaymentId: string },
      status: RefundStatus,
    ): Promise<void> {
      return unitOfWork((tx) => createPaymentsRepository(tx).settleRefund(refund, status));
    },

    /** Part of the sweeper: sends refunds whose job was lost or gave up. */
    async retryRefunds(): Promise<void> {
      for (const refundId of await payments.unsentRefunds(BATCH)) {
        await sendRefund(refundId).catch((err: unknown) => {
          logger.warn({ err: toLogSafeError(err), refundId }, 'Refund not sent; will retry');
        });
      }
    },

    /** Asks the provider about open orders, for webhooks missed while the server slept. */
    async reconcile(): Promise<void> {
      for (const providerOrderId of await payments.ordersToReconcile(gateway.provider, BATCH)) {
        try {
          const attempts = await gateway.fetchOrderPayments(providerOrderId);
          // Oldest first: the first payment buys the seats, any other one is refunded.
          const captured = attempts
            .filter((attempt) => attempt.status === 'captured')
            .sort((a, b) => (a.paidAt?.getTime() ?? 0) - (b.paidAt?.getTime() ?? 0));
          for (const paid of captured) await finalize({ providerOrderId, ...paid });
        } catch (err) {
          logger.warn({ err: toLogSafeError(err) }, 'Could not reconcile an order');
        }
      }
    },
  };
}

export type PaymentsService = ReturnType<typeof createPaymentsService>;
