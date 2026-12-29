import { bookingSchema, holdSchema } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createFakePaymentGateway } from '../common/payments/fake-payment-gateway';
import { signAccessToken } from '../modules/auth';
import { createTestDatabase } from '../test/database';
import { buildSilentLogger, buildTestEnv } from '../test/helpers';
import { checkInvariants } from './invariants';
import { createWorld } from './world';

const database = createTestDatabase();
const env = buildTestEnv();
const gateway = createFakePaymentGateway();
const app = createApp({ env, logger: buildSilentLogger(), db: database.db, gateway });

/** One confirmed booking of two seats, made through the API. */
beforeEach(async () => {
  await database.reset();
  const world = await createWorld(database.db, database.pool, { users: 1, shows: 2 });
  const customer = world.customers[0]!;
  const token = signAccessToken(
    { userId: customer.id, role: customer.role },
    env.JWT_ACCESS_SECRET,
  );
  const post = (path: string, body: object) =>
    request(app)
      .post(`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send(body);

  const { rows } = await database.pool.query<{ seat_id: string }>(
    'select seat_id from show_seats where show_id = $1 order by seat_id limit 3',
    [world.showIds[0]],
  );
  const hold = await post(`/shows/${world.showIds[0]!}/holds`, {
    seatIds: [rows[0]!.seat_id, rows[1]!.seat_id],
  }).expect(201);
  const made = await post('/bookings', { holdId: holdSchema.parse(hold.body).id }).expect(201);
  const booking = bookingSchema.parse(made.body);
  const orderId = booking.payment!.orderId;
  await post(`/bookings/${booking.id}/payment/verify`, {
    razorpay_order_id: orderId,
    razorpay_payment_id: 'pay_invariants',
    razorpay_signature: gateway.signPayment(orderId, 'pay_invariants'),
  }).expect(200);
});
afterAll(() => database.close());

const broken = async () =>
  (await checkInvariants(database.pool))
    .filter((result) => result.violations > 0)
    .map((result) => result.name)
    .sort();

describe('invariant checker', () => {
  it('passes a correctly confirmed booking', async () => {
    expect(await broken()).toEqual([]);
  });

  // Each damage is something the constraints allow, so only the checker would notice.
  it.each([
    {
      damage: 'a sold seat goes back on sale',
      sql: `update show_seats set status = 'available', booking_id = null
            where status = 'booked'`,
      expected: ['confirmed-booking-seats-booked'],
    },
    {
      damage: 'a ticket is lost',
      sql: `delete from tickets where id = (select id from tickets limit 1)`,
      expected: ['confirmed-booking-tickets'],
    },
    {
      damage: 'a total is changed',
      sql: `update bookings set total_paise = total_paise + 1`,
      expected: ['booking-total-matches-seats', 'confirmed-booking-paid-once'],
    },
    {
      damage: 'a booking is cancelled and nothing else is done',
      sql: `update bookings set status = 'cancelled'`,
      expected: ['booked-seat-has-confirmed-booking', 'money-is-accounted-for', 'no-stray-tickets'],
    },
    {
      damage: 'a free seat keeps a booking id',
      sql: `update show_seats set booking_id = (select id from bookings)
            where (show_id, seat_id) = (select show_id, seat_id from show_seats
                                        where status = 'available' limit 1)`,
      expected: ['seat-has-one-owner'],
    },
    {
      damage: 'a seat is held for a hold that has ended',
      sql: `update show_seats
            set status = 'held', hold_id = (select id from seat_holds),
                held_until = now() + interval '5 minutes'
            where (show_id, seat_id) = (
              select ss.show_id, ss.seat_id from show_seats ss
              join seat_holds h on h.show_id = ss.show_id
              where ss.status = 'available' limit 1)`,
      expected: ['held-seat-has-live-hold'],
    },
    {
      damage: 'a seat row disappears',
      sql: `delete from show_seats where (show_id, seat_id) = (
              select show_id, seat_id from show_seats where status = 'available' limit 1)`,
      expected: ['inventory-complete'],
    },
    {
      damage: 'a payment is marked refunded without a refund',
      sql: `update payments set status = 'refunded'`,
      expected: ['confirmed-booking-paid-once', 'refund-matches-payment'],
    },
  ])('finds that $damage', async ({ sql, expected }) => {
    const { rowCount } = await database.pool.query(sql);
    expect(rowCount).toBeGreaterThan(0);
    expect(await broken()).toEqual(expected);
  });
});
