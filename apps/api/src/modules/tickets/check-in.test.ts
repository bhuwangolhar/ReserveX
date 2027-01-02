import {
  bookingSchema,
  bookingTicketsSchema,
  checkInResultSchema,
  errorResponseSchema,
  holdSchema,
} from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import { createFakePaymentGateway } from '../../common/payments/fake-payment-gateway';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createTestDatabase } from '../../test/database';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { waitForLockWaiters } from '../../test/locks';
import { signAccessToken } from '../auth';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';
import { createQrToken } from './tickets.tokens';

const database = createTestDatabase();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
const app = createApp({
  env,
  logger: buildSilentLogger(),
  db: database.db,
  gateway: createFakePaymentGateway(),
});

let showId: string;
let seatIds: string[];
let customer: string;
let organizer: string;
let organizerId: string;

const bearer = (userId: string, role: 'customer' | 'organizer') =>
  `Bearer ${signAccessToken({ userId, role }, env.JWT_ACCESS_SECRET)}`;

async function signedIn(name: string, role: 'customer' | 'organizer') {
  const { id } = await createUsersRepository(database.db).upsertByEmail({
    email: `${name}@example.com`,
    passwordHash: 'not-a-real-hash',
    fullName: name,
    role,
  });
  return bearer(id, role);
}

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
  // Far enough ahead to be cancellable.
  await database.pool.query(
    `update shows set starts_at = now() + interval '72 hours',
       ends_at = now() + interval '73 hours'`,
  );
  const seats = await database.pool.query<{ seat_id: string }>(
    'select seat_id from show_seats order by seat_id',
  );
  seatIds = seats.rows.map((row) => row.seat_id);
  const events = await database.pool.query<{ organizer_id: string }>(
    'select organizer_id from events',
  );
  organizerId = events.rows[0]!.organizer_id;
  organizer = bearer(organizerId, 'organizer');
  customer = await signedIn('asha', 'customer');
});
afterAll(() => database.close());

const post = (path: string, as: string, body: object = {}) =>
  request(app)
    .post(`/api/v1${path}`)
    .set('Authorization', as)
    .set('Idempotency-Key', crypto.randomUUID())
    .send(body);

async function bought(seats = seatIds.slice(0, 1)) {
  const hold = await post(`/shows/${showId}/holds`, customer, { seatIds: seats }).expect(201);
  const res = await post('/bookings', customer, { holdId: holdSchema.parse(hold.body).id });
  const { id } = bookingSchema.parse(res.body);
  const paid = await post(`/bookings/${id}/payment/simulate`, customer).expect(200);
  await post(`/bookings/${id}/payment/verify`, customer, paid.body as object).expect(200);
  const list = await request(app)
    .get(`/api/v1/bookings/${id}/tickets`)
    .set('Authorization', customer)
    .expect(200);
  return { bookingId: id, ticket: bookingTicketsSchema.parse(list.body).tickets[0]! };
}

const scan = (qrToken: string, as = organizer, show = showId) =>
  post('/tickets/check-in', as, { showId: show, qrToken });

const code = (res: { body: unknown }) => errorResponseSchema.parse(res.body).error.code;

const ticketRows = async () =>
  (
    await database.pool.query<{ status: string; checked_in_by: string | null }>(
      'select status, checked_in_by from tickets',
    )
  ).rows;

describe('POST /tickets/check-in', () => {
  it('admits a ticket once and records who let it in', async () => {
    const { ticket } = await bought();

    const first = await scan(ticket.qrToken).expect(200);
    const second = await scan(ticket.qrToken).expect(409);

    expect(checkInResultSchema.parse(first.body)).toMatchObject({
      ticketId: ticket.id,
      rowLabel: ticket.rowLabel,
      seatNumber: ticket.seatNumber,
    });
    expect(second.body).toMatchObject({
      error: { code: 'TICKET_ALREADY_USED', details: { usedAt: expect.any(String) as string } },
    });
    await expect(ticketRows()).resolves.toEqual([{ status: 'used', checked_in_by: organizerId }]);
  });

  it('lets exactly one of many parallel scans through', async () => {
    const { ticket } = await bought();

    const results = await Promise.all(Array.from({ length: 10 }, () => scan(ticket.qrToken)));

    expect(results.filter((res) => res.status === 200)).toHaveLength(1);
    expect(results.filter((res) => res.status === 409)).toHaveLength(9);
  });

  it('rejects a forged code without asking the database', async () => {
    const { ticket } = await bought();
    const [id, signature] = ticket.qrToken.split('.') as [string, string];
    const query = vi.spyOn(database.db, '$queryRaw');

    for (const forged of [
      createQrToken(ticket.id, 'another-secret-of-thirty-two-characters'),
      `${id}.${'A'.repeat(signature.length)}`,
      `${ticket.qrToken}.extra`,
      id,
      'hello',
    ]) {
      expect(code(await scan(forged).expect(400))).toBe('INVALID_TICKET_CODE');
    }

    expect(query).not.toHaveBeenCalled();
  });

  it('names the other show of the same organizer, and admits nothing', async () => {
    const { ticket } = await bought();

    const res = await scan(ticket.qrToken, organizer, crypto.randomUUID()).expect(409);

    expect(code(res)).toBe('WRONG_SHOW');
    await expect(ticketRows()).resolves.toMatchObject([{ status: 'valid' }]);
  });

  it('refuses a cancelled ticket', async () => {
    const { bookingId, ticket } = await bought();
    await post(`/bookings/${bookingId}/cancel`, customer).expect(200);

    expect(code(await scan(ticket.qrToken).expect(409))).toBe('TICKET_VOID');
  });

  it('is only for the organizer of the event', async () => {
    const { ticket } = await bought();

    await scan(ticket.qrToken, await signedIn('other', 'organizer')).expect(404);
    await scan(ticket.qrToken, customer).expect(403);
    await request(app)
      .post('/api/v1/tickets/check-in')
      .send({ showId, qrToken: ticket.qrToken })
      .expect(401);
    await expect(ticketRows()).resolves.toMatchObject([{ status: 'valid' }]);
  });

  it('makes a cancellation wait for a check-in in progress, which then refuses it', async () => {
    const { bookingId } = await bought();
    const door = await database.pool.connect();
    try {
      await door.query('begin');
      await door.query(`update tickets set status = 'used', used_at = now()`);

      const cancelling = post(`/bookings/${bookingId}/cancel`, customer).then((res) => res);
      await waitForLockWaiters(database.pool);
      await door.query('commit');

      expect((await cancelling).status).toBe(409);
    } finally {
      door.release();
    }
    await expect(ticketRows()).resolves.toMatchObject([{ status: 'used' }]);
  });
});
