import {
  adminRefundSchema,
  bookingSchema,
  eventCancellationSchema,
  holdSchema,
  myBookingListSchema,
} from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { createFakePaymentGateway } from '../../common/payments/fake-payment-gateway';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createTestDatabase } from '../../test/database';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { signAccessToken } from '../auth';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';
import { createBookingJobs, REFUND_JOB } from './index';

const database = createTestDatabase();
const logger = buildSilentLogger();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
const gateway = createFakePaymentGateway();
const app = createApp({ env, logger, db: database.db, gateway });
const jobs = createBookingJobs({
  db: database.db,
  logger,
  gateway,
  onSeatsChanged: () => Promise.resolve(),
  qrSecret: env.QR_SECRET,
});

const PRICE = 500_00;
let showId: string;
let eventId: string;
let seatIds: string[];
let asha: string;
let ravi: string;
let admin: string;

async function user(name: string, role: 'customer' | 'admin') {
  const { id } = await createUsersRepository(database.db).upsertByEmail({
    email: `${name}@example.com`,
    passwordHash: 'not-a-real-hash',
    fullName: name,
    role,
  });
  return `Bearer ${signAccessToken({ userId: id, role }, env.JWT_ACCESS_SECRET)}`;
}

const sql = async <T extends object>(text: string, values: unknown[] = []) =>
  (await database.pool.query<T>(text, values)).rows;

const startsIn = (hours: number) =>
  sql(
    `update shows set starts_at = now() + make_interval(hours => $1),
       ends_at = now() + make_interval(hours => $1 + 1)`,
    [hours],
  );

beforeEach(async () => {
  await database.reset();
  await createUnitOfWork(database.db)(async (tx) => {
    const fixture = await createShowFixture(tx);
    for (const section of fixture.sections) {
      await createShowsRepository(tx).setPrice(fixture.showId, section.id, PRICE);
    }
    await generateShowInventory(tx, fixture.showId);
    showId = fixture.showId;
  });
  await startsIn(72);
  seatIds = (await sql<{ seat_id: string }>('select seat_id from show_seats order by seat_id')).map(
    (row) => row.seat_id,
  );
  eventId = (await sql<{ id: string }>('select id from events'))[0]!.id;
  asha = await user('asha', 'customer');
  ravi = await user('ravi', 'customer');
  admin = await user('boss', 'admin');
});
afterAll(() => database.close());

const post = (path: string, as: string, body: object = {}) =>
  request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', as)
    .set('Idempotency-Key', crypto.randomUUID())
    .send(body);

async function pending(as = asha, seats = seatIds.slice(0, 2)) {
  const hold = await post(`/shows/${showId}/holds`, as, { seatIds: seats }).expect(201);
  const res = await post('/bookings', as, { holdId: holdSchema.parse(hold.body).id }).expect(201);
  return bookingSchema.parse(res.body);
}

async function pay(id: string, as = asha) {
  const paid = await post(`/bookings/${id}/payment/simulate`, as).expect(200);
  return paid.body as object;
}

async function confirmed(as = asha, seats = seatIds.slice(0, 2)) {
  const { id } = await pending(as, seats);
  await post(`/bookings/${id}/payment/verify`, as, await pay(id, as)).expect(200);
  return id;
}

const cancel = (id: string, as = asha) => post(`/bookings/${id}/cancel`, as);

const state = async () => ({
  bookings: (await sql<{ status: string }>('select status from bookings order by created_at')).map(
    (row) => row.status,
  ),
  taken: (await sql(`select 1 from show_seats where status <> 'available'`)).length,
  validTickets: (await sql(`select 1 from tickets where status = 'valid'`)).length,
  refunds: (await sql<{ status: string }>('select status from refunds')).map((row) => row.status),
});

const refundRow = async () =>
  (await sql<{ id: string; provider_refund_id: string | null }>('select * from refunds'))[0]!;

const mine = async () =>
  myBookingListSchema.parse(
    (await request(app).get('/api/v1/me/bookings').set('Authorization', asha).expect(200)).body,
  ).items[0]!;

describe('POST /bookings/:id/cancel', () => {
  it('frees the seats, voids the tickets and records one refund', async () => {
    const id = await confirmed();
    await expect(mine()).resolves.toMatchObject({ canCancel: true, refundStatus: null });

    const res = await cancel(id).expect(200);

    expect(bookingSchema.parse(res.body).status).toBe('cancelled');
    await expect(state()).resolves.toEqual({
      bookings: ['cancelled'],
      taken: 0,
      validTickets: 0,
      refunds: ['pending'],
    });
    await expect(mine()).resolves.toMatchObject({ canCancel: false, refundStatus: 'pending' });
  });

  it('changes nothing when repeated, even in parallel', async () => {
    const id = await confirmed();

    const both = await Promise.all([cancel(id), cancel(id)]);
    await cancel(id).expect(200);

    expect(both.map((res) => res.status)).toEqual([200, 200]);
    expect((await state()).refunds).toHaveLength(1);
  });

  it('lets someone else buy the freed seats, with tickets of their own', async () => {
    await cancel(await confirmed()).expect(200);

    await confirmed(ravi);

    await expect(state()).resolves.toMatchObject({
      bookings: ['cancelled', 'confirmed'],
      validTickets: 2,
    });
  });

  it('is refused inside the last 24 hours', async () => {
    const id = await confirmed();
    await startsIn(23);
    await expect(mine()).resolves.toMatchObject({ canCancel: false });

    const res = await cancel(id).expect(409);

    expect(res.body).toMatchObject({ error: { code: 'BOOKING_NOT_CANCELLABLE' } });
    await expect(state()).resolves.toMatchObject({ bookings: ['confirmed'], refunds: [] });
  });

  it('is refused for an unpaid booking and hidden from other users', async () => {
    const { id } = await pending();

    await cancel(id).expect(409);
    await cancel(id, ravi).expect(404);
  });

  it('ignores a repeated payment report afterwards', async () => {
    const { id } = await pending();
    const report = await pay(id);
    await post(`/bookings/${id}/payment/verify`, asha, report).expect(200);
    await cancel(id).expect(200);

    await post(`/bookings/${id}/payment/verify`, asha, report).expect(200);

    await expect(state()).resolves.toMatchObject({ bookings: ['cancelled'], taken: 0 });
    expect((await state()).refunds).toHaveLength(1);
  });
});

