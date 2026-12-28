import { bookingSchema, errorResponseSchema, holdSchema } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import { createFakePaymentGateway } from '../../common/payments/fake-payment-gateway';
import { createRazorpayGateway } from '../../common/payments/razorpay-gateway';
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
import { createPayments, RECONCILE_JOB } from './index';

const database = createTestDatabase();
const logger = buildSilentLogger();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
const gateway = createFakePaymentGateway();
const app = createApp({ env, logger, db: database.db, gateway });

let showId: string;
let seatIds: string[];
let token: string;

beforeEach(async () => {
  vi.restoreAllMocks();
  await database.reset();
  await createUnitOfWork(database.db)(async (tx) => {
    const fixture = await createShowFixture(tx);
    for (const section of fixture.sections) {
      await createShowsRepository(tx).setPrice(fixture.showId, section.id, 500_00);
    }
    await generateShowInventory(tx, fixture.showId);
    showId = fixture.showId;
  });
  const { rows } = await database.pool.query<{ seat_id: string }>(
    'select seat_id from show_seats order by seat_id',
  );
  seatIds = rows.map((row) => row.seat_id);
  token = await signedIn('asha');
});
afterAll(() => database.close());

async function signedIn(name: string) {
  const { id } = await createUsersRepository(database.db).upsertByEmail({
    email: `${name}@example.com`,
    passwordHash: 'not-a-real-hash',
    fullName: name,
    role: 'customer',
  });
  return `Bearer ${signAccessToken({ userId: id, role: 'customer' }, env.JWT_ACCESS_SECRET)}`;
}

const post = (path: string, body: object, as = token) =>
  request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', as)
    .set('Idempotency-Key', crypto.randomUUID())
    .send(body);

async function held(seats: string[], as = token) {
  const res = await post(`/shows/${showId}/holds`, { seatIds: seats }, as).expect(201);
  return holdSchema.parse(res.body);
}

async function booked(seats = seatIds.slice(0, 2), as = token) {
  const hold = await held(seats, as);
  const res = await post('/bookings', { holdId: hold.id }, as).expect(201);
  return bookingSchema.parse(res.body);
}

type Booked = Awaited<ReturnType<typeof booked>>;

function callback(booking: Booked, paymentId = 'pay_1') {
  const orderId = booking.payment!.orderId;
  return {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: gateway.signPayment(orderId, paymentId),
  };
}

const verify = (booking: Booked, body = callback(booking), as = token) =>
  post(`/bookings/${booking.id}/payment/verify`, body, as);

async function state() {
  const { rows } = await database.pool.query<{
    bookings: string[];
    payments: string[];
    refunds: string[];
    booked: number;
  }>(
    `select (select coalesce(array_agg(status order by created_at), '{}') from bookings) as bookings,
            (select coalesce(array_agg(status order by created_at), '{}') from payments) as payments,
            (select coalesce(array_agg(status), '{}') from refunds) as refunds,
            (select count(*) from show_seats where status = 'booked')::int as booked`,
  );
  return rows[0]!;
}

async function expireHold(booking: Booked) {
  await database.pool.query(
    `update seat_holds set expires_at = now() - interval '1 second'
     where id = (select hold_id from bookings where id = $1)`,
    [booking.id],
  );
  await database.pool.query(
    `update show_seats set held_until = now() - interval '1 second'
     where hold_id = (select hold_id from bookings where id = $1)`,
    [booking.id],
  );
}

const CONFIRMED = { bookings: ['confirmed'], payments: ['captured'], refunds: [], booked: 2 };

describe('POST /bookings/:id/payment/verify', () => {
  it('books the seats and converts the hold, however often it is called', async () => {
    const booking = await booked();

    const first = await verify(booking).expect(200);
    const second = await verify(booking).expect(200);

    expect(bookingSchema.parse(first.body).status).toBe('confirmed');
    expect(second.body).toMatchObject({ status: 'confirmed' });
    await expect(state()).resolves.toEqual(CONFIRMED);
    const { rows } = await database.pool.query('select status from seat_holds');
    expect(rows).toEqual([{ status: 'converted' }]);
  });

  it('applies one payment once under parallel calls', async () => {
    const booking = await booked();

    const results = await Promise.all(Array.from({ length: 5 }, () => verify(booking)));

    expect(results.map((res) => res.status)).toEqual([200, 200, 200, 200, 200]);
    await expect(state()).resolves.toEqual(CONFIRMED);
  });

  it('rejects a forged signature, and an order of another booking', async () => {
    const booking = await booked();
    const other = await booked([seatIds[5]!], await signedIn('ravi'));

    for (const body of [
      { ...callback(booking), razorpay_signature: 'forged' },
      { ...callback(booking), razorpay_payment_id: 'pay_other' },
      callback(other),
    ]) {
      const res = await verify(booking, body).expect(400);
      expect(errorResponseSchema.parse(res.body).error.code).toBe('INVALID_SIGNATURE');
    }
    await verify(booking, callback(booking), await signedIn('meera')).expect(404);

    expect((await state()).booked).toBe(0);
  });
});

