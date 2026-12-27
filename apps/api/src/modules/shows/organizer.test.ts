import { organizerEventListSchema, organizerEventSchema, venueListSchema } from '@reservex/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { hashPassword } from '../../common/password';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createTestDatabase } from '../../test/database';
import { insertTestHold } from '../../test/fixtures';
import { createShowFixture } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { createUsersRepository } from '../users';

const database = createTestDatabase();
const app = createApp({
  env: buildTestEnv({ AUTH_RATE_LIMIT_MAX: 1000 }),
  logger: buildSilentLogger(),
  db: database.db,
});

const PASSWORD = 'password-for-tests';
let passwordHash: string;
let owner: string;
let rival: string;
let customer: string;
let venueId: string;
let sectionIds: string[];

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});
afterAll(() => database.close());

async function signIn(email: string, role: 'organizer' | 'customer') {
  await createUsersRepository(database.db).upsertByEmail({
    email,
    passwordHash,
    fullName: 'Test',
    role,
  });
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  return (res.body as { accessToken: string }).accessToken;
}

beforeEach(async () => {
  await database.reset();
  // Gives a venue with a 4-seat and a 6-seat section.
  const fixture = await createUnitOfWork(database.db)(createShowFixture);
  venueId = fixture.venueId;
  sectionIds = fixture.sections.map((section) => section.id);
  owner = await signIn('owner@example.com', 'organizer');
  rival = await signIn('rival@example.com', 'organizer');
  customer = await signIn('customer@example.com', 'customer');
});

type Method = 'get' | 'post' | 'patch' | 'delete';
function call(method: Method, path: string, token: string | undefined, body?: object) {
  const req = request(app)[method](`/api/v1/organizer${path}`);
  if (token) req.set('Authorization', `Bearer ${token}`);
  return body ? req.send(body) : req;
}

const eventInput = {
  title: 'Winter Jam',
  description: 'Live music',
  category: 'music',
  city: 'Pune',
};
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const showInput = () => ({
  venueId,
  startsAt: inDays(10),
  endsAt: inDays(10.1),
  prices: [
    { sectionId: sectionIds[0], pricePaise: 90_000 },
    { sectionId: sectionIds[1], pricePaise: 40_000 },
  ],
});

async function createEvent(token = owner) {
  const res = await call('post', '/events', token, eventInput).expect(201);
  return (res.body as { id: string }).id;
}

async function createShow(eventId: string) {
  const res = await call('post', `/events/${eventId}/shows`, owner, showInput()).expect(201);
  return res.body as { id: string; seatCount: number };
}

const detail = async (eventId: string) =>
  organizerEventSchema.parse((await call('get', `/events/${eventId}`, owner).expect(200)).body);

const holdOneSeat = async (showId: string, until = `now() + interval '5 minutes'`) =>
  database.pool.query(
    `update show_seats set status = 'held', hold_id = $2, held_until = ${until}
     where show_id = $1 and seat_id = (select seat_id from show_seats where show_id = $1 limit 1)`,
    [showId, await insertTestHold(database.pool, showId)],
  );

describe('access', () => {
  it('needs a signed-in organizer', async () => {
    await call('post', '/events', undefined, eventInput).expect(401);
    await call('post', '/events', customer, eventInput).expect(403);
    await call('get', '/venues', customer).expect(403);
  });

  it('makes another organizer’s event and shows look absent', async () => {
    const eventId = await createEvent();
    const { id: showId } = await createShow(eventId);

    await call('get', `/events/${eventId}`, rival).expect(404);
    await call('patch', `/events/${eventId}`, rival, { title: 'Mine now' }).expect(404);
    await call('delete', `/events/${eventId}`, rival).expect(404);
    await call('post', `/events/${eventId}/shows`, rival, showInput()).expect(404);
    await call('patch', `/shows/${showId}`, rival, { startsAt: inDays(20) }).expect(404);
    await call('delete', `/shows/${showId}`, rival).expect(404);

    const list = organizerEventListSchema.parse((await call('get', '/events', rival)).body);
    expect(list.items).toEqual([]);
  });
});

