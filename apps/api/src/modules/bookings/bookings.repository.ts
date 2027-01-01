import {
  CANCELLATION_CUTOFF_HOURS,
  type Booking,
  type BookingStatus,
  type PaymentProvider,
  type RefundStatus,
} from '@reservex/shared';
import type { Cursor } from '../../common/pagination';
import type { DbExecutor } from '../../common/unit-of-work';
import type { PaymentOrder } from '../../common/payments/payment-gateway';

/** A payment should still be honoured a little after the hold ran out (B6.6). */
const GRACE_MINUTES = 15;

export interface NewBooking {
  userId: string;
  showId: string;
  holdId: string;
  totalPaise: number;
  holdExpiresAt: Date;
  seats: { seatId: string; pricePaise: number }[];
}

interface BookingRow {
  id: string;
  showId: string;
  holdId: string;
  status: BookingStatus;
  totalPaise: number;
  expiresAt: Date;
  serverTime: Date;
  provider: PaymentProvider | null;
  orderId: string | null;
  amountPaise: number | null;
}

export interface MyBookingRow {
  id: string;
  status: BookingStatus;
  totalPaise: number;
  createdAt: Date;
  cursorTime: string;
  startsAt: Date;
  eventTitle: string;
  venueName: string;
  venueCity: string;
  seats: string[];
  canCancel: boolean;
  refundStatus: RefundStatus | null;
}

