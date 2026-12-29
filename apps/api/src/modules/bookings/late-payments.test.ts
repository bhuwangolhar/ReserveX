import {
  adminRefundSchema,
  bookingSchema,
  holdSchema,
  myBookingListSchema,
} from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { createFakePaymentGateway } from '../../common/payments/fake-payment-gateway';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createJobHandlers } from '../../jobs';
import { createTestDatabase } from '../../test/database';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { signAccessToken } from '../auth';
import { HOLD_SWEEP_JOB } from '../holds';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';
import { RECONCILE_JOB, REFUND_JOB } from './index';

const database = createTestDatabase();
const logger = buildSilentLogger();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
const gateway = createFakePaymentGateway();
const app = createApp({ env, logger, db: database.db, gateway });
const jobs = () => createJobHandlers({ db: database.db, logger, gateway, qrSecret: env.QR_SECRET });

let showId: string;
let seatIds: string[];
let asha: string;
let ravi: string;
let admin: string;

async function signedIn(name: string, role: 'customer' | 'admin' = 'customer') {
  const { id } = await createUsersRepository(database.db).upsertByEmail({
    email: `${name}@example.com`,
    passwordHash: 'not-a-real-hash',
    fullName: name,
    role,
  });
  return `Bearer ${signAccessToken({ userId: id, role }, env.JWT_ACCESS_SECRET)}`;
}

beforeEach(async () => {
  await database.reset();
  await createUnitOfWork(database.db)(async (tx) => {
    const fixture = await createShowFixture(tx);
    for (const section of fixture.sections) {
      await createShowsRepository(tx).setPrice(fixture.showId, section.id, 500_00);
    }
    await generateShowInventory(tx, fixture.showId);
    showId = fixture.showId;
  });
  // Far enough ahead to be cancellable.
  await database.pool.query(
    `update shows set starts_at = now() + interval '72 hours',
       ends_at = now() + interval '73 hours'`,
  );
  const { rows } = await database.pool.query<{ seat_id: string }>(
    'select seat_id from show_seats order by seat_id',
  );
  seatIds = rows.map((row) => row.seat_id);
  asha = await signedIn('asha');
  ravi = await signedIn('ravi');
  admin = await signedIn('boss', 'admin');
});
afterAll(() => database.close());

const post = (path: string, as = asha, body: object = {}) =>
  request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', as)
    .set('Idempotency-Key', crypto.randomUUID())
    .send(body);

async function booked(seats = seatIds.slice(0, 2), as = asha) {
  const hold = await post(`/shows/${showId}/holds`, as, { seatIds: seats }).expect(201);
  const res = await post('/bookings', as, { holdId: holdSchema.parse(hold.body).id }).expect(201);
  return bookingSchema.parse(res.body);
}

type Booked = Awaited<ReturnType<typeof booked>>;

const verify = (booking: Booked, paymentId: string) => {
  const orderId = booking.payment!.orderId;
  return post(`/bookings/${booking.id}/payment/verify`, asha, {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: gateway.signPayment(orderId, paymentId),
  });
};

let events = 0;
function webhook(event: string, booking: Booked, paymentId: string, paidAt?: Date) {
  const body = Buffer.from(
    JSON.stringify({
      event,
      payload: {
        payment: {
          entity: {
            id: paymentId,
            order_id: booking.payment!.orderId,
            amount: booking.totalPaise,
            ...(paidAt && { created_at: Math.floor(paidAt.getTime() / 1000) }),
          },
        },
      },
    }),
  );
  events += 1;
  return request(app)
    .post('/api/v1/webhooks/razorpay')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', gateway.signWebhook(body))
    .set('X-Razorpay-Event-Id', `evt_late_${events}`)
    .send(body.toString());
}

async function state() {
  const { rows } = await database.pool.query<{
    bookings: string[];
    payments: string[];
    refunds: string[];
    booked: number;
  }>(
    `select (select coalesce(array_agg(status order by created_at), '{}') from bookings) as bookings,
            (select coalesce(array_agg(status order by is_duplicate, created_at), '{}')
               from payments) as payments,
            (select coalesce(array_agg(reason order by reason), '{}') from refunds) as refunds,
            (select count(*) from show_seats where status = 'booked')::int as booked`,
  );
  return rows[0]!;
}

