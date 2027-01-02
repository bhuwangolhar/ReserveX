import { errorResponseSchema, holdSchema } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { createJobHandlers } from '../../jobs';
import { signAccessToken } from '../../modules/auth';
import { generateShowInventory } from '../../modules/inventory';
import { createShowsRepository } from '../../modules/shows';
import { createUsersRepository } from '../../modules/users';
import { createTestDatabase } from '../../test/database';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { createUnitOfWork } from '../unit-of-work';
import { IDEMPOTENCY_CLEANUP_JOB } from './idempotency';

const database = createTestDatabase();
const logger = buildSilentLogger();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1_000 });
const app = createApp({ env, logger, db: database.db });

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

function hold(key: string | undefined, seats: string[], as = token) {
  const req = request(app).post(`/api/v1/shows/${showId}/holds`).set('Authorization', as);
  if (key) void req.set('Idempotency-Key', key);
  return req.send({ seatIds: seats });
}

const codeOf = (body: unknown) => errorResponseSchema.parse(body).error.code;

async function count(table: 'seat_holds' | 'idempotency_keys') {
  const { rows } = await database.pool.query<{ n: number }>(
    `select count(*)::int as n from ${table}`,
  );
  return rows[0]!.n;
}

describe('Idempotency-Key', () => {
  it.each([undefined, 'short', 'has spaces in it'])('rejects the key %s', async (key) => {
    const res = await hold(key, [seatIds[0]!]).expect(400);

    expect(codeOf(res.body)).toBe('IDEMPOTENCY_KEY_REQUIRED');
    await expect(count('seat_holds')).resolves.toBe(0);
  });

  it('replays the first response and runs the request once', async () => {
    const first = await hold('key-000001', [seatIds[0]!]).expect(201);
    const again = await hold('key-000001', [seatIds[0]!]).expect(201);

    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(holdSchema.parse(again.body)).toEqual(holdSchema.parse(first.body));
    await expect(count('seat_holds')).resolves.toBe(1);
  });

  it('refuses the same key for a different body', async () => {
    await hold('key-000001', [seatIds[0]!]).expect(201);

    const res = await hold('key-000001', [seatIds[1]!]).expect(422);

    expect(codeOf(res.body)).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('refuses a hold key used again to create a booking', async () => {
    const first = await hold('key-000001', [seatIds[0]!]).expect(201);

    const res = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', token)
      .set('Idempotency-Key', 'key-000001')
      .send({ holdId: (first.body as { id: string }).id })
      .expect(422);

    expect(codeOf(res.body)).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('does not let an unauthenticated or invalid request use up a key', async () => {
    await hold('key-000001', [seatIds[0]!], 'Bearer forged').expect(401);
    await hold('key-000001', []).expect(400);
    await hold('a'.repeat(201), [seatIds[0]!]).expect(400);

    await expect(count('idempotency_keys')).resolves.toBe(0);
  });

  it('keeps the keys of two users apart', async () => {
    await hold('key-000001', [seatIds[0]!]).expect(201);
    await hold('key-000001', [seatIds[1]!], await signedIn('ravi')).expect(201);
  });

  it('runs concurrent requests with one key once', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => hold('key-000001', [seatIds[0]!])),
    );

    // Every loser is told to wait, or gets the winner's answer if it arrived late enough.
    for (const res of results) {
      expect([201, 409]).toContain(res.status);
      if (res.status === 409) expect(codeOf(res.body)).toBe('REQUEST_IN_PROGRESS');
    }
    await expect(count('seat_holds')).resolves.toBe(1);
  });

  it('takes over a key that a dead process left in progress', async () => {
    await hold('key-000001', [seatIds[0]!]).expect(201);
    await database.pool.query(`update idempotency_keys set status = 'in_progress'`);
    await hold('key-000001', [seatIds[0]!]).expect(409);
    await database.pool.query(
      `update idempotency_keys set created_at = now() - interval '2 minutes'`,
    );

    // It runs again, and the one-hold-per-show rule still protects the seats.
    const res = await hold('key-000001', [seatIds[0]!]).expect(409);

    expect(codeOf(res.body)).toBe('HOLD_ALREADY_ACTIVE');
    await expect(count('seat_holds')).resolves.toBe(1);
  });

  it('deletes expired keys in the cleanup job', async () => {
    await hold('key-000001', [seatIds[0]!]).expect(201);
    await hold('key-000002', [seatIds[1]!], await signedIn('ravi')).expect(201);
    await database.pool.query(
      `update idempotency_keys set expires_at = now() - interval '1 second' where key = 'key-000001'`,
    );

    await createJobHandlers({ db: database.db, logger, qrSecret: env.QR_SECRET })[
      IDEMPOTENCY_CLEANUP_JOB
    ]!({});

    await expect(count('idempotency_keys')).resolves.toBe(1);
  });
});