describe('events', () => {
  it('creates a draft that the public cannot see', async () => {
    const eventId = await createEvent();
    expect(await detail(eventId)).toMatchObject({ ...eventInput, status: 'draft', shows: [] });
    await request(app).get(`/api/v1/events/${eventId}`).expect(404);
  });

  it('publishes only once there is an upcoming show', async () => {
    const eventId = await createEvent();
    await call('patch', `/events/${eventId}`, owner, { status: 'published' }).expect(422);
    await createShow(eventId);
    await call('patch', `/events/${eventId}`, owner, { status: 'published' }).expect(204);
    await request(app).get(`/api/v1/events/${eventId}`).expect(200);
  });

  it('refuses unknown fields, a chosen status, and unsafe poster URLs', async () => {
    await call('post', '/events', owner, { ...eventInput, status: 'published' }).expect(400);
    await call('post', '/events', owner, {
      ...eventInput,
      posterUrl: 'javascript:alert(1)',
    }).expect(400);
    const eventId = await createEvent();
    await call('patch', `/events/${eventId}`, owner, {}).expect(400);
    await call('patch', `/events/${eventId}`, owner, { status: 'cancelled' }).expect(400);
  });

  it('keeps the city once shows exist', async () => {
    const eventId = await createEvent();
    await createShow(eventId);
    await call('patch', `/events/${eventId}`, owner, { city: 'Mumbai' }).expect(409);
    await call('patch', `/events/${eventId}`, owner, { title: 'New title' }).expect(204);
  });

  it('deletes only a draft without shows', async () => {
    const eventId = await createEvent();
    const { id: showId } = await createShow(eventId);
    await call('delete', `/events/${eventId}`, owner).expect(409);
    await call('delete', `/shows/${showId}`, owner).expect(204);
    await call('delete', `/events/${eventId}`, owner).expect(204);
    await call('get', `/events/${eventId}`, owner).expect(404);
  });

  it('pages through your own events, newest first', async () => {
    const ids = [await createEvent(), await createEvent(), await createEvent()];
    const first = organizerEventListSchema.parse(
      (await call('get', '/events?limit=2', owner).expect(200)).body,
    );
    const second = organizerEventListSchema.parse(
      (await call('get', `/events?limit=2&cursor=${first.nextCursor}`, owner).expect(200)).body,
    );
    expect([...first.items, ...second.items].map((event) => event.id)).toEqual(ids.reverse());
    expect(second.nextCursor).toBeNull();
  });
});

describe('shows', () => {
  it('lists venues with their sections', async () => {
    const res = await call('get', '/venues', owner).expect(200);
    const { items } = venueListSchema.parse(res.body);
    expect(items[0]?.sections.map((section) => section.id)).toEqual(sectionIds);
  });

  it('generates every seat at its section price', async () => {
    const eventId = await createEvent();
    const { id, seatCount } = await createShow(eventId);
    expect(seatCount).toBe(10);
    const { rows } = await database.pool.query(
      `select price_paise, count(*)::int as seats from show_seats
       where show_id = $1 group by 1 order by 1 desc`,
      [id],
    );
    expect(rows).toEqual([
      { price_paise: 90_000, seats: 4 },
      { price_paise: 40_000, seats: 6 },
    ]);
  });

  it.each([
    ['a missing section price', () => ({ prices: showInput().prices.slice(1) })],
    ['a repeated section', () => ({ prices: [showInput().prices[0], showInput().prices[0]] })],
    [
      'a section from elsewhere',
      () => ({
        prices: [
          showInput().prices[0],
          { sectionId: '00000000-0000-4000-8000-000000000000', pricePaise: 100 },
        ],
      }),
    ],
    ['a start in the past', () => ({ startsAt: inDays(-1) })],
    ['an end before the start', () => ({ endsAt: inDays(9) })],
    ['sales opening after the start', () => ({ salesOpenAt: inDays(11) })],
    ['an unknown venue', () => ({ venueId: '00000000-0000-4000-8000-000000000000' })],
  ])('rejects %s and writes nothing', async (_name, change) => {
    const eventId = await createEvent();
    await call('post', `/events/${eventId}/shows`, owner, {
      ...showInput(),
      ...change(),
    }).expect(422);
    expect((await detail(eventId)).shows).toEqual([]);
  });

  it('rejects a venue in another city', async () => {
    const res = await call('post', '/events', owner, { ...eventInput, city: 'Mumbai' });
    const { id } = res.body as { id: string };
    await call('post', `/events/${id}/shows`, owner, showInput()).expect(422);
  });

  it('reprices seats while none is claimed', async () => {
    const eventId = await createEvent();
    const { id } = await createShow(eventId);
    const prices = showInput().prices.map((price) => ({ ...price, pricePaise: 12_300 }));
    await call('patch', `/shows/${id}`, owner, { prices }).expect(204);
    const { rows } = await database.pool.query(
      'select distinct price_paise from show_seats where show_id = $1',
      [id],
    );
    expect(rows).toEqual([{ price_paise: 12_300 }]);
  });

  it('refuses changes and deletion while a seat is held, and changes nothing', async () => {
    const eventId = await createEvent();
    const { id } = await createShow(eventId);
    await holdOneSeat(id);
    const before = await detail(eventId);

    await call('patch', `/shows/${id}`, owner, { startsAt: inDays(9.95) }).expect(409);
    await call('delete', `/shows/${id}`, owner).expect(409);

    expect(await detail(eventId)).toEqual(before);
  });

  it('treats an expired hold as unclaimed', async () => {
    const eventId = await createEvent();
    const { id } = await createShow(eventId);
    await holdOneSeat(id, `now() - interval '1 second'`);
    const { shows } = await detail(eventId);
    const prices = shows[0]!.prices.map((price) => ({ ...price, pricePaise: 70_000 }));
    await call('patch', `/shows/${id}`, owner, { prices }).expect(204);
  });

  it('cannot delete a show of a published event', async () => {
    const eventId = await createEvent();
    const { id } = await createShow(eventId);
    await call('patch', `/events/${eventId}`, owner, { status: 'published' }).expect(204);
    await call('delete', `/shows/${id}`, owner).expect(409);
  });
});