/** Moves the hold and the grace time into the past: the hold ran out `minutes` ago. */
async function holdEndedAgo(minutes: number) {
  await database.pool.query(
    `update seat_holds set expires_at = now() - make_interval(mins => $1)`,
    [minutes],
  );
  await database.pool.query(
    `update show_seats set held_until = now() - make_interval(mins => $1) where status = 'held'`,
    [minutes],
  );
  await database.pool.query(
    `update bookings set grace_until = now() - make_interval(mins => $1) + interval '15 minutes'`,
    [minutes],
  );
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

const mine = async () =>
  myBookingListSchema.parse(
    (await request(app).get('/api/v1/me/bookings').set('Authorization', asha).expect(200)).body,
  ).items[0]!;

describe('the grace time', () => {
  it('still books free seats shortly after the hold ran out', async () => {
    const booking = await booked();
    await holdEndedAgo(10);
    await jobs()[HOLD_SWEEP_JOB]!({});

    await verify(booking, 'pay_1').expect(200);

    await expect(state()).resolves.toMatchObject({ bookings: ['confirmed'], booked: 2 });
  });

  it('refunds a payment made after it, even if the seats are free', async () => {
    const booking = await booked();
    await holdEndedAgo(20);
    await jobs()[HOLD_SWEEP_JOB]!({});

    const res = await verify(booking, 'pay_1').expect(200);
    await verify(booking, 'pay_1').expect(200);

    expect(res.body).toMatchObject({ status: 'failed' });
    await expect(state()).resolves.toEqual({
      bookings: ['failed'],
      payments: ['captured'],
      refunds: ['paid_too_late'],
      booked: 0,
    });
  });

  it('counts when the customer paid, not when the webhook arrived', async () => {
    const booking = await booked();
    await holdEndedAgo(20);

    // Paid 19 minutes ago, inside the grace time; delivered only now.
    await webhook('payment.captured', booking, 'pay_1', minutesAgo(19)).expect(200);

    await expect(state()).resolves.toMatchObject({ bookings: ['confirmed'], refunds: [] });
  });

  it('applies the same rule during reconciliation', async () => {
    const booking = await booked();
    await holdEndedAgo(20);
    gateway.capture(booking.payment!.orderId, 'pay_1', booking.totalPaise, minutesAgo(1));
    await database.pool.query(`update payments set created_at = now() - interval '2 minutes'`);

    await jobs()[RECONCILE_JOB]!({});

    await expect(state()).resolves.toMatchObject({
      bookings: ['failed'],
      refunds: ['paid_too_late'],
      booked: 0,
    });
  });
});

describe('a failed payment that is retried', () => {
  it('confirms on the second attempt', async () => {
    const booking = await booked();

    await webhook('payment.failed', booking, 'pay_1').expect(200);
    await expect(state()).resolves.toMatchObject({
      bookings: ['pending_payment'],
      payments: ['failed'],
    });
    await verify(booking, 'pay_2').expect(200);

    await expect(state()).resolves.toEqual({
      bookings: ['confirmed'],
      payments: ['captured'],
      refunds: [],
      booked: 2,
    });
  });

  it('ignores the failure report if it arrives after the success', async () => {
    const booking = await booked();

    await verify(booking, 'pay_2').expect(200);
    await webhook('payment.failed', booking, 'pay_1').expect(200);

    await expect(state()).resolves.toMatchObject({
      bookings: ['confirmed'],
      payments: ['captured'],
    });
  });
});

describe('a double payment', () => {
  const REFUNDED_ONCE = {
    bookings: ['confirmed'],
    payments: ['captured', 'captured'],
    refunds: ['duplicate_payment'],
    booked: 2,
  };

  it('keeps the booking and refunds the second payment once', async () => {
    const booking = await booked();
    await verify(booking, 'pay_1').expect(200);

    await webhook('payment.captured', booking, 'pay_2').expect(200);
    await webhook('order.paid', booking, 'pay_2').expect(200);
    await verify(booking, 'pay_2').expect(200);

    await expect(state()).resolves.toEqual(REFUNDED_ONCE);
    await expect(mine()).resolves.toMatchObject({
      status: 'confirmed',
      canCancel: true,
      refundStatus: null,
    });
  });

  it('books once when both payments are reported at the same moment', async () => {
    const booking = await booked();

    await Promise.all(['pay_1', 'pay_2', 'pay_2'].map((id) => verify(booking, id).expect(200)));

    await expect(state()).resolves.toEqual(REFUNDED_ONCE);
  });

  it('is found by reconciliation when nobody reported either', async () => {
    const booking = await booked();
    gateway.capture(booking.payment!.orderId, 'pay_1', booking.totalPaise, minutesAgo(3));
    gateway.capture(booking.payment!.orderId, 'pay_2', booking.totalPaise, minutesAgo(2));
    await database.pool.query(`update payments set created_at = now() - interval '5 minutes'`);

    await jobs()[RECONCILE_JOB]!({});

    await expect(state()).resolves.toEqual(REFUNDED_ONCE);
  });

  it('leaves the booking confirmed when the extra money is back', async () => {
    const booking = await booked();
    await verify(booking, 'pay_1').expect(200);
    await verify(booking, 'pay_2').expect(200);
    const { rows } = await database.pool.query<{ id: string }>('select id from refunds');

    await jobs()[REFUND_JOB]!({ refundId: rows[0]!.id });
    await database.pool.query(`update refunds set status = 'failed'`);
    // The admin's retry resends the rejected refund and cancels nothing.
    const res = await post(`/admin/bookings/${booking.id}/refund`, admin).expect(200);

    expect(adminRefundSchema.parse(res.body)).toMatchObject({
      status: 'confirmed',
      refundStatus: null,
    });
    await expect(state()).resolves.toEqual(REFUNDED_ONCE);
    const refunds = await database.pool.query('select status from refunds');
    expect(refunds.rows).toEqual([{ status: 'pending' }]);
  });

  it('does not mark a cancelled booking refunded before its own refund is done', async () => {
    const booking = await booked();
    await verify(booking, 'pay_1').expect(200);
    await verify(booking, 'pay_2').expect(200);
    await post(`/bookings/${booking.id}/cancel`).expect(200);
    const body = Buffer.from(
      JSON.stringify({
        event: 'refund.processed',
        payload: { refund: { entity: { id: 'rfnd_extra', payment_id: 'pay_2' } } },
      }),
    );

    await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', gateway.signWebhook(body))
      .set('X-Razorpay-Event-Id', 'evt_extra_refund')
      .send(body.toString())
      .expect(200);

    await expect(state()).resolves.toMatchObject({ bookings: ['cancelled'] });
    await expect(mine()).resolves.toMatchObject({ refundStatus: 'pending' });
  });

  it('refunds both when the first one bought nothing', async () => {
    const booking = await booked();
    await holdEndedAgo(10);
    await post(`/shows/${showId}/holds`, ravi, { seatIds: seatIds.slice(0, 1) }).expect(201);

    await verify(booking, 'pay_1').expect(200);
    await verify(booking, 'pay_2').expect(200);

    await expect(state()).resolves.toMatchObject({
      bookings: ['failed'],
      refunds: ['duplicate_payment', 'seats_unavailable'],
      booked: 0,
    });
  });
});

describe('a refund result that arrives while its payment is being reported again', () => {
  /** Waits until a request is queued behind a row lock. */
  async function someoneIsWaiting() {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const { rows } = await database.pool.query(
        `select 1 from pg_stat_activity
         where datname = current_database() and wait_event_type = 'Lock'`,
      );
      if (rows.length > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Nothing waited for the lock');
  }

  it('waits for the booking instead of deadlocking', async () => {
    const booking = await booked();
    await holdEndedAgo(20);
    await verify(booking, 'pay_1').expect(200);
    const body = Buffer.from(
      JSON.stringify({
        event: 'refund.processed',
        payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1' } } },
      }),
    );

    // Stands in for finalizing: the booking is locked first, its payment second.
    const finalizing = await database.pool.connect();
    try {
      await finalizing.query('begin');
      await finalizing.query('select 1 from bookings where id = $1 for update', [booking.id]);
      const delivery = request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('X-Razorpay-Signature', gateway.signWebhook(body))
        .set('X-Razorpay-Event-Id', 'evt_refund_1')
        .send(body.toString())
        .then((res) => res.status);
      await someoneIsWaiting();

      await finalizing.query('select 1 from payments where booking_id = $1 for update', [
        booking.id,
      ]);
      await finalizing.query('commit');
      await expect(delivery).resolves.toBe(200);
    } finally {
      await finalizing.query('rollback');
      finalizing.release();
    }
    await expect(state()).resolves.toMatchObject({
      bookings: ['refunded'],
      payments: ['refunded'],
    });
  });
});