describe('late payments', () => {
  it('confirms after the hold ran out if the seats are still free', async () => {
    const booking = await booked();
    await expireHold(booking);
    await createJobHandlers({ db: database.db, logger, qrSecret: env.QR_SECRET })[HOLD_SWEEP_JOB]!(
      {},
    );

    await verify(booking).expect(200);

    await expect(state()).resolves.toEqual(CONFIRMED);
  });

  it('fails and queues a refund if any seat went to someone else, booking none', async () => {
    const booking = await booked();
    await expireHold(booking);
    await held([seatIds[1]!], await signedIn('ravi'));

    const res = await verify(booking).expect(200);
    await verify(booking).expect(200);

    expect(res.body).toMatchObject({ status: 'failed' });
    await expect(state()).resolves.toEqual({
      bookings: ['failed'],
      payments: ['captured'],
      refunds: ['pending'],
      booked: 0,
    });
  });

  it('refunds a payment for a cancelled booking', async () => {
    const booking = await booked();
    const { rows } = await database.pool.query<{ hold_id: string }>('select hold_id from bookings');
    await request(app)
      .delete(`/api/v1/holds/${rows[0]!.hold_id}`)
      .set('Authorization', token)
      .expect(204);

    await verify(booking).expect(200);

    await expect(state()).resolves.toMatchObject({
      bookings: ['cancelled'],
      refunds: ['pending'],
      booked: 0,
    });
  });
});

describe('refunds and reconciliation', () => {
  async function refundDue() {
    const booking = await booked();
    await expireHold(booking);
    await held([seatIds[0]!], await signedIn('ravi'));
    await verify(booking).expect(200);
    await database.pool.query(`update refunds set created_at = now() - interval '2 minutes'`);
  }
  const jobs = () =>
    createJobHandlers({ db: database.db, logger, gateway, qrSecret: env.QR_SECRET });

  it('the sweeper sends a waiting refund once, and retries after a failure', async () => {
    await refundDue();
    const refund = vi.spyOn(gateway, 'refund');
    gateway.failNextCall();

    await jobs()[HOLD_SWEEP_JOB]!({});
    await jobs()[HOLD_SWEEP_JOB]!({});
    await jobs()[HOLD_SWEEP_JOB]!({});

    expect(refund).toHaveBeenCalledTimes(2);
    expect(refund.mock.calls[0]![0]).toEqual(refund.mock.calls[1]![0]);
    const { rows } = await database.pool.query('select provider_refund_id from refunds');
    expect(rows).toEqual([{ provider_refund_id: expect.stringMatching(/^rfnd_fake_/) as string }]);
  });

  it('a processed refund is final and marks the booking refunded', async () => {
    await refundDue();
    const payments = createPayments({
      db: database.db,
      gateway,
      logger,
      qrSecret: env.QR_SECRET,
      onSeatsChanged: () => Promise.resolve(),
    });
    const refund = { providerRefundId: 'rfnd_1', providerPaymentId: 'pay_1' };

    await payments.recordRefundResult(refund, 'processed');
    await payments.recordRefundResult(refund, 'failed');

    await expect(state()).resolves.toMatchObject({
      bookings: ['refunded'],
      payments: ['refunded'],
      refunds: ['processed'],
    });
  });

  it('reconciliation confirms a payment nobody reported', async () => {
    const booking = await booked();
    gateway.capture(booking.payment!.orderId, 'pay_1', booking.totalPaise);
    await database.pool.query(`update payments set created_at = now() - interval '2 minutes'`);

    await jobs()[RECONCILE_JOB]!({});

    await expect(state()).resolves.toEqual(CONFIRMED);
  });

  it('does not confirm an amount that differs from the order', async () => {
    const booking = await booked();
    gateway.capture(booking.payment!.orderId, 'pay_1', 100);
    await database.pool.query(`update payments set created_at = now() - interval '2 minutes'`);

    await jobs()[RECONCILE_JOB]!({});

    await expect(state()).resolves.toMatchObject({ bookings: ['pending_payment'], booked: 0 });
  });
});

describe('POST /bookings/:id/payment/simulate (fake provider only)', () => {
  it('hands the owner values that verify, then refuses a paid booking', async () => {
    const booking = await booked();
    const path = `/bookings/${booking.id}/payment/simulate`;

    await post(path, {}, await signedIn('ravi')).expect(404);
    const paid = await post(path, {}).expect(200);
    const res = await post(`/bookings/${booking.id}/payment/verify`, paid.body as object);

    expect(res.body).toMatchObject({ status: 'confirmed', holdId: booking.holdId });
    const again = await post(path, {}).expect(409);
    expect(again.body).toMatchObject({ error: { code: 'BOOKING_NOT_PAYABLE' } });
  });

  it('does not exist with a real provider', async () => {
    const real = createRazorpayGateway({ keyId: 'k', keySecret: 's', webhookSecret: 'w' });
    const other = createApp({ env, logger, db: database.db, gateway: real });

    await request(other)
      .post('/api/v1/bookings/00000000-0000-4000-8000-000000000000/payment/simulate')
      .set('Authorization', token)
      .expect(404);
  });
});
