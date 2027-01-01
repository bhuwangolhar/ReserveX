import { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app';
import { createBullMqQueue } from '../../common/queue/bullmq-queue';
import type { JobQueue } from '../../common/queue/job-queue';
import { createMemoryQueue } from '../../common/queue/memory-queue';
import { createUnitOfWork } from '../../common/unit-of-work';
import { createJobHandlers } from '../../jobs';
import { createTestDatabase } from '../../test/database';
import { createShowFixture, insertTestBooking } from '../../test/fixtures';
import { buildSilentLogger, buildTestEnv } from '../../test/helpers';
import { getTestRedisUrl } from '../../test/redis-url';
import { signAccessToken } from '../auth';
import { generateShowInventory } from '../inventory';
import { createShowsRepository } from '../shows';
import { createUsersRepository } from '../users';
import { createHoldJobs, HOLD_SWEEP_JOB } from './index';

const database = createTestDatabase();
const logger = buildSilentLogger();
/** Below the configured minimum of 5 s, so that the tests do not have to wait that long. */
const env = buildTestEnv({ HOLD_TTL_SECONDS: 1, HOLD_RATE_LIMIT_MAX: 1_000 });
const WAIT = { timeout: 10_000, interval: 100 };

let showId: string;
let seatIds: string[];
let token: string;
const queues: JobQueue[] = [];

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
afterEach(async () => {
  await Promise.all(queues.splice(0).map((queue) => queue.close()));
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

async function hold(seats: string[], jobs?: JobQueue, as = token) {
  const app = createApp({ env, logger, db: database.db, ...(jobs && { jobs }) });
  const res = await request(app)
    .post(`/api/v1/shows/${showId}/holds`)
    .set('Authorization', as)
    .set('Idempotency-Key', crypto.randomUUID())
    .send({ seatIds: seats })
    .expect(201);
  return (res.body as { id: string }).id;
}

/** What the database says, without any lazy reading of expiry. */
async function stored() {
  const { rows } = await database.pool.query<{ held: number; holds: string[] }>(
    `select (select count(*) from show_seats where status = 'held')::int as held,
            (select coalesce(array_agg(status order by created_at), '{}') from seat_holds) as holds`,
  );
  return rows[0]!;
}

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

const onSeatsChanged = vi.fn(() => Promise.resolve());
const sweep = (batch?: number) =>
  createHoldJobs({
    db: database.db,
    logger,
    onSeatsChanged,
    ...(batch && { batch }),
  })[HOLD_SWEEP_JOB]!({});

const redisQueue = () => {
  const queue = createBullMqQueue({
    url: getTestRedisUrl(),
    logger,
    prefix: `test-${crypto.randomUUID()}`,
  });
  return queue;
};

describe.each([
  ['the in-process queue', () => createMemoryQueue({ logger })],
  ['BullMQ on real Redis', redisQueue],
])('the delayed job on %s', (_name, createQueue) => {
  afterAll(async () => {
    const redis = new Redis(getTestRedisUrl());
    await redis.flushdb();
    redis.disconnect();
  });

  it('frees the seats when a short hold runs out', async () => {
    const jobs = createQueue();
    queues.push(jobs);
    jobs.start(createJobHandlers({ db: database.db, logger, qrSecret: env.QR_SECRET }));

    await hold(seatIds.slice(0, 2), jobs);
    await expect(stored()).resolves.toEqual({ held: 2, holds: ['active'] });

    await vi.waitFor(async () => {
      await expect(stored()).resolves.toEqual({ held: 0, holds: ['expired'] });
    }, WAIT);
  });
});

describe('a queue that cannot take jobs', () => {
  it('does not fail the hold', async () => {
    const broken = createMemoryQueue({ logger });
    const enqueue = vi.spyOn(broken, 'enqueue').mockRejectedValue(new Error('Redis is down'));
    queues.push(broken);

    await hold([seatIds[0]!], broken);

    expect(enqueue).toHaveBeenCalledOnce();
  });
});

describe('the sweeper', () => {
  beforeEach(() => {
    onSeatsChanged.mockClear();
  });

  it('expires due holds and frees their seats, without any delayed job', async () => {
    const due = await hold(seatIds.slice(0, 3));
    await hold(seatIds.slice(3, 4), undefined, await signedIn('ravi'));
    await database.pool.query(
      `update show_seats set held_until = now() + interval '1 hour' where hold_id <> $1`,
      [due],
    );
    await database.pool.query(
      `update seat_holds set expires_at = now() + interval '1 hour' where id <> $1`,
      [due],
    );
    await expire(due);

    await sweep();

    await expect(stored()).resolves.toEqual({ held: 1, holds: ['expired', 'active'] });
    expect(onSeatsChanged).toHaveBeenCalledExactlyOnceWith(showId);
  });

  it('frees seats left behind by a hold that is already marked expired', async () => {
    const id = await hold(seatIds.slice(0, 2));
    await expire(id);
    await database.pool.query(`update seat_holds set status = 'expired'`);

    await sweep();

    await expect(stored()).resolves.toEqual({ held: 0, holds: ['expired'] });
  });

  it('works through more than one batch, and is safe to repeat', async () => {
    await expire(await hold(seatIds.slice(0, 5)));
    await expire(await hold(seatIds.slice(5, 8), undefined, await signedIn('ravi')));

    await sweep(2);
    await sweep(2);

    await expect(stored()).resolves.toEqual({ held: 0, holds: ['expired', 'expired'] });
    expect(onSeatsChanged).toHaveBeenCalledExactlyOnceWith(showId);
  });

  it('leaves booked seats and finished holds alone', async () => {
    const id = await hold([seatIds[0]!]);
    await expire(id);
    await database.pool.query(
      `update show_seats set status = 'booked', booking_id = $2,
         hold_id = null, held_until = null where hold_id = $1`,
      [id, await insertTestBooking(database.pool, showId)],
    );
    await database.pool.query(`update seat_holds set status = 'converted' where id = $1`, [id]);

    await sweep();

    const { rows } = await database.pool.query(
      `select count(*)::int as booked from show_seats where status = 'booked'`,
    );
    expect(rows).toEqual([{ booked: 1 }]);
    await expect(stored()).resolves.toEqual({ held: 0, holds: ['converted', 'released'] });
    expect(onSeatsChanged).not.toHaveBeenCalled();
  });
});
