import { bookingSchema, errorResponseSchema, holdSchema } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { createFakePaymentGateway } from '../../common/payments/fake-payment-gateway';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createDb, createPool } from '../../db/client';
import { createTestDatabase } from '../../test/database';
import { getTestDatabaseUrl } from '../../test/database-url';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { holdLock, waitForLockWaiters } from '../../test/locks';
import { signAccessToken } from '../auth';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';

/*
 * The races that matter, forced into one order each. The bursts in holds.test.ts show that many
 * requests at once stay correct; these show exactly what each side does when they collide.
 */

const database = createTestDatabase();
const logger = buildSilentLogger();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
// Room for several requests to be stuck behind a lock at once.
const pool = createPool({ connectionString: getTestDatabaseUrl(), max: 10, logger });
const gateway = createFakePaymentGateway();
const app = createApp({ env, logger, db: createDb(pool), gateway });

let showId: string;
let seatIds: string[];
let token: string;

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
  const { rows } = await database.pool.query<{ seat_id: string }>(
    'select seat_id from show_seats order by seat_id',
  );
  seatIds = rows.map((row) => row.seat_id);
  const { id } = await createUsersRepository(database.db).upsertByEmail({
    email: 'asha@example.com',
    passwordHash: 'not-a-real-hash',
    fullName: 'Asha',
    role: 'customer',
  });
  token = `Bearer ${signAccessToken({ userId: id, role: 'customer' }, env.JWT_ACCESS_SECRET)}`;
});
afterAll(async () => {
  await pool.end();
  await database.close();
});

/** supertest sends only once something waits for it, hence the `then` at the call sites. */
const post = (path: string, body: object) =>
  request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', token)
    .set('Idempotency-Key', crypto.randomUUID())
    .send(body);

const release = (holdId: string) =>
  request(app).delete(`/api/v1/holds/${holdId}`).set('Authorization', token);

async function held() {
  const res = await post(`/shows/${showId}/holds`, { seatIds: seatIds.slice(0, 2) }).expect(201);
  return holdSchema.parse(res.body);
}

async function state() {
  const { rows } = await database.pool.query<{
    bookings: string[];
    available: number;
    booked: number;
  }>(`
    select (select coalesce(array_agg(status), '{}') from bookings) as bookings,
      (select count(*)::int from show_seats where status = 'available') as available,
      (select count(*)::int from show_seats where status = 'booked') as booked`);
  return rows[0]!;
}

const lockSeat = (seatId: string) =>
  holdLock(database.pool, 'select 1 from show_seats where seat_id = $1 for update', [seatId]);
const lockHold = (holdId: string) =>
  holdLock(database.pool, 'select 1 from seat_holds where id = $1 for update', [holdId]);

describe('two transactions on the same rows', () => {
  it('a hold is refused at once, not queued, while another has a seat locked', async () => {
    const door = await lockSeat(seatIds[0]!);
    try {
      // Answered while the lock is still held: SKIP LOCKED. Waiting would time the test out.
      const res = await post(`/shows/${showId}/holds`, { seatIds: seatIds.slice(0, 2) });

      expect(res.status).toBe(409);
      expect(errorResponseSchema.parse(res.body).error).toMatchObject({
        code: 'SEATS_UNAVAILABLE',
        details: { seatIds: [seatIds[0]] },
      });
    } finally {
      await door.release();
    }
    // All or nothing: the seat that was free has not been kept.
    await expect(state()).resolves.toMatchObject({ available: seatIds.length });
  }, 5_000);

  it('a paid booking waits for a locked seat instead of giving it up', async () => {
    const hold = await held();
    const booking = bookingSchema.parse(
      (await post('/bookings', { holdId: hold.id }).expect(201)).body,
    );
    const orderId = booking.payment!.orderId;

    const door = await lockSeat(seatIds[0]!);
    try {
      const paying = post(`/bookings/${booking.id}/payment/verify`, {
        razorpay_order_id: orderId,
        razorpay_payment_id: 'pay_1',
        razorpay_signature: gateway.signPayment(orderId, 'pay_1'),
      }).then((res) => res.status);
      await waitForLockWaiters(database.pool);
      await door.release();

      await expect(paying).resolves.toBe(200);
    } finally {
      await door.release();
    }
    await expect(state()).resolves.toMatchObject({ bookings: ['confirmed'], booked: 2 });
  });

  it('booking a hold that is being released first is refused', async () => {
    const hold = await held();
    const door = await lockHold(hold.id);
    try {
      const releasing = release(hold.id).then((res) => res.status);
      await waitForLockWaiters(database.pool, 1);
      const booking = post('/bookings', { holdId: hold.id }).then((res) => res.status);
      await waitForLockWaiters(database.pool, 2);
      await door.release();

      await expect(Promise.all([releasing, booking])).resolves.toEqual([204, 409]);
    } finally {
      await door.release();
    }
    await expect(state()).resolves.toEqual({
      bookings: [],
      available: seatIds.length,
      booked: 0,
    });
  });

  it('releasing a hold that is being booked first cancels that booking', async () => {
    const hold = await held();
    const door = await lockHold(hold.id);
    try {
      const booking = post('/bookings', { holdId: hold.id }).then((res) => res.status);
      await waitForLockWaiters(database.pool, 1);
      const releasing = release(hold.id).then((res) => res.status);
      await waitForLockWaiters(database.pool, 2);
      await door.release();

      await expect(releasing).resolves.toBe(204);
      // Told of the release if it lands before the payment order is saved, else 201.
      expect([201, 409]).toContain(await booking);
    } finally {
      await door.release();
    }
    await expect(state()).resolves.toEqual({
      bookings: ['cancelled'],
      available: seatIds.length,
      booked: 0,
    });
  });
});
