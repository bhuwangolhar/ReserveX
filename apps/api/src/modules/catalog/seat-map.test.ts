import { DEMO_PASSWORD, SEAT_AVAILABLE, SEAT_TAKEN, seatMapSchema } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { createMemoryCacheStore } from '../../common/cache/memory-cache-store';
import { DEMO_USERS } from '../../db/seeds/seed-data';
import { seedDatabase } from '../../db/seeds/seed-database';
import { createTestDatabase } from '../../test/database';
import { insertTestBooking, insertTestHold } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';

const database = createTestDatabase();
const env = buildTestEnv();
const logger = buildSilentLogger();
const uncached = createApp({ env, logger, db: database.db });
const cachedApp = () =>
  createApp({ env, logger, db: database.db, cache: createMemoryCacheStore() });

const EVENT = '20000000-0000-4000-8000-000000000001';
const SHOW = '30000000-0000-4000-8000-000000000001';
const path = `/api/v1/shows/${SHOW}/seats`;

beforeEach(async () => {
  await database.reset();
  await seedDatabase(database.db, { adminPassword: 'admin-password-for-tests' });
});
afterAll(() => database.close());

async function seatMap(app = uncached) {
  return seatMapSchema.parse((await request(app).get(path).expect(200)).body);
}

/** Changes one seat behind the API's back, the way a hold or a booking will. */
function setSeat(seatId: string, assignments: string) {
  return database.pool.query(
    `update show_seats set ${assignments} where show_id = $1 and seat_id = $2`,
    [SHOW, seatId],
  );
}

/** The assignments that make a seat held, with a real seat_holds row behind them. */
async function heldColumns(until = `now() + interval '5 minutes'`) {
  const holdId = await insertTestHold(database.pool, SHOW);
  return `status = 'held', hold_id = '${holdId}', held_until = ${until}`;
}

describe('GET /shows/:id/seats', () => {
  it('returns every seat of the hall with its section price', async () => {
    const map = await seatMap();

    expect(map.sections.map((section) => [section.name, section.pricePaise])).toEqual([
      ['Platinum', 250_000],
      ['Gold', 150_000],
      ['Silver', 80_000],
    ]);
    expect(map.seats).toHaveLength(1000);
    expect(map.seats[0]).toEqual([expect.any(String), 0, 'A', 1, 0, 0, SEAT_AVAILABLE]);
    expect(new Set(map.seats.map((seat) => seat[6]))).toEqual(new Set([SEAT_AVAILABLE]));
  });

  it('shows held and booked seats as taken, and an expired hold as free', async () => {
    const [held, expired, booked, blocked] = (await seatMap()).seats.map((seat) => seat[0]);
    await setSeat(held!, await heldColumns());
    await setSeat(expired!, await heldColumns(`now() - interval '1 second'`));
    await setSeat(
      booked!,
      `status = 'booked', booking_id = '${await insertTestBooking(database.pool, SHOW)}'`,
    );
    await setSeat(blocked!, `status = 'blocked'`);

    const taken = (await seatMap()).seats
      .filter((seat) => seat[6] === SEAT_TAKEN)
      .map((seat) => seat[0]);
    expect(taken).toEqual([held, booked, blocked]);
  });

  it('answers 304 to a matching If-None-Match, and 200 once a seat changes', async () => {
    const first = await request(uncached).get(path).expect(200);
    const etag = first.get('ETag')!;
    expect(etag).toMatch(/^"[\w-]+"$/);
    expect(first.get('Cache-Control')).toBe('no-cache');

    const again = await request(uncached).get(path).set('If-None-Match', etag).expect(304);
    expect(again.text).toBeFalsy();

    await setSeat(seatMapSchema.parse(first.body).seats[0]![0], await heldColumns());
    const changed = await request(uncached).get(path).set('If-None-Match', etag).expect(200);
    expect(changed.get('ETag')).not.toBe(etag);
  });

  it('serves a repeated poll from the cache', async () => {
    const app = cachedApp();
    const before = await seatMap(app);
    await setSeat(before.seats[0]![0], await heldColumns());

    expect((await seatMap(app)).seats[0]![6]).toBe(SEAT_AVAILABLE);
    expect((await seatMap()).seats[0]![6]).toBe(SEAT_TAKEN);
  });

  it('answers 404 for a draft event and an unknown show, 400 for a bad id', async () => {
    await request(uncached)
      .get('/api/v1/shows/30000000-0000-4000-8000-00000000abcd/seats')
      .expect(404);
    await request(uncached).get('/api/v1/shows/nonsense/seats').expect(400);
    await database.pool.query(`update events set status = 'draft' where id = $1`, [EVENT]);
    await request(uncached).get(path).expect(404);
  });
});

describe('cache invalidation by organizer writes', () => {
  async function signIn(app: ReturnType<typeof cachedApp>) {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: DEMO_USERS.organizer.email, password: DEMO_PASSWORD })
      .expect(200);
    return `Bearer ${(res.body as { accessToken: string }).accessToken}`;
  }

  it('shows a new title and a new price at once', async () => {
    const app = cachedApp();
    const token = await signIn(app);
    const title = async () =>
      ((await request(app).get(`/api/v1/events/${EVENT}`).expect(200)).body as { title: string })
        .title;
    const listedTitles = async () =>
      (
        (await request(app).get('/api/v1/events').expect(200)).body as {
          items: { title: string }[];
        }
      ).items.map((item) => item.title);
    await title();
    await listedTitles();
    const before = await seatMap(app);

    await request(app)
      .patch(`/api/v1/organizer/events/${EVENT}`)
      .set('Authorization', token)
      .send({ title: 'Renamed Festival' })
      .expect(204);
    await request(app)
      .patch(`/api/v1/organizer/shows/${SHOW}`)
      .set('Authorization', token)
      .send({
        prices: before.sections.map((section) => ({ sectionId: section.id, pricePaise: 99_900 })),
      })
      .expect(204);

    await expect(title()).resolves.toBe('Renamed Festival');
    await expect(listedTitles()).resolves.toContain('Renamed Festival');
    expect((await seatMap(app)).sections.map((section) => section.pricePaise)).toEqual([
      99_900, 99_900, 99_900,
    ]);
  });
});
