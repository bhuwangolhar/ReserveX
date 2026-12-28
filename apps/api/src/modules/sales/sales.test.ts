import { showSalesSchema } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createTestDatabase } from '../../test/database';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { signAccessToken } from '../auth';
import { createFakePaymentGateway } from '../../common/payments/fake-payment-gateway';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';

const database = createTestDatabase();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
const gateway = createFakePaymentGateway();
const app = createApp({ env, logger: buildSilentLogger(), db: database.db, gateway });

const PRICE = 500_00;
let showId: string;
let seatIds: string[];
let owner: string;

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
  const seats = await database.pool.query<{ seat_id: string }>(
    'select seat_id from show_seats order by seat_id',
  );
  seatIds = seats.rows.map((row) => row.seat_id);
  const { rows } = await database.pool.query<{ organizer_id: string }>(
    'select organizer_id from events',
  );
  owner = bearer(rows[0]!.organizer_id, 'organizer');
});
afterAll(() => database.close());

const bearer = (userId: string, role: 'customer' | 'organizer') =>
  `Bearer ${signAccessToken({ userId, role }, env.JWT_ACCESS_SECRET)}`;

async function user(name: string, role: 'customer' | 'organizer') {
  const { id } = await createUsersRepository(database.db).upsertByEmail({
    email: `${name}@example.com`,
    passwordHash: 'not-a-real-hash',
    fullName: name,
    role,
  });
  return bearer(id, role);
}

const post = (path: string, body: object, as: string) =>
  request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', as)
    .set('Idempotency-Key', crypto.randomUUID())
    .send(body);

const sales = (as = owner) =>
  request(app).get(`/api/v1/organizer/shows/${showId}/sales`).set('Authorization', as);

async function hold(seats: string[], as: string) {
  const res = await post(`/shows/${showId}/holds`, { seatIds: seats }, as).expect(201);
  return (res.body as { id: string }).id;
}

async function buy(seats: string[], as: string) {
  const holdId = await hold(seats, as);
  const booking = await post('/bookings', { holdId }, as).expect(201);
  const { id } = booking.body as { id: string };
  const paid = await post(`/bookings/${id}/payment/simulate`, {}, as).expect(200);
  await post(`/bookings/${id}/payment/verify`, paid.body as object, as).expect(200);
}

describe('GET /organizer/shows/:id/sales', () => {
  it('counts sold and held seats and the revenue of confirmed bookings only', async () => {
    await buy(seatIds.slice(0, 2), await user('asha', 'customer'));
    await hold(seatIds.slice(2, 3), await user('ravi', 'customer'));

    const report = showSalesSchema.parse((await sales().expect(200)).body);

    const seats = seatIds.length;
    expect(report.bookings).toBe(1);
    expect(report.totals).toEqual({
      seats,
      sold: 2,
      held: 1,
      available: seats - 3,
      revenuePaise: 2 * PRICE,
    });
    expect(report.sections.reduce((sum, section) => sum + section.seats, 0)).toBe(seats);
  });

  it('counts an expired hold as available', async () => {
    await hold(seatIds.slice(0, 2), await user('ravi', 'customer'));
    await database.pool.query(
      `update show_seats set held_until = now() - interval '1 second' where status = 'held'`,
    );

    const report = showSalesSchema.parse((await sales().expect(200)).body);

    expect(report.totals).toMatchObject({ held: 0, available: seatIds.length, revenuePaise: 0 });
  });

  it('is only for the organizer who owns the event', async () => {
    await sales(await user('other', 'organizer')).expect(404);
    await sales(await user('asha', 'customer')).expect(403);
    await request(app).get(`/api/v1/organizer/shows/${showId}/sales`).expect(401);
  });
});