describe('the refund', () => {
  it('is sent by a job that can be retried, and settled by the webhook', async () => {
    const id = await confirmed();
    await cancel(id).expect(200);
    const { id: refundId } = await refundRow();

    gateway.failNextCall();
    await expect(jobs.handlers[REFUND_JOB]!({ refundId })).rejects.toThrow();
    await jobs.handlers[REFUND_JOB]!({ refundId });
    const sent = await refundRow();
    expect(sent.provider_refund_id).toMatch(/^rfnd_fake_/);

    const payment = (await sql<{ provider_payment_id: string }>('select * from payments'))[0]!;
    const body = Buffer.from(
      JSON.stringify({
        event: 'refund.processed',
        payload: {
          refund: {
            entity: { id: sent.provider_refund_id, payment_id: payment.provider_payment_id },
          },
        },
      }),
    );
    await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', gateway.signWebhook(body))
      .set('X-Razorpay-Event-Id', 'evt_refund_1')
      .send(body.toString())
      .expect(200);

    await expect(state()).resolves.toMatchObject({
      bookings: ['refunded'],
      refunds: ['processed'],
    });
  });

  it('can be sent again by an admin after the provider rejected it', async () => {
    const id = await confirmed();
    await cancel(id).expect(200);
    const { id: refundId } = await refundRow();
    await jobs.handlers[REFUND_JOB]!({ refundId });
    const first = (await refundRow()).provider_refund_id;
    await sql(`update refunds set status = 'failed', updated_at = now()`);

    const res = await post(`/admin/bookings/${id}/refund`, admin).expect(200);
    await jobs.handlers[REFUND_JOB]!({ refundId });

    expect(adminRefundSchema.parse(res.body)).toMatchObject({ refundStatus: 'pending' });
    // A new attempt, so the provider must not replay the rejected one.
    expect((await refundRow()).provider_refund_id).not.toBe(first);
  });
});

describe('admin', () => {
  it('can refund inside the last 24 hours', async () => {
    const id = await confirmed();
    await startsIn(1);

    const res = await post(`/admin/bookings/${id}/refund`, admin).expect(200);

    expect(adminRefundSchema.parse(res.body)).toEqual({
      bookingId: id,
      status: 'cancelled',
      refundStatus: 'pending',
    });
    await expect(state()).resolves.toMatchObject({ taken: 0, validTickets: 0 });
  });

  it('cancels an event: bookings refunded, holds released, nothing left on sale', async () => {
    await confirmed();
    const unpaid = await pending(ravi, seatIds.slice(2, 3));
    const report = await pay(unpaid.id, ravi);
    const late = await user('meera', 'customer');
    await post(`/shows/${showId}/holds`, late, { seatIds: seatIds.slice(3, 4) }).expect(201);

    const res = await post(`/admin/events/${eventId}/cancel`, admin).expect(200);
    await post(`/bookings/${unpaid.id}/payment/verify`, ravi, report).expect(200);
    await post(`/shows/${showId}/holds`, late, { seatIds: seatIds.slice(3, 4) }).expect(404);

    expect(eventCancellationSchema.parse(res.body).cancelledBookings).toBe(1);
    await expect(state()).resolves.toMatchObject({ taken: 0, validTickets: 0 });
    // Both paid amounts go back, including the payment reported after the cancellation.
    expect((await state()).refunds).toHaveLength(2);
    const again = await post(`/admin/events/${eventId}/cancel`, admin).expect(200);
    expect(again.body).toMatchObject({ cancelledBookings: 0 });
  });

  it('refunds a payment for a show that was cancelled first', async () => {
    const { id } = await pending();
    await sql(`update shows set status = 'cancelled'`);

    await post(`/bookings/${id}/payment/verify`, asha, await pay(id)).expect(200);

    await expect(state()).resolves.toMatchObject({
      bookings: ['failed'],
      validTickets: 0,
      refunds: ['pending'],
    });
  });

  it('is closed to everyone else', async () => {
    const id = await confirmed();

    await post(`/admin/bookings/${id}/refund`, asha).expect(403);
    await post(`/admin/events/${eventId}/cancel`, asha).expect(403);
    await request(app).post(`/api/v1/admin/events/${eventId}/cancel`).expect(401);
  });
});
