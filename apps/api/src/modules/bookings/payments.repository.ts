import type { BookingStatus, PaymentProvider, PaymentStatus, RefundStatus } from '@reservex/shared';
import type { DbExecutor } from '../../common/unit-of-work';

export interface OrderRow {
  paymentId: string;
  amountPaise: number;
  bookingId: string;
  userId: string;
  showId: string;
  holdId: string;
}

export interface RefundToSend {
  providerPaymentId: string;
  amountPaise: number;
  idempotencyKey: string;
}

/** State changes of payments and refunds. All times come from the database clock. */
export function createPaymentsRepository(db: DbExecutor) {
  return {
    async findOrder(providerOrderId: string): Promise<OrderRow | undefined> {
      const [row] = await db.$queryRaw<OrderRow[]>`
        select p.id as "paymentId", p.amount_paise as "amountPaise", b.id as "bookingId",
               b.user_id as "userId", b.show_id as "showId", b.hold_id as "holdId"
        from payments p join bookings b on b.id = p.booking_id
        where p.provider_order_id = ${providerOrderId} and not p.is_duplicate`;
      return row;
    },

    /**
     * Locks the booking and its payment until commit: finalizing is one at a time (I3).
     * Too late means paid after the grace time. Without a payment time, now counts.
     */
    async lock({ bookingId, paymentId }: OrderRow, paidAt?: Date) {
      const [booking] = await db.$queryRaw<{ status: BookingStatus; isTooLate: boolean }[]>`
        select status, coalesce(${paidAt ?? null}::timestamptz, now()) > grace_until as "isTooLate"
        from bookings where id = ${bookingId}::uuid for update`;
      const [payment] = await db.$queryRaw<
        { status: PaymentStatus; providerPaymentId: string | null }[]
      >`
        select status, provider_payment_id as "providerPaymentId"
        from payments where id = ${paymentId}::uuid for update`;
      return { booking: booking!, payment: payment! };
    },

    /**
     * A second capture on a paid order, kept as its own row so it can be refunded. Undefined if
     * this provider payment is already recorded.
     */
    async insertDuplicate(
      paymentId: string,
      providerPaymentId: string,
      amountPaise: number,
    ): Promise<string | undefined> {
      const [row] = await db.$queryRaw<{ id: string }[]>`
        insert into payments (booking_id, provider, provider_order_id, provider_payment_id,
                              amount_paise, status, is_duplicate)
        select booking_id, provider, provider_order_id, ${providerPaymentId},
               ${amountPaise}::int, 'captured', true
        from payments where id = ${paymentId}::uuid
        on conflict (provider_payment_id) do nothing
        returning id`;
      return row?.id;
    },

    async seatIds(bookingId: string): Promise<string[]> {
      const rows = await db.bookingSeat.findMany({
        where: { bookingId },
        select: { seatId: true },
      });
      return rows.map((row) => row.seatId);
    },

    async capture(paymentId: string, providerPaymentId: string): Promise<void> {
      await db.$executeRaw`
        update payments
        set status = 'captured', provider_payment_id = ${providerPaymentId},
            failure_reason = null, updated_at = now()
        where id = ${paymentId}::uuid`;
    },

    async setBookingStatus(bookingId: string, status: 'confirmed' | 'failed'): Promise<void> {
      await db.$executeRaw`
        update bookings
        set status = ${status},
            confirmed_at = case when ${status} = 'confirmed' then now() else confirmed_at end
        where id = ${bookingId}::uuid`;
    },

    async insertRefund(paymentId: string, amountPaise: number, reason: string): Promise<string> {
      const [row] = await db.$queryRaw<{ id: string }[]>`
        insert into refunds (payment_id, amount_paise, reason)
        values (${paymentId}::uuid, ${amountPaise}::int, ${reason})
        returning id`;
      return row!.id;
    },

    async markCancelled(bookingIds: string[]): Promise<string[]> {
      const rows = await db.$queryRaw<{ id: string }[]>`
        update bookings set status = 'cancelled', cancelled_at = now()
        where id = any(${bookingIds}::uuid[]) and status = 'confirmed'
        returning id`;
      return rows.map((row) => row.id);
    },

    /** The whole captured amount of each booking. */
    async insertRefundsFor(bookingIds: string[], reason: string): Promise<string[]> {
      const rows = await db.$queryRaw<{ id: string }[]>`
        insert into refunds (payment_id, amount_paise, reason)
        select id, amount_paise, ${reason} from payments
        where booking_id = any(${bookingIds}::uuid[]) and status = 'captured'
        on conflict (payment_id) do nothing
        returning id`;
      return rows.map((row) => row.id);
    },

    /** Locks the booking until commit. Another user's booking does not exist. */
    async lockOwnForCancel(userId: string, bookingId: string, cutoffHours: number) {
      const [row] = await db.$queryRaw<
        { status: BookingStatus; showId: string; isOpen: boolean }[]
      >`
        select b.status, b.show_id as "showId",
               s.starts_at - now() >= make_interval(hours => ${cutoffHours}::int) as "isOpen"
        from bookings b join shows s on s.id = b.show_id
        where b.id = ${bookingId}::uuid and b.user_id = ${userId}::uuid
        for update of b`;
      return row;
    },

    /** For an admin: any booking, with its refund if it has one. */
    async lockForRefund(bookingId: string) {
      const [booking] = await db.$queryRaw<{ status: BookingStatus; showId: string }[]>`
        select status, show_id as "showId" from bookings
        where id = ${bookingId}::uuid for update`;
      if (!booking) return undefined;
      return { ...booking, refund: await this.findRefundOf(bookingId) };
    },

    async findRefundOf(bookingId: string) {
      const [row] = await db.$queryRaw<{ id: string; status: RefundStatus }[]>`
        select r.id, r.status from refunds r join payments p on p.id = r.payment_id
        where p.booking_id = ${bookingId}::uuid and not p.is_duplicate
        order by r.created_at desc limit 1`;
      return row;
    },

    /** Refunds the provider rejected go back in the queue, as new attempts. */
    async resetFailedRefunds(bookingId: string): Promise<string[]> {
      const rows = await db.$queryRaw<{ id: string }[]>`
        update refunds r set status = 'pending', provider_refund_id = null, updated_at = now()
        from payments p
        where p.id = r.payment_id and p.booking_id = ${bookingId}::uuid and r.status = 'failed'
        returning r.id`;
      return rows.map((row) => row.id);
    },

    /** Pending bookings of cancelled shows: a payment that still arrives is refunded. */
    async cancelPendingForShows(showIds: string[]): Promise<void> {
      await db.$executeRaw`
        update bookings set status = 'cancelled', cancelled_at = now()
        where show_id = any(${showIds}::uuid[]) and status = 'pending_payment'`;
    },

    async confirmedOfShows(showIds: string[]): Promise<string[]> {
      const rows = await db.$queryRaw<{ id: string }[]>`
        select id from bookings
        where show_id = any(${showIds}::uuid[]) and status = 'confirmed'
        order by id for update`;
      return rows.map((row) => row.id);
    },

    /** An attempt failed. The order stays payable, so this never undoes a capture. */
    async markAttemptFailed(providerOrderId: string, reason: string): Promise<void> {
      await db.$executeRaw`
        update payments set status = 'failed', failure_reason = ${reason}, updated_at = now()
        where provider_order_id = ${providerOrderId} and status = 'created'`;
    },

    async findRefundToSend(refundId: string): Promise<RefundToSend | undefined> {
      // A new attempt after a rejection needs a new idempotency key, or the old answer returns.
      const [row] = await db.$queryRaw<RefundToSend[]>`
        select p.provider_payment_id as "providerPaymentId", r.amount_paise as "amountPaise",
               case when r.updated_at > r.created_at
                    then 'refund-' || r.id || '-' || (extract(epoch from r.updated_at) * 1000)::bigint
                    else 'refund-' || r.id end as "idempotencyKey"
        from refunds r join payments p on p.id = r.payment_id
        where r.id = ${refundId}::uuid and r.status = 'pending' and r.provider_refund_id is null`;
      return row;
    },

    /** Refunds no provider has heard of yet, old enough that their job should have run. */
    async unsentRefunds(limit: number): Promise<string[]> {
      const rows = await db.$queryRaw<{ id: string }[]>`
        select id from refunds
        where status = 'pending' and provider_refund_id is null
          and created_at < now() - interval '1 minute'
        order by created_at limit ${limit}`;
      return rows.map((row) => row.id);
    },

    /**
     * Whatever changes a refund's verdict must take this lock first. Finalizing locks the booking,
     * then its payment; going the other way round deadlocks with it.
     */
    async lockBookingOfPayment(providerPaymentId: string): Promise<void> {
      await db.$executeRaw`
        select 1 from bookings
        where id = (select booking_id from payments
                    where provider_payment_id = ${providerPaymentId})
        for update`;
    },

    async saveProviderRefundId(refundId: string, providerRefundId: string): Promise<void> {
      await db.$executeRaw`
        update refunds set provider_refund_id = ${providerRefundId}, updated_at = now()
        where id = ${refundId}::uuid and provider_refund_id is null`;
    },

    /**
     * Records the provider's verdict. 'processed' is final. The payment id also finds the refund,
     * for a webhook that overtakes the reply to our own request.
     */
    async settleRefund(
      refund: { providerRefundId: string; providerPaymentId: string },
      status: RefundStatus,
    ): Promise<void> {
      await this.lockBookingOfPayment(refund.providerPaymentId);
      const [row] = await db.$queryRaw<{ paymentId: string }[]>`
        update refunds r
        set status = ${status}, provider_refund_id = ${refund.providerRefundId}, updated_at = now()
        from payments p
        where p.id = r.payment_id and r.status <> 'processed'
          and (r.provider_refund_id = ${refund.providerRefundId}
               or (r.provider_refund_id is null
                   and p.provider_payment_id = ${refund.providerPaymentId}))
        returning r.payment_id as "paymentId"`;
      if (!row || status !== 'processed') return;

      await db.$executeRaw`
        update payments set status = 'refunded', updated_at = now()
        where id = ${row.paymentId}::uuid`;
      await db.$executeRaw`
        update bookings b set status = 'refunded' from payments p
        where p.id = ${row.paymentId}::uuid and b.id = p.booking_id and not p.is_duplicate
          and b.status in ('cancelled', 'failed')`;
    },

    /** Orders of the last day whose payment we may have missed. */
    async ordersToReconcile(provider: PaymentProvider, limit: number): Promise<string[]> {
      const rows = await db.$queryRaw<{ orderId: string }[]>`
        select p.provider_order_id as "orderId"
        from payments p join bookings b on b.id = p.booking_id
        where p.provider = ${provider} and p.status in ('created', 'failed')
          and b.status in ('pending_payment', 'expired', 'cancelled')
          and p.created_at > now() - interval '24 hours'
          and p.created_at < now() - interval '1 minute'
        order by p.created_at desc limit ${limit}`;
      return rows.map((row) => row.orderId);
    },
  };
}
