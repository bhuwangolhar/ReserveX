import type { AddressInfo } from 'node:net';
import { errorResponseSchema, holdSchema, seatMapSchema, SEAT_TAKEN } from '@reservex/shared';
import type { UserRole } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { createMemoryCacheStore } from '../../common/cache/memory-cache-store';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createDb, createPool } from '../../db/client';
import { createTestDatabase } from '../../test/database';
import { getTestDatabaseUrl } from '../../test/database-url';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { signAccessToken } from '../auth';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';

/** As large as the biggest burst below, so that requests really do run at the same time. */
const PARALLEL = 50;

const database = createTestDatabase();
const logger = buildSilentLogger();
const env = buildTestEnv({ HOLD_RATE_LIMIT_MAX: 10_000 });
const pool = createPool({ connectionString: getTestDatabaseUrl(), max: PARALLEL, logger });
const app = createApp({ env, logger, db: createDb(pool), cache: createMemoryCacheStore() });
const server = app.listen(0);
const baseUrl = () => `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

let showId: string;
let seatIds: string[];

beforeAll(() => database.reset());
beforeEach(async () => {
  await database.reset();
  await createUnitOfWork(database.db)(async (tx) => {
    const fixture = await createShowFixture(tx);
    const shows = createShowsRepository(tx);
    for (const [index, section] of fixture.sections.entries()) {
      await shows.setPrice(fixture.showId, section.id, index === 0 ? 900_00 : 500_00);
    }
    await generateShowInventory(tx, fixture.showId);
    showId = fixture.showId;
  });
  const { rows } = await database.pool.query<{ seat_id: string }>(
    `select ss.seat_id from show_seats ss join seats s on s.id = ss.seat_id order by s.y, s.x`,
  );
  seatIds = rows.map((row) => row.seat_id);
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

const signedInMany = (count: number) =>
  Promise.all(Array.from({ length: count }, (_, n) => signedIn(`buyer-${String(n)}`)));

function hold(token: string, seats: string[], show = showId) {
  return request(baseUrl())
    .post(`/api/v1/shows/${show}/holds`)
    .set('Authorization', token)
    .set('Idempotency-Key', crypto.randomUUID())
    .send({ seatIds: seats });
}

const getHold = (token: string, id: string) =>
  request(baseUrl()).get(`/api/v1/holds/${id}`).set('Authorization', token);
const release = (token: string, id: string) =>
  request(baseUrl()).delete(`/api/v1/holds/${id}`).set('Authorization', token);

async function held(token: string, seats: string[]) {
  return holdSchema.parse((await hold(token, seats).expect(201)).body);
}

const errorOf = (body: unknown) => errorResponseSchema.parse(body).error;

async function counts() {
  const { rows } = await database.pool.query<{ held: number; active: number }>(
    `select (select count(*) from show_seats where status = 'held')::int as held,
            (select count(*) from seat_holds where status = 'active')::int as active`,
  );
  return rows[0]!;
}

/** Makes a hold run out without waiting for it. */
async function expire(holdId: string) {
  await database.pool.query(
    `update seat_holds set expires_at = now() - interval '1 second' where id = $1`,
    [holdId],
  );
  await database.pool.query(
    `update show_seats set held_until = now() - interval '1 second' where hold_id = $1`,
    [holdId],
  );
}

describe('POST /shows/:id/holds', () => {
  it('holds the seats at their database prices until the TTL', async () => {
    const result = await held(await signedIn('asha'), [seatIds[0]!, seatIds[4]!]);

    expect(result).toMatchObject({ status: 'active', totalPaise: 1_400_00 });
    expect(result.seats.map((seat) => [seat.rowLabel, seat.seatNumber, seat.pricePaise])).toEqual([
      ['A', 1, 900_00],
      ['B', 1, 500_00],
    ]);
    const ttl = Date.parse(result.expiresAt) - Date.parse(result.serverTime);
    expect(ttl).toBe(env.HOLD_TTL_SECONDS * 1000);
    await expect(counts()).resolves.toEqual({ held: 2, active: 1 });
  });

  it('is all or nothing, and names the seats that are taken', async () => {
    await held(await signedIn('asha'), [seatIds[0]!]);

    const res = await hold(await signedIn('ravi'), [seatIds[0]!, seatIds[1]!]).expect(409);

    expect(errorOf(res.body)).toMatchObject({
      code: 'SEATS_UNAVAILABLE',
      details: { seatIds: [seatIds[0]] },
    });
    await expect(counts()).resolves.toEqual({ held: 1, active: 1 });
  });

  it('tells a buyer asking again for their own seats about their hold', async () => {
    const token = await signedIn('asha');
    const first = await held(token, [seatIds[0]!]);

    const res = await hold(token, [seatIds[0]!]).expect(409);

    expect(errorOf(res.body)).toMatchObject({
      code: 'HOLD_ALREADY_ACTIVE',
      details: { holdId: first.id },
    });
  });

  it('can claim seats whose hold ran out', async () => {
    const first = await held(await signedIn('asha'), [seatIds[0]!]);
    await expire(first.id);

    await held(await signedIn('ravi'), [seatIds[0]!]);
  });

  it('allows one active hold per user and show, until it ends', async () => {
    const token = await signedIn('asha');
    const first = await held(token, [seatIds[0]!]);

    const res = await hold(token, [seatIds[1]!]).expect(409);
    expect(errorOf(res.body)).toMatchObject({
      code: 'HOLD_ALREADY_ACTIVE',
      details: { holdId: first.id },
    });

    await expire(first.id);
    await held(token, [seatIds[1]!]);
    const old = holdSchema.parse((await getHold(token, first.id).expect(200)).body);
    expect(old).toMatchObject({ status: 'expired', seats: [], totalPaise: 0 });
  });

  it('shows on the seat map at once, despite the cache', async () => {
    const seats = async () =>
      seatMapSchema.parse(
        (await request(baseUrl()).get(`/api/v1/shows/${showId}/seats`).expect(200)).body,
      ).seats;
    await seats();

    await held(await signedIn('asha'), [seatIds[0]!]);

    expect((await seats()).filter((seat) => seat[6] === SEAT_TAKEN)).toHaveLength(1);
  });

  it('rejects bad input', async () => {
    const token = await signedIn('asha');
    const unknown = '00000000-0000-4000-8000-000000000000';
    await hold(token, []).expect(400);
    await hold(token, seatIds.slice(0, 7)).expect(400);
    await hold(token, [seatIds[0]!, seatIds[0]!.toUpperCase()]).expect(400);
    await hold(token, [seatIds[0]!, unknown]).expect(422);
    await hold(token, [seatIds[0]!], unknown).expect(404);
    await request(baseUrl())
      .post(`/api/v1/shows/${showId}/holds`)
      .set('Authorization', token)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ seatIds: [seatIds[0]], pricePaise: 1 })
      .expect(400);
    await expect(counts()).resolves.toEqual({ held: 0, active: 0 });
  });

  it('accepts six seats', async () => {
    await held(await signedIn('asha'), seatIds.slice(0, 6));
  });

  it('is only for signed-in customers', async () => {
    await request(baseUrl())
      .post(`/api/v1/shows/${showId}/holds`)
      .send({ seatIds: [seatIds[0]] })
      .expect(401);
    await hold(await signedIn('org', 'organizer'), [seatIds[0]!]).expect(403);
  });

  it('waits for sales to open, and hides a draft event', async () => {
    const token = await signedIn('asha');
    await database.pool.query(`update shows set sales_open_at = now() + interval '1 hour'`);
    const res = await hold(token, [seatIds[0]!]).expect(409);
    expect(errorOf(res.body).code).toBe('SALES_NOT_OPEN');

    await database.pool.query(`update events set status = 'draft'`);
    await hold(token, [seatIds[0]!]).expect(404);
  });

  it('limits requests per user, not per address', async () => {
    const limited = createApp({
      env: buildTestEnv({ HOLD_RATE_LIMIT_MAX: 1 }),
      logger,
      db: database.db,
    });
    const token = await signedIn('asha');
    const send = () =>
      request(limited)
        .post(`/api/v1/shows/${showId}/holds`)
        .set('Authorization', token)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ seatIds: [seatIds[0]] });
    await send().expect(201);
    const res = await send().expect(429);
    expect(errorOf(res.body).code).toBe('RATE_LIMITED');

    // Same address, another user: not affected.
    await request(limited)
      .post(`/api/v1/shows/${showId}/holds`)
      .set('Authorization', await signedIn('ravi'))
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ seatIds: [seatIds[1]] })
      .expect(201);
  });
});

describe('GET and DELETE /holds/:id', () => {
  it('belongs to its owner only', async () => {
    const owner = await signedIn('asha');
    const other = await signedIn('ravi');
    const { id } = await held(owner, [seatIds[0]!]);

    await getHold(owner, id).expect(200);
    await getHold(other, id).expect(404);
    await release(other, id).expect(404);
    await expect(counts()).resolves.toEqual({ held: 1, active: 1 });
  });

  it('frees the seats, and may be repeated', async () => {
    const token = await signedIn('asha');
    const { id } = await held(token, [seatIds[0]!, seatIds[1]!]);

    await release(token, id).expect(204);
    await release(token, id).expect(204);

    await expect(counts()).resolves.toEqual({ held: 0, active: 0 });
    const after = holdSchema.parse((await getHold(token, id).expect(200)).body);
    expect(after).toMatchObject({ status: 'released', seats: [] });
  });

  it('never frees a seat that someone else has since claimed', async () => {
    const first = await signedIn('asha');
    const { id } = await held(first, [seatIds[0]!]);
    await expire(id);
    const second = await held(await signedIn('ravi'), [seatIds[0]!]);

    await release(first, id).expect(204);

    const { rows } = await database.pool.query(
      'select status, hold_id from show_seats where seat_id = $1',
      [seatIds[0]],
    );
    expect(rows).toEqual([{ status: 'held', hold_id: second.id }]);
  });

  it('refuses to release a booked hold', async () => {
    const token = await signedIn('asha');
    const { id } = await held(token, [seatIds[0]!]);
    await database.pool.query(`update seat_holds set status = 'converted' where id = $1`, [id]);

    await release(token, id).expect(409);
  });
});

describe('concurrency', () => {
  it(`gives the same 3 seats to exactly one of ${String(PARALLEL)} buyers`, async () => {
    const tokens = await signedInMany(PARALLEL);
    const wanted = seatIds.slice(0, 3);

    const results = await Promise.all(tokens.map((token) => hold(token, wanted)));

    const statuses = results.map((res) => res.status).sort();
    expect(statuses).toEqual([201, ...Array<number>(PARALLEL - 1).fill(409)]);
    await expect(counts()).resolves.toEqual({ held: 3, active: 1 });
  });

  it('never gives a seat two owners when buyers overlap', async () => {
    const tokens = await signedInMany(PARALLEL);
    // Windows of 1 to 4 seats, in shuffled order, over the same 10 seats.
    const wanted = tokens.map((_, n) => {
      const size = 1 + (n % 4);
      const seats = Array.from({ length: size }, (_, k) => seatIds[(n * 3 + k) % 10]!);
      return n % 2 === 0 ? seats : seats.reverse();
    });

    const results = await Promise.all(tokens.map((token, n) => hold(token, wanted[n]!)));

    expect(results.filter((res) => res.status !== 201 && res.status !== 409)).toEqual([]);
    const winners = results.flatMap((res, n) =>
      res.status === 201 ? [{ id: holdSchema.parse(res.body).id, seats: wanted[n]! }] : [],
    );
    expect(winners.length).toBeGreaterThan(0);
    // All or nothing: the database holds exactly what the winners asked for, and nothing else.
    const { rows } = await database.pool.query<{ seat_id: string; hold_id: string }>(
      `select seat_id, hold_id from show_seats where status = 'held'`,
    );
    const expected = winners.flatMap((winner) =>
      winner.seats.map((seatId) => `${seatId} ${winner.id}`),
    );
    expect(rows.map((row) => `${row.seat_id} ${row.hold_id}`).sort()).toEqual(expected.sort());
    expect(new Set(rows.map((row) => row.seat_id)).size).toBe(rows.length);
    await expect(counts()).resolves.toMatchObject({ active: winners.length });
  });

  it('gives one user a single hold however many tabs ask at once', async () => {
    const token = await signedIn('asha');

    const results = await Promise.all(seatIds.map((seatId) => hold(token, [seatId])));

    expect(results.filter((res) => res.status === 201)).toHaveLength(1);
    await expect(counts()).resolves.toEqual({ held: 1, active: 1 });
  });
});

describe('the cap on holds per user', () => {
  /** More shows of the fixture event, each with its own seats. Returns one seat per show. */
  async function moreShows(count: number) {
    return createUnitOfWork(database.db)(async (tx) => {
      const { rows } = await database.pool.query<{ event_id: string; venue_id: string }>(
        `select event_id, venue_id from shows where id = $1`,
        [showId],
      );
      const shows = createShowsRepository(tx);
      const ids = [];
      for (let day = 2; day < count + 2; day += 1) {
        const id = crypto.randomUUID();
        const startsAt = new Date(Date.now() + day * 86_400_000);
        await shows.create({
          id,
          eventId: rows[0]!.event_id,
          venueId: rows[0]!.venue_id,
          status: 'on_sale',
          salesOpenAt: new Date(Date.now() - 60_000),
          startsAt,
          endsAt: new Date(startsAt.getTime() + 3_600_000),
        });
        const sections = await tx.section.findMany({ where: { venueId: rows[0]!.venue_id } });
        for (const section of sections) await shows.setPrice(id, section.id, 500_00);
        await generateShowInventory(tx, id);
        ids.push(id);
      }
      return ids;
    });
  }

  const firstSeat = async (show: string) => {
    const { rows } = await database.pool.query<{ seat_id: string }>(
      `select seat_id from show_seats where show_id = $1 limit 1`,
      [show],
    );
    return rows[0]!.seat_id;
  };

  const activeHolds = async () => {
    const { rows } = await database.pool.query<{ count: number }>(
      `select count(*)::int as count from seat_holds where status = 'active'`,
    );
    return rows[0]!.count;
  };

  it('holds even when the requests for different shows arrive together', async () => {
    const shows = [showId, ...(await moreShows(7))];
    const seats = await Promise.all(shows.map(firstSeat));
    const token = await signedIn('asha');

    const results = await Promise.all(shows.map((show, n) => hold(token, [seats[n]!], show)));

    expect(results.filter((res) => res.status === 201)).toHaveLength(3);
    const refused = results.filter((res) => res.status === 409);
    expect(refused).toHaveLength(5);
    expect(refused.map((res) => errorOf(res.body).code)).toEqual(Array(5).fill('TOO_MANY_HOLDS'));
    expect(await activeHolds()).toBe(3);
    // A refused request claims no seat.
    const { rows } = await database.pool.query(`select 1 from show_seats where status = 'held'`);
    expect(rows).toHaveLength(3);
  });

  it('frees a place when a hold is released or runs out', async () => {
    const shows = [showId, ...(await moreShows(4))];
    const seats = await Promise.all(shows.map(firstSeat));
    const token = await signedIn('asha');
    const take = (n: number) => hold(token, [seats[n]!], shows[n]);

    const first = holdSchema.parse((await take(0).expect(201)).body);
    await take(1).expect(201);
    await take(2).expect(201);
    await take(3).expect(409);
    // Another user has a count of their own.
    await hold(await signedIn('ravi'), [seats[3]!], shows[3]).expect(201);

    await release(token, first.id).expect(204);
    await take(4).expect(201);

    await database.pool.query(
      `update seat_holds set expires_at = now() - interval '1 second' where show_id = $1`,
      [shows[1]],
    );
    await take(0).expect(201);
  });
});
