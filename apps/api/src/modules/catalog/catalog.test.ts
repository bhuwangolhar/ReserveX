import { eventDetailSchema, eventListSchema, showDetailSchema } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { seedDatabase } from '../../db/seeds/seed-database';
import { createTestDatabase } from '../../test/database';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';

const database = createTestDatabase();
const app = createApp({ env: buildTestEnv(), logger: buildSilentLogger(), db: database.db });
const get = (path: string) => request(app).get(`/api/v1${path}`);
const list = async (query = '') =>
  eventListSchema.parse((await get(`/events${query}`).expect(200)).body);

const FIRST_EVENT = '20000000-0000-4000-8000-000000000001';
const FIRST_SHOW = '30000000-0000-4000-8000-000000000001';

beforeAll(async () => {
  await database.reset();
  await seedDatabase(database.db, { adminPassword: 'admin-password-for-tests' });
});
afterAll(() => database.close());

async function everyPage(limit: number) {
  const ids: string[] = [];
  let cursor = '';
  for (let page = 0; page < 20; page += 1) {
    const body = await list(`?limit=${limit}${cursor}`);
    ids.push(...body.items.map((item) => item.id));
    if (!body.nextCursor) return ids;
    cursor = `&cursor=${body.nextCursor}`;
  }
  throw new Error('Pagination did not end');
}

describe('GET /events', () => {
  it('lists published events by their next show, with the lowest price', async () => {
    const { items, nextCursor } = await list();
    expect(items).toHaveLength(10);
    expect(nextCursor).toBeNull();
    const times = items.map((item) => item.nextShowAt);
    expect(times).toEqual([...times].sort());
    expect(items[0]).toMatchObject({ id: FIRST_EVENT, priceFromPaise: 80_000 });
  });

  it.each([1, 3, 10])('walks every event exactly once with pages of %i', async (limit) => {
    const all = (await list()).items.map((item) => item.id);
    await expect(everyPage(limit)).resolves.toEqual(all);
  });

  it('does not repeat or skip on ties and microsecond differences', async () => {
    // Events 1 and 2 tie; event 3 is one microsecond later.
    const at = `date_trunc('day', now()) + interval '2 days'`;
    for (const [n, extra] of [
      [1, '0'],
      [3, '0'],
      [5, '1 microsecond'],
    ] as const) {
      await database.pool.query(
        `update shows set starts_at = ${at} + interval '${extra}',
           ends_at = ${at} + interval '1 hour', sales_open_at = now()
         where id = '30000000-0000-4000-8000-00000000000${n}'`,
      );
    }
    const all = (await list()).items.map((item) => item.id);
    const walked = await everyPage(1);
    expect(walked).toEqual(all);
    expect(new Set(walked).size).toBe(10);
  });

  it('filters by city, category, search text and date', async () => {
    expect((await list('?city=pune')).items).toHaveLength(3);
    expect((await list('?category=comedy')).items).toHaveLength(3);
    expect((await list('?search=MONSOON')).items.map((item) => item.id)).toEqual([FIRST_EVENT]);
    expect((await list('?city=Pune&category=comedy')).items).toEqual([]);
    expect((await list('?from=2099-01-01T00:00:00Z')).items).toEqual([]);
  });

  it('treats search text as text, not as a pattern or SQL', async () => {
    expect((await list('?search=%25')).items).toEqual([]);
    expect((await list('?search=_')).items).toEqual([]);
    expect((await list(`?search=${encodeURIComponent("' or 1=1 --")}`)).items).toEqual([]);
  });

  it('rejects a bad cursor, limit or category', async () => {
    await get('/events?cursor=nonsense').expect(400);
    await get('/events?limit=51').expect(400);
    await get('/events?category=opera').expect(400);
  });

  it('hides drafts', async () => {
    await database.pool.query(`update events set status = 'draft' where id = $1`, [FIRST_EVENT]);
    expect((await list()).items).toHaveLength(9);
    await get(`/events/${FIRST_EVENT}`).expect(404);
    await get(`/shows/${FIRST_SHOW}`).expect(404);
    await database.pool.query(`update events set status = 'published' where id = $1`, [
      FIRST_EVENT,
    ]);
  });
});

describe('GET /events/:id and /shows/:id', () => {
  it('returns the event with its upcoming shows', async () => {
    const res = await get(`/events/${FIRST_EVENT}`).expect(200);
    const event = eventDetailSchema.parse(res.body);
    expect(event.shows).toHaveLength(2);
    expect(event).not.toHaveProperty('organizerId');
  });

  it('returns the show with a price per section', async () => {
    const res = await get(`/shows/${FIRST_SHOW}`).expect(200);
    const show = showDetailSchema.parse(res.body);
    expect(show.sections.map((section) => section.name)).toEqual(['Platinum', 'Gold', 'Silver']);
    expect(show.status).toBe('on_sale');
  });

  it('derives on_sale from the sales time, and drops started shows', async () => {
    await database.pool.query(`update shows set sales_open_at = starts_at where id = $1`, [
      FIRST_SHOW,
    ]);
    expect((await get(`/shows/${FIRST_SHOW}`).expect(200)).body).toMatchObject({
      status: 'scheduled',
    });
    await database.pool.query(
      `update shows set starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour',
         sales_open_at = now() - interval '2 hours' where id = $1`,
      [FIRST_SHOW],
    );
    await get(`/shows/${FIRST_SHOW}`).expect(404);
  });

  it('answers 404 for an unknown id and 400 for a malformed one', async () => {
    await get('/events/00000000-0000-4000-8000-000000000000').expect(404);
    await get('/events/abc').expect(400);
  });
});
