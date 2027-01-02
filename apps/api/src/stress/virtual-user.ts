import { bookingSchema, bookingTicketsSchema, holdSchema } from '@reservex/shared';
import type { Pool } from 'pg';
import type { createFakePaymentGateway } from '../common/payments/fake-payment-gateway';
import type { Client, Reply } from './client';
import type { Random } from './random';
import type { Actor, World } from './world';

export interface Shared {
  world: World;
  client: Client;
  pool: Pool;
  gateway: ReturnType<typeof createFakePaymentGateway>;
  seatsByShow: Map<string, string[]>;
  /** How often each ticket was let in. More than once is a failure. */
  admissions: Map<string, number>;
  /** Broken promises seen in replies, which no SQL query can see. */
  failures: string[];
}

interface Held {
  holdId: string;
  showId: string;
}

interface Booked extends Held {
  bookingId: string;
  orderId: string;
  amountPaise: number;
  /** A payment has been sent for it, whatever became of it. */
  isPaid: boolean;
}

/**
 * One customer doing random, sometimes badly timed things. Most requests are expected to be
 * refused now and then; what matters is what the database looks like afterwards.
 */
export function createVirtualUser(shared: Shared, actor: Actor, random: Random) {
  const { world, client, pool, gateway } = shared;
  const holds: Held[] = [];
  const bookings: Booked[] = [];

  /** The same request twice at once, as a double click sends it. */
  async function twice(path: string, body: object, field: string): Promise<Reply> {
    const key = crypto.randomUUID();
    const send = () => client.call(actor, 'POST', path, body, key);
    const replies = await Promise.all([send(), send()]);
    const made = replies
      .filter((reply) => reply.status === 201)
      .map((reply) => (reply.body as Record<string, unknown>)[field]);
    if (new Set(made).size > 1) {
      shared.failures.push(`One Idempotency-Key made two results on ${path}`);
    }
    return replies.find((reply) => reply.status === 201) ?? replies[0];
  }

  async function hold() {
    const showId = random.pick(world.showIds);
    const seatIds = random.sample(shared.seatsByShow.get(showId) ?? [], 1 + random.int(3));
    const path = `/shows/${showId}/holds`;
    const reply = random.chance(0.15)
      ? await twice(path, { seatIds }, 'id')
      : await client.call(actor, 'POST', path, { seatIds }, crypto.randomUUID());
    if (reply.status === 201) holds.push({ holdId: holdSchema.parse(reply.body).id, showId });
  }

  function forget(holdId: string) {
    const index = holds.findIndex((held) => held.holdId === holdId);
    if (index >= 0) holds.splice(index, 1);
  }

  /** Usually a booking in the expected state, sometimes any: the wrong moment is tested too. */
  function pickBooking(isPaid: boolean): Booked {
    const expected = bookings.filter((booking) => booking.isPaid === isPaid);
    return random.pick(expected.length > 0 && random.chance(0.85) ? expected : bookings);
  }

  async function book() {
    const held = random.pick(holds);
    const body = { holdId: held.holdId };
    const reply = random.chance(0.15)
      ? await twice('/bookings', body, 'id')
      : await client.call(actor, 'POST', '/bookings', body, crypto.randomUUID());
    if (reply.status !== 201 && reply.status !== 200) return;
    const booking = bookingSchema.parse(reply.body);
    // Now and then the hold is kept, to book or release it again.
    if (random.chance(0.9)) forget(held.holdId);
    if (!booking.payment || bookings.some((known) => known.bookingId === booking.id)) return;
    bookings.push({
      ...held,
      bookingId: booking.id,
      orderId: booking.payment.orderId,
      amountPaise: booking.totalPaise,
      isPaid: false,
    });
  }

  function verify(booking: Booked, paymentId: string) {
    return client.call(actor, 'POST', `/bookings/${booking.bookingId}/payment/verify`, {
      razorpay_order_id: booking.orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: gateway.signPayment(booking.orderId, paymentId),
    });
  }

  function captured(booking: Booked, paymentId: string, paidAt: Date, eventId: string) {
    return client.webhook(eventId, 'payment.captured', {
      payment: {
        entity: {
          id: paymentId,
          order_id: booking.orderId,
          amount: booking.amountPaise,
          created_at: Math.floor(paidAt.getTime() / 1000),
        },
      },
    });
  }

  /** As if this hold had run out `minutes` ago. Past 15, the grace time has gone too. */
  async function age(held: Held, minutes: number) {
    const db = await pool.connect();
    try {
      await db.query('begin');
      const { rowCount } = await db.query(
        `update seat_holds set expires_at = now() - make_interval(mins => $2)
         where id = $1 and status = 'active'`,
        [held.holdId, minutes],
      );
      if (rowCount) {
        // Hold, booking, seats in seat order: the order the API locks them in.
        await db.query(
          `update bookings
           set grace_until = now() - make_interval(mins => $2) + interval '15 minutes'
           where hold_id = $1`,
          [held.holdId, minutes],
        );
        await db.query('select 1 from show_seats where hold_id = $1 order by seat_id for update', [
          held.holdId,
        ]);
        await db.query(
          `update show_seats set held_until = now() - make_interval(mins => $2) where hold_id = $1`,
          [held.holdId, minutes],
        );
      }
      await db.query('commit');
    } catch (error) {
      await db.query('rollback');
      throw error;
    } finally {
      db.release();
    }
  }

  async function pay() {
    const booking = pickBooking(false);
    // A second payment for one booking is worth trying, but not most of the time.
    if (booking.isPaid && !random.chance(0.1)) return;
    booking.isPaid = true;
    const paymentId = `pay_stress_${crypto.randomUUID()}`;
    const event = () => `evt_${crypto.randomUUID()}`;
    const now = new Date();
    const modes = {
      callback: () => verify(booking, paymentId),
      webhook: () => captured(booking, paymentId, now, event()),
      race: () =>
        Promise.all([verify(booking, paymentId), captured(booking, paymentId, now, event())]),
      redelivered: () => {
        const id = event();
        return Promise.all([
          captured(booking, paymentId, now, id),
          captured(booking, paymentId, now, id),
        ]);
      },
      paidTwice: () =>
        Promise.all([
          verify(booking, paymentId),
          captured(booking, `${paymentId}_2`, now, event()),
        ]),
      failedFirst: () =>
        Promise.all([
          client.webhook(event(), 'payment.failed', {
            payment: {
              entity: {
                id: `${paymentId}_0`,
                order_id: booking.orderId,
                amount: booking.amountPaise,
              },
            },
          }),
          captured(booking, paymentId, now, event()),
        ]),
      late: async () => {
        await age(booking, 1 + random.int(30));
        return captured(booking, paymentId, new Date(), event());
      },
      // No callback and no webhook: only reconciliation can find this one.
      lost: () => {
        gateway.capture(booking.orderId, paymentId, booking.amountPaise);
        return Promise.resolve();
      },
    };
    await modes[random.pick(Object.keys(modes) as (keyof typeof modes)[])]();
  }

  async function release() {
    const held = random.pick(holds);
    await client.call(actor, 'DELETE', `/holds/${held.holdId}`);
    if (random.chance(0.9)) forget(held.holdId);
  }

  async function cancel() {
    const { bookingId } = pickBooking(true);
    // Rare: admin requests are rate limited per address.
    if (random.chance(0.95)) {
      await client.call(actor, 'POST', `/bookings/${bookingId}/cancel`);
    } else {
      await client.call(world.admin, 'POST', `/admin/bookings/${bookingId}/refund`);
    }
  }

  /** Two devices at the door scan one ticket at the same moment. */
  async function checkIn() {
    const booking = pickBooking(true);
    const reply = await client.call(actor, 'GET', `/bookings/${booking.bookingId}/tickets`);
    if (reply.status !== 200) return;
    const { tickets } = bookingTicketsSchema.parse(reply.body);
    if (tickets.length === 0) return;
    const ticket = random.pick(tickets);
    const scan = () =>
      client.call(world.organizer, 'POST', '/tickets/check-in', {
        showId: booking.showId,
        qrToken: ticket.qrToken,
      });
    for (const result of await Promise.all([scan(), scan()])) {
      if (result.status !== 200) continue;
      shared.admissions.set(ticket.id, (shared.admissions.get(ticket.id) ?? 0) + 1);
    }
  }

  const actions = [
    { weight: 30, ready: () => true, run: hold },
    { weight: 22, ready: () => holds.length > 0, run: book },
    { weight: 24, ready: () => bookings.length > 0, run: pay },
    { weight: 8, ready: () => holds.length > 0, run: release },
    { weight: 6, ready: () => holds.length > 0, run: () => age(random.pick(holds), 1) },
    { weight: 5, ready: () => bookings.length > 0, run: cancel },
    { weight: 8, ready: () => bookings.length > 0, run: checkIn },
  ];

  return {
    async step(): Promise<void> {
      const ready = actions.filter((action) => action.ready());
      let roll = random.int(ready.reduce((sum, action) => sum + action.weight, 0));
      const chosen = ready.find((action) => (roll -= action.weight) < 0)!;
      await chosen.run();
      // Old holds and bookings stay interesting for a while, then make room for new ones.
      if (holds.length > 6) holds.shift();
      if (bookings.length > 6) bookings.shift();
    },
  };
}