/** bookings, booking_seats and payments. All times come from the database clock. */
export function createBookingsRepository(db: DbExecutor) {
  return {
    findByHold(holdId: string) {
      return db.booking.findUnique({
        where: { holdId },
        select: { id: true, status: true, payments: { select: { id: true }, take: 1 } },
      });
    },

    /** Call inside a transaction: the booking and its seats belong together. */
    async insert({ seats, holdExpiresAt, ...booking }: NewBooking): Promise<string> {
      const [row] = await db.$queryRaw<{ id: string }[]>`
        insert into bookings (user_id, show_id, hold_id, total_paise, grace_until)
        values (${booking.userId}::uuid, ${booking.showId}::uuid, ${booking.holdId}::uuid,
                ${booking.totalPaise}::int,
                ${holdExpiresAt}::timestamptz + (${GRACE_MINUTES}::int * interval '1 minute'))
        returning id`;
      await db.bookingSeat.createMany({
        data: seats.map((seat) => ({ ...seat, bookingId: row!.id, showId: booking.showId })),
      });
      return row!.id;
    },

    /** Another user's booking does not exist. One past its grace time reads as expired. */
    async find(userId: string, bookingId: string): Promise<Booking | undefined> {
      const [row] = await db.$queryRaw<BookingRow[]>`
        select b.id, b.show_id as "showId", b.hold_id as "holdId",
               case when b.status = 'pending_payment' and b.grace_until < now() then 'expired'
                    else b.status end as status,
               b.total_paise as "totalPaise", h.expires_at as "expiresAt", now() as "serverTime",
               p.provider, p.provider_order_id as "orderId", p.amount_paise as "amountPaise"
        from bookings b
        join seat_holds h on h.id = b.hold_id
        left join lateral (
          select provider, provider_order_id, amount_paise from payments
          where booking_id = b.id and not is_duplicate order by created_at desc limit 1
        ) p on true
        where b.id = ${bookingId}::uuid and b.user_id = ${userId}::uuid`;
      if (!row) return undefined;

      const seats = await db.$queryRaw<Booking['seats']>`
        select bs.seat_id as "seatId", sc.name as "sectionName", se.row_label as "rowLabel",
               se.seat_number as "seatNumber", bs.price_paise as "pricePaise"
        from booking_seats bs
        join seats se on se.id = bs.seat_id
        join sections sc on sc.id = se.section_id
        where bs.booking_id = ${bookingId}::uuid
        order by se.y, se.x`;

      return {
        id: row.id,
        showId: row.showId,
        holdId: row.holdId,
        status: row.status,
        totalPaise: row.totalPaise,
        expiresAt: row.expiresAt.toISOString(),
        serverTime: row.serverTime.toISOString(),
        seats,
        payment:
          row.provider === null
            ? null
            : {
                provider: row.provider,
                orderId: row.orderId!,
                amountPaise: row.amountPaise!,
                currency: 'INR',
                keyId: null,
              },
      };
    },

    /** Newest first, one more than `limit` so the caller knows whether there is a next page. */
    listOwn(userId: string, limit: number, after?: Cursor): Promise<MyBookingRow[]> {
      return db.$queryRaw<MyBookingRow[]>`
        select b.id,
               case when b.status = 'pending_payment' and b.grace_until < now() then 'expired'
                    else b.status end as status,
               b.total_paise as "totalPaise", b.created_at as "createdAt",
               to_char(b.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                 as "cursorTime",
               s.starts_at as "startsAt", e.title as "eventTitle",
               v.name as "venueName", v.city as "venueCity",
               array(select se.row_label || se.seat_number
                     from booking_seats bs join seats se on se.id = bs.seat_id
                     where bs.booking_id = b.id order by se.y, se.x) as seats,
               (b.status = 'confirmed'
                and s.starts_at - now()
                    >= make_interval(hours => ${CANCELLATION_CUTOFF_HOURS}::int)
                and not exists (select 1 from tickets t
                                where t.booking_id = b.id and t.status = 'used')) as "canCancel",
               (select r.status from refunds r join payments p on p.id = r.payment_id
                where p.booking_id = b.id and not p.is_duplicate
                order by r.created_at desc limit 1) as "refundStatus"
        from bookings b
        join shows s on s.id = b.show_id
        join events e on e.id = s.event_id
        join venues v on v.id = s.venue_id
        where b.user_id = ${userId}::uuid
          and (${after?.t ?? null}::timestamptz is null
               or (b.created_at, b.id) < (${after?.t ?? null}::timestamptz, ${after?.id ?? null}::uuid))
        order by b.created_at desc, b.id desc
        limit ${limit + 1}`;
    },

    /** Undefined unless the booking is this user's and the order is the booking's. */
    findOwnOrder(userId: string, bookingId: string, providerOrderId: string) {
      return db.payment.findFirst({
        where: { bookingId, providerOrderId, booking: { userId } },
        select: { providerOrderId: true },
      });
    },

    /** Does nothing if a concurrent request has already stored an open order. */
    async insertPayment(
      bookingId: string,
      provider: PaymentProvider,
      order: PaymentOrder,
    ): Promise<void> {
      await db.$executeRaw`
        insert into payments (booking_id, provider, provider_order_id, amount_paise)
        values (${bookingId}::uuid, ${provider}, ${order.providerOrderId},
                ${order.amountPaise}::int)
        on conflict (booking_id) where status = 'created' do nothing`;
    },

    /** Fails a booking that never got an order. False if it has one, or has moved on. */
    async failWithoutOrder(bookingId: string): Promise<boolean> {
      const changed = await db.$executeRaw`
        update bookings set status = 'failed'
        where id = ${bookingId}::uuid and status = 'pending_payment'
          and not exists (select 1 from payments where booking_id = ${bookingId}::uuid)`;
      return changed === 1;
    },

    async cancelPendingForHold(holdId: string): Promise<void> {
      await db.$executeRaw`
        update bookings set status = 'cancelled', cancelled_at = now()
        where hold_id = ${holdId}::uuid and status = 'pending_payment'`;
    },

    /** Returns how many it expired, at most `limit`. Locked rows wait for the next run. */
    expirePastGrace(limit: number): Promise<number> {
      return db.$executeRaw`
        with due as (
          select id from bookings
          where status = 'pending_payment' and grace_until < now()
          order by grace_until
          limit ${limit}
          for update skip locked
        )
        update bookings b set status = 'expired' from due where b.id = due.id`;
    },
  };
}
