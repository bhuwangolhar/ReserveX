import type { Booking, MyBookingList, VerifyPaymentInput } from '@reservex/shared';
import type { Logger } from 'pino';
import { NotFoundError } from '../../common/errors/app-error';
import { toLogSafeError } from '../../common/errors/log-safe-error';
import { decodeCursor, toPage } from '../../common/pagination';
import type { PaymentGateway } from '../../common/payments/payment-gateway';
import { createUnitOfWork } from '../../common/unit-of-work';
import { withTimeout } from '../../common/with-timeout';
import type { Database } from '../../db/client';
import { lockOwnedHold, releaseLockedHold } from '../holds';
import { createSeatHoldingRepository } from '../inventory';
import {
  bookingNotPayable,
  holdNotActive,
  invalidSignature,
  paymentProviderError,
} from './bookings.errors';
import { createBookingsRepository } from './bookings.repository';
import type { PaymentsService } from './payments.service';

const GATEWAY_TIMEOUT_MS = 10_000;

export function createBookingsService({
  db,
  gateway,
  logger,
  onSeatsChanged,
  payments,
}: {
  db: Database;
  gateway: PaymentGateway;
  logger: Logger;
  onSeatsChanged: (showId: string) => Promise<void>;
  payments: PaymentsService;
}) {
  const unitOfWork = createUnitOfWork(db);
  const bookings = createBookingsRepository(db);

  /** The hold's booking, made now if it has none. Locking the hold serialises callers. */
  function reserve(userId: string, holdId: string) {
    return unitOfWork(async (tx) => {
      const hold = await lockOwnedHold(tx, userId, holdId);
      if (!hold) throw new NotFoundError('Hold not found');
      const isLive = hold.status === 'active' && hold.expiresAt > hold.serverTime;

      const repository = createBookingsRepository(tx);
      const existing = await repository.findByHold(holdId);
      if (existing) {
        const canResume = existing.payments.length > 0 || isLive;
        if (existing.status !== 'pending_payment' || !canResume) throw holdNotActive();
        return { bookingId: existing.id, showId: hold.showId, created: false };
      }
      if (!isLive) throw holdNotActive();

      // Prices come from show_seats, never from the request (I4).
      const held = await createSeatHoldingRepository(tx).listHeld(hold.showId, holdId);
      if (held.length === 0) throw holdNotActive();
      const bookingId = await repository.insert({
        userId,
        showId: hold.showId,
        holdId,
        holdExpiresAt: hold.expiresAt,
        totalPaise: held.reduce((sum, seat) => sum + seat.price_paise, 0),
        seats: held.map((seat) => ({ seatId: seat.seat_id, pricePaise: seat.price_paise })),
      });
      return { bookingId, showId: hold.showId, created: true };
    });
  }

  /** The gateway gave no order: give the seats back, unless someone else got one meanwhile. */
  async function abandon(userId: string, holdId: string, bookingId: string) {
    const changedShow = await unitOfWork(async (tx) => {
      // Hold before booking, the same order as everywhere else.
      const hold = await lockOwnedHold(tx, userId, holdId);
      if (!(await createBookingsRepository(tx).failWithoutOrder(bookingId))) return undefined;
      if (hold?.status !== 'active') return undefined;
      await releaseLockedHold(tx, hold);
      return hold.showId;
    });
    if (changedShow) await onSeatsChanged(changedShow);
  }

  async function read(userId: string, bookingId: string): Promise<Booking> {
    const booking = await bookings.find(userId, bookingId);
    if (!booking) throw new NotFoundError('Booking not found');
    // The key id is configuration, not data: only the active provider's orders get one.
    if (booking.payment?.provider === gateway.provider) {
      booking.payment.keyId = gateway.publicKeyId;
    }
    return booking;
  }

  return {
    get: read,

    /** What Razorpay Checkout would hand the browser, made up by the fake provider. */
    async simulateCheckout(userId: string, bookingId: string): Promise<VerifyPaymentInput> {
      const { status, payment } = await read(userId, bookingId);
      if (status !== 'pending_payment' || payment?.provider !== gateway.provider) {
        throw bookingNotPayable();
      }
      const paid = gateway.simulateCheckout!(payment.orderId);
      return {
        razorpay_order_id: payment.orderId,
        razorpay_payment_id: paid.providerPaymentId,
        razorpay_signature: paid.signature,
      };
    },

    async listOwn(userId: string, limit: number, cursor?: string): Promise<MyBookingList> {
      const after = cursor ? decodeCursor(cursor) : undefined;
      const { items, nextCursor } = toPage(await bookings.listOwn(userId, limit, after), limit);
      return {
        items: items.map((row) => ({
          id: row.id,
          status: row.status,
          totalPaise: row.totalPaise,
          createdAt: row.createdAt.toISOString(),
          show: {
            startsAt: row.startsAt.toISOString(),
            eventTitle: row.eventTitle,
            venueName: row.venueName,
            venueCity: row.venueCity,
          },
          seats: row.seats,
          canCancel: row.canCancel,
          refundStatus: row.refundStatus,
        })),
        nextCursor,
      };
    },

    async cancel(userId: string, bookingId: string): Promise<Booking> {
      await payments.cancelOwn(userId, bookingId);
      return read(userId, bookingId);
    },

    /** The browser's report after checkout (B6.5). The signature is the proof, not the ids. */
    async verifyPayment(userId: string, bookingId: string, input: VerifyPaymentInput) {
      await read(userId, bookingId);
      const order = await bookings.findOwnOrder(userId, bookingId, input.razorpay_order_id);
      const isGenuine =
        order &&
        gateway.verifyPaymentSignature({
          // The order id from our database, as Razorpay requires.
          providerOrderId: order.providerOrderId,
          providerPaymentId: input.razorpay_payment_id,
          signature: input.razorpay_signature,
        });
      if (!order || !isGenuine) throw invalidSignature();

      await payments.finalize({
        providerOrderId: order.providerOrderId,
        providerPaymentId: input.razorpay_payment_id,
      });
      return read(userId, bookingId);
    },

    /** `created` is false when this hold already had its booking. */
    async create(userId: string, holdId: string) {
      const { bookingId, created } = await reserve(userId, holdId);
      let booking = await read(userId, bookingId);
      if (booking.payment) return { booking, created };

      // Outside any transaction: a slow provider must not hold locks or a connection.
      let order;
      try {
        order = await withTimeout(
          gateway.createOrder({ amountPaise: booking.totalPaise, receipt: bookingId }),
          GATEWAY_TIMEOUT_MS,
          'Payment gateway timed out',
        );
      } catch (err) {
        logger.warn({ err: toLogSafeError(err), bookingId }, 'Could not create a payment order');
        await abandon(userId, holdId, bookingId);
        throw paymentProviderError(err);
      }
      await bookings.insertPayment(bookingId, gateway.provider, order);

      booking = await read(userId, bookingId);
      // Released while we were waiting for the provider.
      if (booking.status !== 'pending_payment') throw holdNotActive();
      return { booking, created };
    },
  };
}
