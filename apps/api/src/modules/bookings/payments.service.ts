import type { RefundStatus } from '@reservex/shared';
import type { Logger } from 'pino';
import { toLogSafeError } from '../../common/errors/log-safe-error';
import type { PaymentGateway } from '../../common/payments/payment-gateway';
import { createUnitOfWork } from '../../common/unit-of-work';
import type { Database } from '../../db/client';
import { convertHold, lockOwnedHold } from '../holds';
import { createSeatHoldingRepository } from '../inventory';
import { issueTickets } from '../tickets';
import { createPaymentsRepository } from './payments.repository';

const TRANSACTION = { maxWait: 5_000, timeout: 10_000 };
const BATCH = 50;

export interface PaymentEvidence {
  providerOrderId: string;
  providerPaymentId: string;
  /** What the provider says was paid. The client callback does not tell us. */
  amountPaise?: number | undefined;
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
   * order and any number of times; one payment is applied once (I3).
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
      // Hold before booking: the order releasing uses, so the two cannot deadlock.
      await lockOwnedHold(tx, order.userId, holdId);
      const repository = createPaymentsRepository(tx);
      const { booking, payment } = await repository.lock(order);

      if (payment.status === 'captured' || payment.status === 'refunded') {
        if (payment.providerPaymentId !== evidence.providerPaymentId) {
          logger.error({ bookingId }, 'A second payment arrived for a paid order');
        }
        return {};
      }
      await repository.capture(order.paymentId, evidence.providerPaymentId);

      const refund = async (reason: string) => ({
        refundId: await repository.insertRefund(order.paymentId, order.amountPaise, reason),
      });
      if (booking.status === 'cancelled') return refund('booking_cancelled');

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

  /** Safe to repeat: the refund id is the provider idempotency key. */
  async function sendRefund(refundId: string): Promise<void> {
    const due = await payments.findRefundToSend(refundId);
    if (!due) return;
    const result = await gateway.refund({ ...due, idempotencyKey: `refund-${refundId}` });
    await unitOfWork(async (tx) => {
      const repository = createPaymentsRepository(tx);
      await repository.saveProviderRefundId(refundId, result.providerRefundId);
      if (result.status !== 'pending') {
        await repository.settleRefund(
          { providerRefundId: result.providerRefundId, ...due },
          result.status,
        );
      }
    });
  }

  return {
    finalize,
    sendRefund,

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
          const paid = attempts.find((attempt) => attempt.status === 'captured');
          if (paid) await finalize({ providerOrderId, ...paid });
        } catch (err) {
          logger.warn({ err: toLogSafeError(err) }, 'Could not reconcile an order');
        }
      }
    },
  };
}

export type PaymentsService = ReturnType<typeof createPaymentsService>;
