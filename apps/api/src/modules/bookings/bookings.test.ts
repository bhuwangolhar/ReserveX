import type { AddressInfo } from 'node:net';
import { bookingSchema, errorResponseSchema, holdSchema, type UserRole } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import { createFakePaymentGateway } from '../../common/payments/fake-payment-gateway';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createDb, createPool } from '../../db/client';
import { createJobHandlers } from '../../jobs';
import { createTestDatabase } from '../../test/database';
import { getTestDatabaseUrl } from '../../test/database-url';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { signAccessToken } from '../auth';
import { HOLD_SWEEP_JOB } from '../holds';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';

const database = createTestDatabase();
const logger = buildSilentLogger();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
const pool = createPool({ connectionString: getTestDatabaseUrl(), max: 20, logger });
const gateway = createFakePaymentGateway();
const app = createApp({ env, logger, db: createDb(pool), gateway });
const server = app.listen(0);
const baseUrl = () => `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

let showId: string;
let seatIds: string[];
let token: string;

beforeEach(async () => {
  vi.restoreAllMocks();
  await database.reset();
  await createUnitOfWork(database.db)(async (tx) => {
    const fixture = await createShowFixture(tx);
    for (const [index, section] of fixture.sections.entries()) {
      await createShowsRepository(tx).setPrice(
        fixture.showId,
        section.id,
        index === 0 ? 900_00 : 500_00,
      );
    }
    await generateShowInventory(tx, fixture.showId);
    showId = fixture.showId;
  });
  const { rows } = await database.pool.query<{ seat_id: string }>(
    `select ss.seat_id from show_seats ss join seats s on s.id = ss.seat_id order by s.y, s.x`,
  );
  seatIds = rows.map((row) => row.seat_id);
  token = await signedIn('asha');
});
afterAll(async () => {
  server.close();
  await pool.end();
  await database.close();
});

async function signedIn(name: string, role: UserRole = 'customer') {
  const { id } = await createUsersRepository(database.db).upsertByEmail({
    email: `${name}@example.com`,
    passwordHash: 'not-a-real-hash',
    fullName: name,
    role,
  });
  return `Bearer ${signAccessToken({ userId: id, role }, env.JWT_ACCESS_SECRET)}`;
}

const post = (path: string, body: object, as = token, key: string = crypto.randomUUID()) =>
  request(baseUrl())
    .post(`/api/v1${path}`)
    .set('Authorization', as)
    .set('Idempotency-Key', key)
    .send(body);

async function held(seats = [seatIds[0]!, seatIds[4]!], as = token) {
  const res = await post(`/shows/${showId}/holds`, { seatIds: seats }, as).expect(201);
  return holdSchema.parse(res.body);
}

const book = (holdId: string, key?: string, as = token) => post('/bookings', { holdId }, as, key);
const codeOf = (body: unknown) => errorResponseSchema.parse(body).error.code;
const release = (holdId: string) =>
  request(baseUrl()).delete(`/api/v1/holds/${holdId}`).set('Authorization', token);

async function state() {
  const { rows } = await database.pool.query<{
    bookings: string[];
    payments: number;
    held: number;
    hold: string;
  }>(
    `select (select coalesce(array_agg(status order by created_at), '{}') from bookings) as bookings,
            (select count(*) from payments)::int as payments,
            (select count(*) from show_seats where status = 'held')::int as held,
            (select status from seat_holds order by created_at desc limit 1) as hold`,
  );
  return rows[0]!;
}

async function expireHold(holdId: string, minutesAgo = 0) {
  const past = `now() - interval '${String(minutesAgo)} minutes' - interval '1 second'`;
  await database.pool.query(`update seat_holds set expires_at = ${past} where id = $1`, [holdId]);
  await database.pool.query(`update show_seats set held_until = ${past} where hold_id = $1`, [
    holdId,
  ]);
}

describe('POST /bookings', () => {
  it('books the held seats at database prices and opens a payment order', async () => {
    const hold = await held();

    const res = await book(hold.id).expect(201);
    const booking = bookingSchema.parse(res.body);

    expect(booking).toMatchObject({
      status: 'pending_payment',
      totalPaise: 1_400_00,
      expiresAt: hold.expiresAt,
      payment: { provider: 'fake', amountPaise: 1_400_00, currency: 'INR' },
    });
    expect(booking.seats.map((seat) => [seat.rowLabel, seat.seatNumber, seat.pricePaise])).toEqual([
      ['A', 1, 900_00],
      ['B', 1, 500_00],
    ]);
    const { rows } = await database.pool.query(
      `select extract(epoch from b.grace_until - h.expires_at)::int as grace
       from bookings b join seat_holds h on h.id = b.hold_id`,
    );
    expect(rows).toEqual([{ grace: 900 }]);
  });

  it('does not take a price or an amount from the client', async () => {
    const hold = await held();

    await post('/bookings', { holdId: hold.id, totalPaise: 1 }).expect(400);

    expect((await state()).bookings).toEqual([]);
  });

  it('refuses a hold request that names a price', async () => {
    const res = await post(`/shows/${showId}/holds`, { seatIds: [seatIds[0]!], pricePaise: 1 });

    expect(res.status).toBe(400);
    expect(codeOf(res.body)).toBe('VALIDATION_ERROR');
  });

  it('replays a retry, and returns the same booking to a new key', async () => {
    const createOrder = vi.spyOn(gateway, 'createOrder');
    const hold = await held();
    const first = await book(hold.id, 'booking-0001').expect(201);

    const replay = await book(hold.id, 'booking-0001').expect(201);
    const other = await book(hold.id, 'booking-0002').expect(200);

    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body).toEqual(first.body);
    expect(bookingSchema.parse(other.body).id).toBe(bookingSchema.parse(first.body).id);
    expect(createOrder).toHaveBeenCalledOnce();
  });

  it('keeps one booking and one open order under parallel requests', async () => {
    const hold = await held();

    const results = await Promise.all(Array.from({ length: 10 }, () => book(hold.id)));

    expect(results.filter((res) => res.status === 201)).toHaveLength(1);
    expect(results.filter((res) => res.status === 200)).toHaveLength(9);
    const orders = results.map((res) => bookingSchema.parse(res.body).payment?.orderId);
    expect(new Set(orders).size).toBe(1);
    await expect(state()).resolves.toMatchObject({ bookings: ['pending_payment'], payments: 1 });
  });

  it('fails the booking and releases the seats when the gateway fails', async () => {
    const hold = await held();
    gateway.failNextCall();

    const res = await book(hold.id).expect(502);

    expect(codeOf(res.body)).toBe('PAYMENT_PROVIDER_ERROR');
    await expect(state()).resolves.toEqual({
      bookings: ['failed'],
      payments: 0,
      held: 0,
      hold: 'released',
    });
    await expect(book(hold.id).expect(409)).resolves.toBeDefined();
  });

  it('finishes a booking that was left without an order', async () => {
    const hold = await held();
    await book(hold.id).expect(201);
    await database.pool.query('delete from payments');

    const res = await book(hold.id).expect(200);

    expect(bookingSchema.parse(res.body).payment).not.toBeNull();
  });

  it('refuses a hold that ran out or was released', async () => {
    const expired = await held();
    await expireHold(expired.id);
    const first = await book(expired.id).expect(409);
    expect(codeOf(first.body)).toBe('HOLD_NOT_ACTIVE');

    const released = await held();
    await release(released.id).expect(204);
    await book(released.id).expect(409);

    expect((await state()).bookings).toEqual([]);
  });

  it('hides holds and bookings of other users, and needs a customer', async () => {
    const hold = await held();
    const other = await signedIn('ravi');
    await book(hold.id, undefined, other).expect(404);

    const booking = bookingSchema.parse((await book(hold.id).expect(201)).body);
    await request(baseUrl())
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', other)
      .expect(404);
    await request(baseUrl())
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', token)
      .expect(200);
    await book(hold.id, undefined, await signedIn('org', 'organizer')).expect(403);
  });
});

describe('a pending booking', () => {
  const sweep = () =>
    createJobHandlers({ db: database.db, logger, qrSecret: env.QR_SECRET })[HOLD_SWEEP_JOB]!({});

  it('is cancelled when its hold is released', async () => {
    const hold = await held();
    await book(hold.id).expect(201);

    await release(hold.id).expect(204);

    await expect(state()).resolves.toMatchObject({ bookings: ['cancelled'], held: 0 });
  });

  it('outlives its hold until the grace time, then the sweeper expires it', async () => {
    const hold = await held();
    const { id } = bookingSchema.parse((await book(hold.id).expect(201)).body);

    await expireHold(hold.id);
    await sweep();
    await expect(state()).resolves.toMatchObject({
      bookings: ['pending_payment'],
      held: 0,
      hold: 'expired',
    });

    await database.pool.query(`update bookings set grace_until = now() - interval '1 second'`);
    const res = await request(baseUrl())
      .get(`/api/v1/bookings/${id}`)
      .set('Authorization', token)
      .expect(200);
    expect(bookingSchema.parse(res.body).status).toBe('expired');

    await sweep();
    await expect(state()).resolves.toMatchObject({ bookings: ['expired'] });
  });
});
